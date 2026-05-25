import { GEO_CACHE_TTL_MS } from '../../shared/constants';
import {
  homeCountryName,
  isHomeCountry,
  normalizeHomeCountryCode,
} from '../../shared/home-country';
import { getCachedSettings } from '../storage';
import { EMPTY_GEO, type GeoInfo } from '../../shared/geo-info';
import type { IpDetailRow } from '../../shared/ip-details';
import type { BorderClass } from '../../shared/types';
import { isForeignMediaHost } from '../../shared/foreign-media-hosts';
import { classifyByTld } from '../../shared/tld';
import { getGeoCache, setGeoCacheEntry } from '../storage';
import { resolveHostIps } from './dns-resolve';

interface IpRangeFull {
  s: number;
  e: number;
  cc: string;
  cn?: string;
  rg?: string;
  ct?: string;
}

interface IpRangeAsn {
  s: number;
  e: number;
  asn: number;
  org: string;
}

interface IpRangeCountry {
  start: number;
  end: number;
  country: string;
}

let ipGeoRanges: IpRangeFull[] | null = null;
let ipAsnRanges: IpRangeAsn[] | null = null;
let countryRanges: IpRangeCountry[] | null = null;
let loadAttempted = false;

const CC_LABELS_RU: Record<string, string> = {
  RU: 'Россия',
  BY: 'Беларусь',
  US: 'США',
  DE: 'Германия',
  FI: 'Финляндия',
};

export async function initGeoLookup(): Promise<boolean> {
  if (loadAttempted) return isGeoReady();
  loadAttempted = true;

  try {
    const ipGeoUrl = chrome.runtime.getURL('geo/ip-geo.json');
    const ipRes = await fetch(ipGeoUrl);
    if (ipRes.ok) {
      const data = (await ipRes.json()) as IpRangeFull[];
      if (Array.isArray(data) && data.length > 0) {
        ipGeoRanges = data.sort((a, b) => a.s - b.s);
      }
    }

    const asnUrl = chrome.runtime.getURL('geo/ip-asn.json');
    const asnRes = await fetch(asnUrl);
    if (asnRes.ok) {
      const asnData = (await asnRes.json()) as IpRangeAsn[];
      if (Array.isArray(asnData) && asnData.length > 0) {
        ipAsnRanges = asnData.sort((a, b) => a.s - b.s);
      }
    }

    const countryUrl = chrome.runtime.getURL('geo/countries.json');
    const cRes = await fetch(countryUrl);
    if (cRes.ok) {
      const data = (await cRes.json()) as IpRangeCountry[];
      if (Array.isArray(data) && data.length > 0) {
        countryRanges = data.sort((a, b) => a.start - b.start);
      }
    }
    return isGeoReady();
  } catch {
    return false;
  }
}

export function isGeoReady(): boolean {
  return (
    (ipGeoRanges !== null && ipGeoRanges.length > 0) ||
    (countryRanges !== null && countryRanges.length > 0)
  );
}

export function isAsnReady(): boolean {
  return ipAsnRanges !== null && ipAsnRanges.length > 0;
}

function localizeCountry(geo: GeoInfo): GeoInfo {
  const label = CC_LABELS_RU[geo.countryCode];
  if (!label) return geo;
  return { ...geo, countryName: label };
}

function geoFromDomesticTld(homeCode: string): GeoInfo {
  const code = normalizeHomeCountryCode(homeCode);
  return {
    countryCode: code,
    countryName: homeCountryName(code),
    region: '',
    city: '',
  };
}

function pickGeo(geos: GeoInfo[], homeCode: string): GeoInfo {
  const home = normalizeHomeCountryCode(homeCode);
  const domestic = geos.find((g) => isHomeCountry(g.countryCode, home));
  return localizeCountry(domestic ?? geos.find((g) => g.countryCode) ?? EMPTY_GEO);
}

export async function lookupAsn(ip: string): Promise<Pick<GeoInfo, 'asn' | 'asnOrg'>> {
  if (!isAsnReady()) return {};
  const num = ipToNumber(ip);
  if (num === null) return {};
  const hit = binarySearchAsn(num, ipAsnRanges!);
  if (!hit) return {};
  return { asn: hit.asn, asnOrg: hit.org };
}

export async function lookupIpFull(ip: string): Promise<IpDetailRow> {
  const geo = localizeCountry(await lookupGeo(ip));
  const asn = await lookupAsn(ip);
  return { ip, ...geo, ...asn };
}

