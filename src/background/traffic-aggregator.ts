import { LIVE_BROADCAST_MS, TRAFFIC_FLUSH_MS } from '../shared/constants';
import { limitPercent } from '../shared/format';
import { detectBorder } from './border-detector';
import {
  addExternalCountryTraffic,
  addForeignDomain,
  ensureTodayStats,
  getSettings,
  saveDailyStats,
} from './storage';
import { updateLimitsUI } from './limits';
import type { GeoInfo } from '../shared/geo-info';
import { mapInitiatorToKind, type TrafficDelta, type TrafficKind } from '../shared/traffic-types';
import type { BorderClass, DailyStats } from '../shared/types';
import { isForeignMediaHost } from '../shared/foreign-media-hosts';
import { isStreamingMediaUrl } from '../shared/response-bytes';
import { extractHostname } from '../shared/tld';
import {
  clearSessionSpeed,
  getSessionSpeedBps,
  recordSessionSample,
} from './session-speed';

const tabMainHost = new Map<number, string>();
export const tabSessionExternal = new Map<number, number>();
const tabPageGeo = new Map<number, GeoInfo>();

/** Performance: накопленный transferSize по URL в вкладке */
const perfBytesByUrl = new Map<number, Map<string, number>>();
/** webRequest: requestId уже учтён */
const webRequestCounted = new Set<string>();
/** webRequest: байты по tab+url для дедупа с Performance */
const webBytesByTabUrl = new Map<string, number>();

let pendingStats: DailyStats | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let broadcastTimer: ReturnType<typeof setTimeout> | null = null;
const FLUSH_MS = TRAFFIC_FLUSH_MS;
const BROADCAST_MS = LIVE_BROADCAST_MS;

export function setTabMainHost(tabId: number, host: string): void {
  tabMainHost.set(tabId, host);
  void chrome.storage.session.set({ [`tabHost:${tabId}`]: host }).catch(() => {});
}

export async function getTabMainHost(tabId: number): Promise<string | undefined> {
  const cached = tabMainHost.get(tabId);
  if (cached) return cached;
  try {
    const key = `tabHost:${tabId}`;
    const data = await chrome.storage.session.get(key);
    const host = data[key] as string | undefined;
    if (host) tabMainHost.set(tabId, host);
    return host;
  } catch {
    return undefined;
  }
}

export function resetTabSession(tabId: number): void {
  tabSessionExternal.set(tabId, 0);
  perfBytesByUrl.delete(tabId);
  clearSessionSpeed(tabId);
}

export function clearTab(tabId: number): void {
  tabMainHost.delete(tabId);
  tabSessionExternal.delete(tabId);
  tabPageGeo.delete(tabId);
  perfBytesByUrl.delete(tabId);
  clearSessionSpeed(tabId);
  void chrome.storage.session.remove(`tabHost:${tabId}`).catch(() => {});
}

export function hasWebRequestCounted(requestId: string): boolean {
  return webRequestCounted.has(requestId);
}

export async function ingestWebRequest(
  tabId: number,
  requestId: string,
  url: string,
  bytes: number,
  ip?: string
): Promise<void> {
  if (bytes <= 0) return;
  if (webRequestCounted.has(requestId)) return;

  const host = extractHostname(url);
  if (!host) return;

  const tabUrlKey = `${tabId}|${host}|${url}`;
  const perfTotal = perfBytesByUrl.get(tabId)?.get(url) ?? 0;
  if (isStreamingMediaUrl(url) && perfTotal > 0) {
    webRequestCounted.add(requestId);
    return;
  }

  webRequestCounted.add(requestId);
  const webAlready = webBytesByTabUrl.get(tabUrlKey) ?? 0;
  webBytesByTabUrl.set(tabUrlKey, webAlready + bytes);

  const { border, geo } = await detectBorder(url, ip);
  const kind = mapInitiatorToKind('', url);
  await applyTraffic(tabId, host, border, bytes, kind, geo, url);
}

export async function ingestPerformanceDeltas(
  tabId: number,
  deltas: TrafficDelta[]
): Promise<void> {
  if (!deltas.length) return;

  let perfMap = perfBytesByUrl.get(tabId);
  if (!perfMap) {
    perfMap = new Map();
    perfBytesByUrl.set(tabId, perfMap);
  }

  for (const { url, bytes, kind } of deltas) {
    if (bytes <= 0) continue;
    const host = extractHostname(url);
    if (!host) continue;

    const tabUrlKey = `${tabId}|${host}|${url}`;
    const webAlready = webBytesByTabUrl.get(tabUrlKey) ?? 0;
    const prev = perfMap.get(url) ?? 0;
    const newTotal = prev + bytes;
    perfMap.set(url, newTotal);

    let toCount = bytes;
    if (webAlready >= newTotal) continue;
    if (webAlready > prev) toCount = newTotal - webAlready;
    if (toCount <= 0) continue;

    const { border, geo } = await detectBorder(url);
    await applyTraffic(tabId, host, border, toCount, kind, geo, url);
  }
}

