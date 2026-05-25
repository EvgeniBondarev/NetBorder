import {
  COLORS,
  LIMIT_WARNING_RATIO,
  STORAGE_KEYS,
  ALARM_NAMES,
} from '../shared/constants';
import { bytesToMB, formatMB, type DailyStats } from '../shared/types';
import { getSettings } from './storage';
import {
  applyLimitBlinkIcon,
  refreshAllTabIcons,
  setLimitBlinkActive,
} from './action-icon';

let blinkState = false;

export async function updateLimitsUI(stats: DailyStats): Promise<void> {
  const settings = await getSettings();
  const limitBytes = settings.dailyLimitMB * 1024 * 1024;
  const ratio = limitBytes > 0 ? stats.externalBytes / limitBytes : 0;
  const percent = Math.min(100, Math.round(ratio * 100));

  if (ratio >= 1) {
    await chrome.action.setBadgeText({ text: '!' });
    await chrome.action.setBadgeBackgroundColor({ color: COLORS.danger });
    await startBadgeBlink();
    await maybeNotify('limit100', `Лимит внешнего трафика исчерпан (${formatMB(stats.externalBytes)} МБ)`);
  } else if (ratio >= LIMIT_WARNING_RATIO) {
    await chrome.action.setBadgeText({ text: `${percent}%` });
    await chrome.action.setBadgeBackgroundColor({ color: COLORS.danger });
    await startBadgeBlink();
    await maybeNotify(
      'limit80',
      `Внешний трафик: ${percent}% дневного лимита (${formatMB(stats.externalBytes)} / ${settings.dailyLimitMB} МБ)`
    );
  } else {
    await chrome.action.setBadgeText({ text: '' });
    await stopBadgeBlink();
  }
}

async function maybeNotify(id: string, message: string): Promise<void> {
  const key = `notified_${id}_${new Date().toDateString()}`;
  const stored = await chrome.storage.local.get(key);
  if (stored[key]) return;
  await chrome.storage.local.set({ [key]: true });
  await chrome.notifications.create(id, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('public/icons/icon-128.png'),
    title: 'NetBorder',
    message,
  });
}

export async function startBadgeBlink(): Promise<void> {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.badgeBlink);
  if (stored[STORAGE_KEYS.badgeBlink]) return;
  await chrome.storage.local.set({ [STORAGE_KEYS.badgeBlink]: true });
  setLimitBlinkActive(true);
  await chrome.alarms.create(ALARM_NAMES.badgeBlink, { periodInMinutes: 0.5 });
}

export async function stopBadgeBlink(): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.badgeBlink]: false });
  await chrome.alarms.clear(ALARM_NAMES.badgeBlink);
  blinkState = false;
  setLimitBlinkActive(false);
  await refreshAllTabIcons();
}

export async function handleBadgeBlinkAlarm(): Promise<void> {
  blinkState = !blinkState;
  await applyLimitBlinkIcon(blinkState);
}

export function resetDailyNotifications(): void {
  const today = new Date().toDateString();
  void chrome.storage.local.get(null).then((all) => {
    const keys = Object.keys(all).filter(
      (k) => k.startsWith('notified_') && !k.endsWith(today)
    );
    if (keys.length) void chrome.storage.local.remove(keys);
  });
}

export function exportStatsCsv(stats: DailyStats): string {
  const header = 'date,internal_mb,external_mb,top_foreign_domains';
  const domains = stats.foreignDomains
    .slice(0, 5)
    .map((d) => `${d.host}:${bytesToMB(d.bytes).toFixed(2)}MB`)
    .join(';');
  const row = [
    stats.date,
    bytesToMB(stats.internalBytes).toFixed(2),
    bytesToMB(stats.externalBytes).toFixed(2),
    `"${domains}"`,
  ].join(',');
  return `${header}\n${row}\n`;
}
