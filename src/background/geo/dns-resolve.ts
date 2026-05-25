import { DNS_CACHE_TTL_MS } from '../../shared/constants';

const DOH_ENDPOINT = 'https://dns.google/resolve';
const MAX_CNAME_DEPTH = 6;
const MAX_IPS = 8;

interface DnsCacheEntry {
  ips: string[];
  exp: number;
}

const dnsCache = new Map<string, DnsCacheEntry>();

function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/\.$/, '');
}

function isIpv4(value: string): boolean {
  const parts = value.split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => {
    const n = parseInt(p, 10);
    return Number.isFinite(n) && n >= 0 && n <= 255;
  });
}

interface DohAnswer {
  type: number;
  data: string;
}

interface DohResponse {
  Status: number;
  Answer?: DohAnswer[];
}

async function queryA(name: string): Promise<{ ips: string[]; cname: string | null }> {
  const url = `${DOH_ENDPOINT}?name=${encodeURIComponent(name)}&type=A`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) return { ips: [], cname: null };

  const json = (await res.json()) as DohResponse;
  if (json.Status !== 0 || !json.Answer?.length) {
    return { ips: [], cname: null };
  }

  const ips: string[] = [];
  let cname: string | null = null;

  for (const row of json.Answer) {
    const data = row.data.replace(/\.$/, '').trim();
    if (row.type === 1 && isIpv4(data)) ips.push(data);
    if (row.type === 5) cname = normalizeHost(data);
  }

  return { ips, cname };
}

async function resolveChain(hostname: string, depth = 0, visited = new Set<string>()): Promise<string[]> {
  const name = normalizeHost(hostname);
  if (visited.has(name) || depth >= MAX_CNAME_DEPTH) return [];
  visited.add(name);

  const { ips, cname } = await queryA(name);
  if (ips.length) return [...new Set(ips)].slice(0, MAX_IPS);
  if (cname) return resolveChain(cname, depth + 1, visited);
  return [];
}

/**
 * Резолв A-записей через DoH (аналог dig +short), с обходом CNAME.
 * Пример: www.gosuslugi.ru → www.gslb.gosuslugi.ru → 109.207.x.x
 */
export async function resolveHostIps(hostname: string): Promise<string[]> {
  const key = normalizeHost(hostname);
  if (!key) return [];

  const hit = dnsCache.get(key);
  if (hit && hit.exp > Date.now()) return hit.ips;

  try {
    const ips = await resolveChain(key);
    dnsCache.set(key, { ips, exp: Date.now() + DNS_CACHE_TTL_MS });
    return ips;
  } catch {
    return [];
  }
}

export function clearDnsCache(): void {
  dnsCache.clear();
}
