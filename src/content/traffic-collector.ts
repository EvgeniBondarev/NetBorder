import { TRAFFIC_SCAN_MS } from '../shared/constants';
import {
  guardInterval,
  isExtensionAlive,
  onExtensionTeardown,
  safeSendMessage,
} from '../shared/extension-context';
import { isStreamingMediaUrl } from '../shared/response-bytes';
import { mapInitiatorToKind, type TrafficDelta } from '../shared/traffic-types';

const MEDIA_HOOK_SOURCE = 'netborder-media-hook';

const seenTransfer = new Map<string, number>();
const SCAN_MS = TRAFFIC_SCAN_MS;

let observer: PerformanceObserver | null = null;
let scanTimer: ReturnType<typeof setInterval> | null = null;

function resourceBytes(entry: PerformanceResourceTiming): number {
  if (entry.transferSize > 0) return entry.transferSize;
  if (entry.encodedBodySize > 0) return entry.encodedBodySize + 80;
  if (entry.decodedBodySize > 0) return entry.decodedBodySize + 80;
  return 0;
}

/** Уникальный ключ: один URL может отдавать несколько range-чанков (YouTube). */
function entryKey(entry: PerformanceResourceTiming): string {
  const end = Math.round(entry.responseEnd * 1000);
  const size = entry.transferSize || entry.encodedBodySize || entry.decodedBodySize;
  return `${entry.name}|${end}|${size}`;
}

function processEntry(entry: PerformanceResourceTiming): TrafficDelta | null {
  const url = entry.name;
  if (!url.startsWith('http')) return null;

  const total = resourceBytes(entry);
  if (total <= 0) return null;

  const key = entryKey(entry);
  const prev = seenTransfer.get(key) ?? 0;
  if (total <= prev) return null;

  seenTransfer.set(key, total);
  const kind = mapInitiatorToKind(entry.initiatorType, url);
  return { url, bytes: total - prev, kind };
}

function scanNavigation(): TrafficDelta | null {
  const nav = performance.getEntriesByType('navigation')[0] as
    | PerformanceNavigationTiming
    | undefined;
  if (!nav) return null;

  const url = nav.name;
  if (!url.startsWith('http')) return null;

  const total = resourceBytes(nav as unknown as PerformanceResourceTiming);
  if (total <= 0) return null;

  const key = `nav:${url}`;
  const prev = seenTransfer.get(key) ?? 0;
  if (total <= prev) return null;
  seenTransfer.set(key, total);
  return { url, bytes: total - prev, kind: 'document' };
}

function collectDeltas(): TrafficDelta[] {
  const deltas: TrafficDelta[] = [];
  const navDelta = scanNavigation();
  if (navDelta) deltas.push(navDelta);

  for (const raw of performance.getEntriesByType('resource')) {
    const d = processEntry(raw as PerformanceResourceTiming);
    if (d) deltas.push(d);
  }
  return deltas;
}

function sendBatch(deltas: TrafficDelta[]): void {
  if (!deltas.length || !isExtensionAlive()) return;
  safeSendMessage({ type: 'TRAFFIC_BATCH', deltas });
}

function onObserver(list: PerformanceObserverEntryList): void {
  if (!isExtensionAlive()) return;
  const batch: TrafficDelta[] = [];
  for (const raw of list.getEntries()) {
    const d = processEntry(raw as PerformanceResourceTiming);
    if (d) batch.push(d);
  }
  sendBatch(batch);
}

function startObserver(): void {
  if (observer) return;
  try {
    observer = new PerformanceObserver(onObserver);
    observer.observe({ type: 'resource', buffered: true });
  } catch {
    /* unsupported */
  }
}

function periodicScan(): void {
  sendBatch(collectDeltas());
}

function resetSeen(): void {
  seenTransfer.clear();
}

function stopCollector(): void {
  if (scanTimer) {
    clearInterval(scanTimer);
    scanTimer = null;
  }
  try {
    observer?.disconnect();
  } catch {
    /* ignore */
  }
  observer = null;
}

onExtensionTeardown(stopCollector);

startObserver();
scanTimer = guardInterval(periodicScan, SCAN_MS);

window.addEventListener('pageshow', (e) => {
  if (!isExtensionAlive()) return;
  if (e.persisted) resetSeen();
  periodicScan();
});

window.addEventListener('message', (event) => {
  if (event.source !== window || event.data?.source !== MEDIA_HOOK_SOURCE) return;
  const url = event.data.url as string | undefined;
  const bytes = event.data.bytes as number | undefined;
  if (!url || !bytes || !isStreamingMediaUrl(url)) return;
  sendBatch([{ url, bytes, kind: 'media' }]);
});

safeSendMessage({ type: 'TRAFFIC_COLLECTOR_READY' });