async function applyTraffic(
  tabId: number,
  host: string,
  border: BorderClass,
  bytes: number,
  kind: TrafficKind,
  geo: GeoInfo,
  resourceUrl: string
): Promise<void> {
  let stats = pendingStats ?? (await ensureTodayStats());
  const settings = await getSettings();
  const homeCode = settings.homeCountryCode;
  let effectiveBorder = border;

  const mainHost = tabMainHost.get(tabId) ?? (await getTabMainHost(tabId));
  const isMedia =
    kind === 'media' || isStreamingMediaUrl(resourceUrl) || isForeignMediaHost(host);
  if (isMedia && (isForeignMediaHost(host) || border === 'foreign')) {
    effectiveBorder = 'foreign';
  } else if (isMedia && mainHost) {
    const page = await detectBorder(`https://${mainHost}/`);
    if (page.border === 'foreign') effectiveBorder = 'foreign';
  }

  if (effectiveBorder === 'domestic') {
    stats = {
      ...stats,
      internalBytes: stats.internalBytes + bytes,
      internalByKind: {
        ...stats.internalByKind,
        [kind]: stats.internalByKind[kind] + bytes,
      },
    };
  } else {
    stats = {
      ...stats,
      externalBytes: stats.externalBytes + bytes,
      externalByKind: {
        ...stats.externalByKind,
        [kind]: stats.externalByKind[kind] + bytes,
      },
    };
    stats = addForeignDomain(stats, host, bytes, geo);
    stats = addExternalCountryTraffic(stats, geo, bytes, homeCode);

    const session = (tabSessionExternal.get(tabId) ?? 0) + bytes;
    tabSessionExternal.set(tabId, session);
    recordSessionSample(tabId, session);

    if (mainHost) {
      const page = await detectBorder(`https://${mainHost}/`);
      if (page.border === 'foreign' || effectiveBorder === 'foreign') {
        tabPageGeo.set(tabId, page.geo);
        await notifyTab(tabId, mainHost, true, session, stats.externalBytes, page.geo);
      }
    }
  }

  pendingStats = stats;
  scheduleFlush();
  scheduleLiveBroadcast();
}

function scheduleLiveBroadcast(): void {
  if (broadcastTimer) return;
  broadcastTimer = setTimeout(() => {
    broadcastTimer = null;
    void broadcastLiveUpdates();
  }, BROADCAST_MS);
}

async function broadcastLiveUpdates(): Promise<void> {
  const stats = pendingStats ?? (await ensureTodayStats());
  const settings = await getSettings();
  try {
    await chrome.runtime.sendMessage({ type: 'STATS_CHANGED' });
  } catch {
    /* popup/options закрыты */
  }

  for (const [tabId, mainHost] of tabMainHost) {
    const page = await detectBorder(`https://${mainHost}/`);
    if (page.border !== 'foreign') continue;
    if (settings.ignoredHosts.includes(mainHost)) continue;
    const session = tabSessionExternal.get(tabId) ?? 0;
    const geo = tabPageGeo.get(tabId) ?? page.geo;
    await notifyTab(tabId, mainHost, true, session, stats.externalBytes, geo);
  }
}

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flush();
  }, FLUSH_MS);
}

async function flush(): Promise<void> {
  if (!pendingStats) return;
  const stats = pendingStats;
  pendingStats = null;
  await saveDailyStats(stats);
  await updateLimitsUI(stats);
  try {
    await chrome.runtime.sendMessage({ type: 'STATS_CHANGED' });
  } catch {
    /* no listeners */
  }
}

export async function flushNow(): Promise<void> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  await flush();
}

async function notifyTab(
  tabId: number,
  host: string,
  isForeign: boolean,
  sessionExternalBytes: number,
  dailyExternalBytes: number,
  geo: GeoInfo
): Promise<void> {
  const settings = await getSettings();
  const show =
    isForeign && settings.showBanner && host && !settings.ignoredHosts.includes(host);

  try {
    await chrome.tabs.sendMessage(tabId, {
      type: 'BORDER_STATE',
      payload: {
        isForeign: show,
        host,
        sessionExternalBytes,
        sessionSpeedBps: getSessionSpeedBps(tabId),
        dailyExternalBytes,
        dailyLimitMB: settings.dailyLimitMB,
        limitPercent: limitPercent(dailyExternalBytes, settings.dailyLimitMB),
        countryCode: geo.countryCode,
        countryName: geo.countryName,
        region: geo.region,
        city: geo.city,
      },
    });
  } catch {
    /* content script not ready */
  }
}

export async function getLiveStatsForTab(tabId: number): Promise<{
  sessionExternalBytes: number;
  dailyExternalBytes: number;
  dailyLimitMB: number;
}> {
  const settings = await getSettings();
  const stats = pendingStats ?? (await ensureTodayStats());
  return {
    sessionExternalBytes: tabSessionExternal.get(tabId) ?? 0,
    dailyExternalBytes: stats.externalBytes,
    dailyLimitMB: settings.dailyLimitMB,
  };
}
