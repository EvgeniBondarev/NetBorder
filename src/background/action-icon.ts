import { EXTENSION_ICONS } from '../shared/icon-paths';
import type { BorderClass } from '../shared/types';

export type TabIconStatus = BorderClass | 'neutral';

type IconSet = keyof typeof EXTENSION_ICONS;

const tabStatus = new Map<number, TabIconStatus>();
let limitBlinkActive = false;

export function setLimitBlinkActive(active: boolean): void {
  limitBlinkActive = active;
}

function resolvePaths(set: IconSet): Record<number, string> {
  const rel = EXTENSION_ICONS[set];
  return {
    16: chrome.runtime.getURL(rel[16]),
    32: chrome.runtime.getURL(rel[32]),
  };
}

async function setToolbarIcon(set: IconSet, tabId?: number): Promise<void> {
  const paths = resolvePaths(set);
  const details: chrome.action.TabIconDetails = { path: paths };
  if (tabId !== undefined) details.tabId = tabId;

  try {
    await chrome.action.setIcon(details);
  } catch (err) {
    console.warn('[NetBorder] setIcon failed', set, err);
  }
}

export async function syncTabIcon(tabId: number): Promise<void> {
  if (limitBlinkActive) return;
  const status = tabStatus.get(tabId) ?? 'neutral';
  await setToolbarIcon(status, tabId);
}

export function setTabIconStatus(tabId: number, status: TabIconStatus): void {
  tabStatus.set(tabId, status);
  void syncTabIcon(tabId);
  void showActiveTabIcon(tabId);
}

export function clearTabIconStatus(tabId: number): void {
  tabStatus.delete(tabId);
}

export async function showActiveTabIcon(tabId: number): Promise<void> {
  if (limitBlinkActive) return;
  const status = tabStatus.get(tabId) ?? 'neutral';
  await setToolbarIcon(status);
  await setToolbarIcon(status, tabId);
}

export async function refreshAllTabIcons(): Promise<void> {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.id !== undefined) await syncTabIcon(tab.id);
  }
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (active?.id !== undefined) await showActiveTabIcon(active.id);
}

export async function applyLimitBlinkIcon(showAlert: boolean): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) return;
  const status = showAlert ? 'alert' : (tabStatus.get(tab.id) ?? 'neutral');
  await setToolbarIcon(status);
}

export function borderToIconStatus(
  border: BorderClass,
  host: string,
  ignored: boolean
): TabIconStatus {
  if (!host || ignored) return 'neutral';
  return border === 'foreign' ? 'foreign' : 'domestic';
}
