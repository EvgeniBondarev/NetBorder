import {
  HISTORY_DAYS,
  MAX_COUNTRY_STATS,
  MAX_FOREIGN_DOMAINS,
  STORAGE_KEYS,
} from '../shared/constants';
import { isHomeCountry, normalizeHomeCountryCode } from '../shared/home-country';
import type { GeoInfo } from '../shared/geo-info';
import {
  DEFAULT_SETTINGS,
  DEFAULT_STATS,
  todayLocal,
  normalizeStats,
  type DailyStats,
  type ForeignDomainEntry,
  type GeoCache,
  type HistoryDay,
  type Settings,
} from '../shared/types';

let settingsCache: Settings | null = null;

function mergeSettings(raw: Settings | undefined): Settings {
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    homeCountryCode: normalizeHomeCountryCode(raw?.homeCountryCode),
  };
}

/** Быстрый доступ без чтения storage (для classifyHost) */
export function getCachedSettings(): Settings {
  return settingsCache ?? DEFAULT_SETTINGS;
}

export function invalidateSettingsCache(): void {
  settingsCache = null;
}

export async function getSettings(): Promise<Settings> {
  if (settingsCache) return settingsCache;
  const result = await chrome.storage.sync.get(STORAGE_KEYS.settings);
  settingsCache = mergeSettings(result[STORAGE_KEYS.settings] as Settings | undefined);
  return settingsCache;
}

export async function saveSettings(settings: Settings): Promise<void> {
  settingsCache = mergeSettings(settings);
  await chrome.storage.sync.set({ [STORAGE_KEYS.settings]: settingsCache });
}

export async function getDailyStats(): Promise<DailyStats> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.dailyStats);
  const stats = result[STORAGE_KEYS.dailyStats] as DailyStats | undefined;
  const today = todayLocal();
  if (!stats || stats.date !== today) {
    const fresh = DEFAULT_STATS();
    await chrome.storage.local.set({ [STORAGE_KEYS.dailyStats]: fresh });
    return fresh;
  }
  return normalizeStats(stats);
}

export async function saveDailyStats(stats: DailyStats): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.dailyStats]: stats });
}

export async function ensureTodayStats(): Promise<DailyStats> {
  const stats = await getDailyStats();
  const today = todayLocal();
  if (stats.date === today) return stats;

  await archiveDay(stats);
  const fresh = DEFAULT_STATS();
  await saveDailyStats(fresh);
  return fresh;
}

async function archiveDay(stats: DailyStats): Promise<void> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.history);
  const history = (result[STORAGE_KEYS.history] as HistoryDay[] | undefined) ?? [];
  const entry: HistoryDay = {
    date: stats.date,
    internalBytes: stats.internalBytes,
    externalBytes: stats.externalBytes,
  };
  const filtered = history.filter((h) => h.date !== stats.date);
  filtered.push(entry);
  filtered.sort((a, b) => b.date.localeCompare(a.date));
  await chrome.storage.local.set({
    [STORAGE_KEYS.history]: filtered.slice(0, HISTORY_DAYS),
  });
}

export async function getHistory(): Promise<HistoryDay[]> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.history);
  return (result[STORAGE_KEYS.history] as HistoryDay[] | undefined) ?? [];
}

export function addForeignDomain(
  stats: DailyStats,
  host: string,
  bytes: number,
  geo?: GeoInfo
): DailyStats {
  const now = Date.now();
  const existing = stats.foreignDomains.find((d) => d.host === host);
  let domains: ForeignDomainEntry[];

  const geoFields = geo
    ? {
        countryCode: geo.countryCode,
        countryName: geo.countryName,
        region: geo.region,
        city: geo.city,
      }
    : {};

  if (existing) {
    domains = stats.foreignDomains.map((d) =>
      d.host === host ? { ...d, ...geoFields, bytes: d.bytes + bytes, ts: now } : d
    );
  } else {
    domains = [...stats.foreignDomains, { host, bytes, ts: now, ...geoFields }];
  }

  domains.sort((a, b) => b.ts - a.ts);
  return { ...stats, foreignDomains: domains.slice(0, MAX_FOREIGN_DOMAINS) };
}

export function addExternalCountryTraffic(
  stats: DailyStats,
  geo: GeoInfo | undefined,
  bytes: number,
  homeCountryCode: string
): DailyStats {
  if (bytes <= 0 || !geo?.countryCode) return stats;
  const cc = geo.countryCode.toUpperCase();
  if (isHomeCountry(cc, homeCountryCode)) return stats;

  const name = geo.countryName?.trim() || cc;
  const list = [...(stats.externalByCountry ?? [])];
  const idx = list.findIndex((e) => e.countryCode === cc);
  if (idx >= 0) {
    list[idx] = { ...list[idx], countryName: name, bytes: list[idx].bytes + bytes };
  } else {
    list.push({ countryCode: cc, countryName: name, bytes });
  }
  list.sort((a, b) => b.bytes - a.bytes);
  return { ...stats, externalByCountry: list.slice(0, MAX_COUNTRY_STATS) };
}

export async function getGeoCache(): Promise<GeoCache> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.geoCache);
  return (result[STORAGE_KEYS.geoCache] as GeoCache | undefined) ?? {};
}

export async function setGeoCacheEntry(
  ip: string,
  cc: string,
  exp: number,
  geo?: GeoInfo
): Promise<void> {
  const cache = await getGeoCache();
  cache[ip] = {
    cc,
    exp,
    cn: geo?.countryName,
    rg: geo?.region,
    ct: geo?.city,
    asn: geo?.asn,
    asnOrg: geo?.asnOrg,
  };
  await chrome.storage.local.set({ [STORAGE_KEYS.geoCache]: cache });
}

export async function pruneGeoCache(): Promise<void> {
  const cache = await getGeoCache();
  const now = Date.now();
  let changed = false;
  for (const ip of Object.keys(cache)) {
    if (cache[ip].exp < now) {
      delete cache[ip];
      changed = true;
    }
  }
  if (changed) {
    await chrome.storage.local.set({ [STORAGE_KEYS.geoCache]: cache });
  }
}
