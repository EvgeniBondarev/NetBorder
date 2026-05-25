import {
  clearTab,
  ingestPerformanceDeltas,
  hasWebRequestCounted,
  ingestWebRequest,
  resetTabSession,
  setTabMainHost,
  flushNow,
  getTabMainHost,
  tabSessionExternal,
} from './traffic-aggregator';
import { attachStreamByteCounter, isStreamWatchActive } from './stream-byte-counter';
import { getSettings } from './storage';
import { detectBorder } from './border-detector';
import { ensureTodayStats } from './storage';
import { EMPTY_GEO } from '../shared/geo-info';
import { limitPercent } from '../shared/format';
import { parseRequestRange, parseResponseBytes } from '../shared/response-bytes';
import { getLiveStatsForTab } from './traffic-aggregator';
import { getSessionSpeedBps } from './session-speed';
import { extractHostname } from '../shared/tld';
import type { TrafficDelta } from '../shared/traffic-types';
import { borderToIconStatus, clearTabIconStatus, setTabIconStatus } from './action-icon';

const WEB_REQUEST_EXTRA: ('responseHeaders' | 'extraHeaders')[] = [
  'responseHeaders',
  'extraHeaders',
];

/** Уже учтён по заголовкам (onHeadersReceived) — onCompleted не дублируем */
const headerCountedRequestIds = new Set<string>();
/** Ожидаемый размер из Range в запросе (если в ответе нет Content-Range) */
const pendingRequestBytes = new Map<string, number>();

export function initTrafficMonitor(): void {
  chrome.webRequest.onBeforeRequest.addListener(
    (details) => {
      attachStreamByteCounter(details);
    },
    { urls: ['<all_urls>'] }
  );

  chrome.webRequest.onBeforeSendHeaders.addListener(
    (details) => {
      const rangeBytes = parseRequestRange(details.requestHeaders);
      if (rangeBytes > 0) pendingRequestBytes.set(details.requestId, rangeBytes);
    },
    { urls: ['<all_urls>'] },
    ['requestHeaders', 'extraHeaders']
  );

  chrome.webRequest.onHeadersReceived.addListener(
    (details) => {
      void handleWebRequestHeaders(details);
    },
    { urls: ['<all_urls>'] },
    WEB_REQUEST_EXTRA
  );

  chrome.webRequest.onCompleted.addListener(
    (details) => {
      void handleWebRequest(details);
    },
    { urls: ['<all_urls>'] },
    WEB_REQUEST_EXTRA
  );

  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === 'loading' && tab.url) {
      const host = extractHostname(tab.url);
      if (!host) return;
      void getTabMainHost(tabId).then((prev) => {
        setTabMainHost(tabId, host);
        if (prev && prev !== host) resetTabSession(tabId);
      });
    }
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    void flushNow();
    clearTab(tabId);
    clearTabIconStatus(tabId);
  });

  chrome.webNavigation.onCommitted.addListener((details) => {
    if (details.frameId !== 0) return;
    void evaluateTabNavigation(details.tabId, details.url);
  });

  chrome.webNavigation.onHistoryStateUpdated.addListener((details) => {
    if (details.frameId !== 0) return;
    void evaluateTabNavigation(details.tabId, details.url);
  });
}

async function ingestFromHeaders(
  details: {
    tabId: number;
    requestId: string;
    url: string;
    statusCode: number;
    responseHeaders?: chrome.webRequest.HttpHeader[];
    ip?: string;
  }
): Promise<boolean> {
  if (details.tabId < 0) return false;
  if (details.statusCode >= 400) return false;
  if (isStreamWatchActive(details.requestId)) return false;
  if (hasWebRequestCounted(details.requestId)) return false;
  if (headerCountedRequestIds.has(details.requestId)) return false;

  let bytes = parseResponseBytes(details.responseHeaders, details.statusCode);
  if (bytes <= 0) {
    bytes = pendingRequestBytes.get(details.requestId) ?? 0;
  }
  pendingRequestBytes.delete(details.requestId);
  if (bytes <= 0) return false;

  headerCountedRequestIds.add(details.requestId);
  await ingestWebRequest(
    details.tabId,
    details.requestId,
    details.url,
    bytes,
    details.ip
  );
  return true;
}

