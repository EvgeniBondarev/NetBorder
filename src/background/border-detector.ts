import { HOST_CACHE_TTL_MS } from '../shared/constants';
import { EMPTY_GEO, type GeoInfo } from '../shared/geo-info';
import type { BorderClass } from '../shared/types';
import { extractHostname } from '../shared/tld';
import { clearDnsCache } from './geo/dns-resolve';
import { classifyHost } from './geo/lookup';

interface CacheEntry {
  border: BorderClass;
  geo: GeoInfo;
  exp: number;
}

const hostCache = new Map<string, CacheEntry>();

export async function detectBorder(
  url: string,
  ip?: string
): Promise<{
  host: string | null;
  border: BorderClass;
  geo: GeoInfo;
}> {
  const host = extractHostname(url);
  if (!host) return { host: null, border: 'foreign', geo: EMPTY_GEO };

  const cached = hostCache.get(host);
  if (cached && cached.exp > Date.now()) {
    return { host, border: cached.border, geo: cached.geo };
  }

  const { border, geo } = await classifyHost(host, ip);
  hostCache.set(host, { border, geo, exp: Date.now() + HOST_CACHE_TTL_MS });
  return { host, border, geo };
}

export function clearHostCache(): void {
  hostCache.clear();
}

/** Полный сброс (смена дня и т.п.) */
export function clearHostAndDnsCache(): void {
  hostCache.clear();
  clearDnsCache();
}