/** Таблица как dig + GeoLite2: IP, страна, город, AS */
export async function lookupHostIpRows(hostname: string): Promise<IpDetailRow[]> {
  const ips = await resolveHostIps(hostname);
  if (!ips.length) return [];
  const rows: IpDetailRow[] = [];
  for (const ip of ips) {
    rows.push(await lookupIpFull(ip));
  }
  return rows;
}

async function classifyByDns(
  hostname: string,
  homeCode: string
): Promise<{ border: BorderClass; geo: GeoInfo } | null> {
  if (!isGeoReady()) return null;

  const ips = await resolveHostIps(hostname);
  if (!ips.length) return null;

  const geos: GeoInfo[] = [];
  for (const ip of ips) {
    geos.push(await lookupIpFull(ip));
  }
  if (!geos.some((g) => g.countryCode)) return null;

  const home = normalizeHomeCountryCode(homeCode);
  const hasDomestic = geos.some((g) => isHomeCountry(g.countryCode, home));
  return {
    border: hasDomestic ? 'domestic' : 'foreign',
    geo: pickGeo(geos, home),
  };
}

export async function classifyHost(
  hostname: string,
  ip?: string
): Promise<{ border: BorderClass; geo: GeoInfo }> {
  const home = getCachedSettings().homeCountryCode;

  if (isForeignMediaHost(hostname)) {
    const dnsResult = await classifyByDns(hostname, home);
    const geo = dnsResult?.geo ?? EMPTY_GEO;
    const border =
      geo.countryCode && isHomeCountry(geo.countryCode, home) ? 'domestic' : 'foreign';
    return { border, geo };
  }

  const dnsResult = await classifyByDns(hostname, home);
  if (dnsResult) return dnsResult;

  if (ip) {
    const full = await lookupIpFull(ip);
    if (full.countryCode) {
      return {
        border: isHomeCountry(full.countryCode, home) ? 'domestic' : 'foreign',
        geo: full,
      };
    }
  }

  const tldClass = classifyByTld(hostname, home);
  return {
    border: tldClass,
    geo: tldClass === 'domestic' ? geoFromDomesticTld(home) : EMPTY_GEO,
  };
}

export async function lookupGeo(ip: string): Promise<GeoInfo> {
  const cache = await getGeoCache();
  const cached = cache[ip];
  if (cached && cached.exp > Date.now()) {
    return {
      countryCode: cached.cc,
      countryName: cached.cn || cached.cc,
      region: cached.rg || '',
      city: cached.ct || '',
      asn: cached.asn,
      asnOrg: cached.asnOrg,
    };
  }

  const num = ipToNumber(ip);
  if (num === null) return EMPTY_GEO;

  let hit: IpRangeFull | null = null;
  if (ipGeoRanges?.length) {
    hit = binarySearchFull(num, ipGeoRanges);
  } else if (countryRanges?.length) {
    const cc = binarySearchCountry(num, countryRanges);
    if (cc) hit = { s: 0, e: 0, cc, cn: cc, rg: '', ct: '' };
  }

  if (!hit) return EMPTY_GEO;

  const geo: GeoInfo = {
    countryCode: hit.cc,
    countryName: hit.cn || hit.cc,
    region: hit.rg || '',
    city: hit.ct || '',
  };

  const asn = await lookupAsn(ip);
  const merged = { ...geo, ...asn };
  await setGeoCacheEntry(ip, merged.countryCode, Date.now() + GEO_CACHE_TTL_MS, merged);
  return merged;
}

async function lookupCountry(ip: string): Promise<string | null> {
  const geo = await lookupGeo(ip);
  return geo.countryCode || null;
}

export { lookupCountry };

function ipToNumber(ip: string): number | null {
  const parts = ip.split('.').map((p) => parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) {
    return null;
  }
  return (
    ((parts[0] << 24) >>> 0) +
    ((parts[1] << 16) >>> 0) +
    ((parts[2] << 8) >>> 0) +
    (parts[3] >>> 0)
  );
}

function binarySearchFull(num: number, sorted: IpRangeFull[]): IpRangeFull | null {
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = sorted[mid];
    if (num < r.s) hi = mid - 1;
    else if (num > r.e) lo = mid + 1;
    else return r;
  }
  return null;
}

function binarySearchAsn(num: number, sorted: IpRangeAsn[]): IpRangeAsn | null {
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = sorted[mid];
    if (num < r.s) hi = mid - 1;
    else if (num > r.e) lo = mid + 1;
    else return r;
  }
  return null;
}

function binarySearchCountry(num: number, sorted: IpRangeCountry[]): string | null {
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = sorted[mid];
    if (num < r.start) hi = mid - 1;
    else if (num > r.end) lo = mid + 1;
    else return r.country;
  }
  return null;
}