async function handleWebRequestHeaders(
  details: chrome.webRequest.OnHeadersReceivedDetails
): Promise<void> {
  await ingestFromHeaders(details);
}

async function handleWebRequest(
  details: chrome.webRequest.OnCompletedDetails
): Promise<void> {
  if (isStreamWatchActive(details.requestId)) return;
  const counted = await ingestFromHeaders(details);
  if (!counted) headerCountedRequestIds.delete(details.requestId);
  else setTimeout(() => headerCountedRequestIds.delete(details.requestId), 60_000);
}

export async function evaluateTabNavigation(
  tabId: number,
  url: string
): Promise<void> {
  const host = extractHostname(url);
  if (!host || isRestrictedUrl(url)) {
    setTabIconStatus(tabId, 'neutral');
    await sendBorderState(tabId, '', false, 0);
    return;
  }

  const settings = await getSettings();
  if (settings.ignoredHosts.includes(host)) {
    setTabMainHost(tabId, host);
    setTabIconStatus(tabId, 'neutral');
    await sendBorderState(tabId, host, false, 0);
    return;
  }

  const prevHost = await getTabMainHost(tabId);
  const hostChanged = prevHost !== host;
  setTabMainHost(tabId, host);
  if (hostChanged) resetTabSession(tabId);

  const { border, geo } = await detectBorder(url);
  const isForeign = border === 'foreign';
  setTabIconStatus(tabId, borderToIconStatus(border, host, false));
  const session = tabSessionExternal.get(tabId) ?? 0;
  const stats = await ensureTodayStats();
  await sendBorderState(tabId, host, isForeign, session, geo, stats.externalBytes);
}

async function sendBorderState(
  tabId: number,
  host: string,
  isForeign: boolean,
  sessionExternalBytes: number,
  geo = EMPTY_GEO,
  dailyExternalBytes?: number
): Promise<void> {
  const settings = await getSettings();
  const daily = dailyExternalBytes ?? (await ensureTodayStats()).externalBytes;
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
        dailyExternalBytes: daily,
        dailyLimitMB: settings.dailyLimitMB,
        limitPercent: limitPercent(daily, settings.dailyLimitMB),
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

export async function getTabLiveState(tabId: number): Promise<{
  payload: import('../shared/types').TabBorderState;
  isForeignPage: boolean;
}> {
  const settings = await getSettings();
  const live = await getLiveStatsForTab(tabId);
  const tab = await chrome.tabs.get(tabId);
  const host = tab.url ? extractHostname(tab.url) : '';
  const ignored = host ? settings.ignoredHosts.includes(host) : false;
  const { border, geo } = host && tab.url ? await detectBorder(tab.url) : { border: 'domestic' as const, geo: EMPTY_GEO };
  const isForeignPage = border === 'foreign' && !ignored;
  const session = live.sessionExternalBytes;

  return {
    isForeignPage,
    payload: {
      isForeign: isForeignPage && settings.showBanner,
      host: host || '',
      sessionExternalBytes: session,
      sessionSpeedBps: getSessionSpeedBps(tabId),
      dailyExternalBytes: live.dailyExternalBytes,
      dailyLimitMB: live.dailyLimitMB,
      limitPercent: limitPercent(live.dailyExternalBytes, live.dailyLimitMB),
      countryCode: geo.countryCode,
      countryName: geo.countryName,
      region: geo.region,
      city: geo.city,
    },
  };
}

export async function handleTrafficBatch(
  tabId: number,
  deltas: TrafficDelta[]
): Promise<void> {
  await ingestPerformanceDeltas(tabId, deltas);
}

function isRestrictedUrl(url: string): boolean {
  return (
    url.startsWith('chrome://') ||
    url.startsWith('chrome-extension://') ||
    url.startsWith('edge://') ||
    url.startsWith('about:') ||
    url.startsWith('devtools://')
  );
}

export async function refreshTabState(tabId: number): Promise<void> {
  const tab = await chrome.tabs.get(tabId);
  if (tab.url) await evaluateTabNavigation(tabId, tab.url);
}
