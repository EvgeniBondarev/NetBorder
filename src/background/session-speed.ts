/** Скользящее окно + сглаживание темпа сессии (КБ/с в баннере). */

const WINDOW_MS = 7000;
const IDLE_MS = 3500;
const EMA_ALPHA = 0.22;
const SHOW_MIN_BPS = 48 * 1024;

interface Sample {
  ts: number;
  sessionBytes: number;
}

const samplesByTab = new Map<number, Sample[]>();
const smoothedBpsByTab = new Map<number, number>();

export function recordSessionSample(tabId: number, sessionBytes: number): void {
  const now = Date.now();
  let list = samplesByTab.get(tabId) ?? [];
  const last = list[list.length - 1];
  if (last && last.sessionBytes === sessionBytes && now - last.ts < 120) return;

  list.push({ ts: now, sessionBytes });
  const cutoff = now - WINDOW_MS * 2;
  list = list.filter((s) => s.ts >= cutoff);
  samplesByTab.set(tabId, list);
}

function rawSpeedBps(tabId: number): number {
  const list = samplesByTab.get(tabId);
  if (!list || list.length < 2) return 0;

  const now = Date.now();
  const last = list[list.length - 1];
  if (now - last.ts > IDLE_MS) return 0;

  const recent = list.filter((s) => s.ts >= now - WINDOW_MS);
  const window = recent.length >= 2 ? recent : list;
  const first = window[0];
  const dt = (last.ts - first.ts) / 1000;
  if (dt < 0.5) return 0;

  const delta = last.sessionBytes - first.sessionBytes;
  return delta > 0 ? delta / dt : 0;
}

export function getSessionSpeedBps(tabId: number): number {
  const raw = rawSpeedBps(tabId);
  if (raw <= 0) {
    const prev = smoothedBpsByTab.get(tabId) ?? 0;
    if (prev > 0) {
      const decayed = prev * 0.55;
      if (decayed < SHOW_MIN_BPS) {
        smoothedBpsByTab.delete(tabId);
        return 0;
      }
      smoothedBpsByTab.set(tabId, decayed);
      return decayed;
    }
    return 0;
  }

  const prev = smoothedBpsByTab.get(tabId) ?? raw;
  const next = prev + (raw - prev) * EMA_ALPHA;
  smoothedBpsByTab.set(tabId, next);
  return next < SHOW_MIN_BPS ? 0 : next;
}

export function clearSessionSpeed(tabId: number): void {
  samplesByTab.delete(tabId);
  smoothedBpsByTab.delete(tabId);
}
