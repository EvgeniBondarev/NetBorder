import { ALARM_NAMES, STORAGE_KEYS } from '../shared/constants';
import { initGeoLookup, lookupHostIpRows } from './geo/lookup';
import { extractHostname } from '../shared/tld';
import {
  initTrafficMonitor,
  evaluateTabNavigation,
  refreshTabState,
  handleTrafficBatch,
  getTabLiveState,
} from './traffic-monitor';
import { flushNow } from './traffic-aggregator';
import {
  ensureTodayStats,
  getDailyStats,
  getSettings,
  invalidateSettingsCache,
  saveSettings,
  pruneGeoCache,
} from './storage';
import {
  handleBadgeBlinkAlarm,
  resetDailyNotifications,
  stopBadgeBlink,
  updateLimitsUI,
} from './limits';
import { clearHostCache, clearHostAndDnsCache } from './border-detector';
import { normalizeHomeCountryCode } from '../shared/home-country';
import { setLimitBlinkActive, showActiveTabIcon } from './action-icon';
import type { TrafficDelta } from '../shared/traffic-types';
import type { Settings } from '../shared/types';
import { todayLocal } from '../shared/types';

void init();

async function init(): Promise<void> {
  await getSettings();
  await initGeoLookup();
  initTrafficMonitor();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes[STORAGE_KEYS.settings]) {
      invalidateSettingsCache();
    }
  });

  chrome.alarms.create(ALARM_NAMES.dateRollover, { periodInMinutes: 1 });

  const stats = await ensureTodayStats();
  const blinkStored = await chrome.storage.local.get(STORAGE_KEYS.badgeBlink);
  setLimitBlinkActive(!!blinkStored[STORAGE_KEYS.badgeBlink]);
  await updateLimitsUI(stats);
  await refreshAllTabs();

  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' && tab.url) {
      void evaluateTabNavigation(tabId, tab.url).then(() => {
        if (tab.active) void showActiveTabIcon(tabId);
      });
    }
  });

  chrome.tabs.onActivated.addListener((activeInfo) => {
    void onTabActivated(activeInfo.tabId);
  });

  chrome.windows.onFocusChanged.addListener((windowId) => {
    if (windowId === chrome.windows.WINDOW_ID_NONE) return;
    void refreshActiveTabIconFromWindow(windowId);
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    void handleMessage(message, sender, sendResponse);
    return true;
  });

  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM_NAMES.dateRollover) {
      void handleDateRollover();
    }
    if (alarm.name === ALARM_NAMES.badgeBlink) {
      void handleBadgeBlinkAlarm();
    }
  });

  chrome.runtime.onStartup.addListener(() => {
    void refreshAllTabs();
  });
}

async function handleDateRollover(): Promise<void> {
  const stats = await getDailyStats();
  if (stats.date !== todayLocal()) {
    clearHostAndDnsCache();
    resetDailyNotifications();
    await stopBadgeBlink();
    const fresh = await ensureTodayStats();
    await updateLimitsUI(fresh);
  }
  await pruneGeoCache();
}

async function handleMessage(
  message: { type: string; host?: string; settings?: Settings },
  sender: chrome.runtime.MessageSender,
  sendResponse: (response: unknown) => void
): Promise<void> {
  if (message.type === 'GET_STATS') {
    await flushNow();
    const stats = await ensureTodayStats();
    const settings = await getSettings();
    sendResponse({ type: 'STATS', payload: { stats, settings } });
    return;
  }

  if (message.type === 'IGNORE_HOST' && message.host) {
    const settings = await getSettings();
    if (!settings.ignoredHosts.includes(message.host)) {
      settings.ignoredHosts.push(message.host);
      await saveSettings(settings);
    }
    await refreshAllTabs();
    sendResponse({ ok: true });
    return;
  }

  if (message.type === 'UPDATE_SETTINGS' && message.settings) {
    const prev = await getSettings();
    const next = {
      ...message.settings,
      homeCountryCode: normalizeHomeCountryCode(
        message.settings.homeCountryCode ?? prev.homeCountryCode
      ),
    };
    const homeChanged = prev.homeCountryCode !== next.homeCountryCode;
    await saveSettings(next);
    if (homeChanged) clearHostCache();
    const stats = await ensureTodayStats();
    void updateLimitsUI(stats);
    sendResponse({ ok: true });
    void refreshTabsAfterSettingsChange(homeChanged);
    return;
  }

  if (message.type === 'REMOVE_IGNORED_HOST' && message.host) {
    const settings = await getSettings();
    settings.ignoredHosts = settings.ignoredHosts.filter((h) => h !== message.host);
    await saveSettings(settings);
    await refreshAllTabs();
    sendResponse({ ok: true });
    return;
  }

  if (message.type === 'PAGE_NAVIGATED' && message.host && sender.tab?.id) {
    const navUrl = (message as { url?: string }).url;
    const tab = await chrome.tabs.get(sender.tab.id);
    const url = navUrl && navUrl.startsWith('http') ? navUrl : tab.url;
    if (url) await evaluateTabNavigation(sender.tab.id, url);
    sendResponse({ ok: true });
    return;
  }

  if (message.type === 'TRAFFIC_BATCH' && sender.tab?.id) {
    const deltas = (message as { deltas?: TrafficDelta[] }).deltas ?? [];
    await handleTrafficBatch(sender.tab.id, deltas);
    sendResponse({ ok: true });
    return;
  }

  if (message.type === 'GET_LIVE_STATE' && sender.tab?.id) {
    const state = await getTabLiveState(sender.tab.id);
    sendResponse({ type: 'LIVE_STATE', ...state });
    return;
  }

  if (message.type === 'GET_HOST_IP_INFO') {
    let host = message.host;
    if (!host && sender.tab?.id) {
      const tab = await chrome.tabs.get(sender.tab.id);
      host = tab.url ? extractHostname(tab.url) ?? '' : '';
    }
    if (!host) {
      sendResponse({ type: 'HOST_IP_INFO', host: '', rows: [] });
      return;
    }
    const rows = await lookupHostIpRows(host);
    sendResponse({ type: 'HOST_IP_INFO', host, rows });
    return;
  }
}

async function onTabActivated(tabId: number): Promise<void> {
  await refreshTabState(tabId);
  await showActiveTabIcon(tabId);
}

async function refreshActiveTabIconFromWindow(windowId: number): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, windowId });
  if (tab?.id !== undefined) await showActiveTabIcon(tab.id);
}

async function refreshAllTabs(): Promise<void> {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.id !== undefined && tab.url) {
      await evaluateTabNavigation(tab.id, tab.url);
    }
  }
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (active?.id !== undefined) await showActiveTabIcon(active.id);
}

/** После смены настроек — сначала активная вкладка, остальные в фоне */
async function refreshTabsAfterSettingsChange(homeChanged: boolean): Promise<void> {
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (active?.id !== undefined && active.url) {
    await evaluateTabNavigation(active.id, active.url);
    await showActiveTabIcon(active.id);
  }

  if (!homeChanged) return;

  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.id === undefined || !tab.url || tab.id === active?.id) continue;
    void evaluateTabNavigation(tab.id, tab.url);
  }
}
