/**
 * Подсчёт байт потокового видео (YouTube / googlevideo) через filterResponseData.
 * В Chrome 106+ при наличии API; иначе — только заголовки Content-Range.
 */
import { ingestWebRequest } from './traffic-aggregator';
import { isStreamingMediaUrl } from '../shared/response-bytes';

const streamWatchIds = new Set<string>();

type StreamFilter = {
  ondata: ((event: { data: ArrayBuffer }) => void) | null;
  onstop: (() => void) | null;
  onerror: (() => void) | null;
  write: (data: ArrayBuffer) => void;
  close: () => void;
  disconnect: () => void;
};

type WebRequestWithFilter = typeof chrome.webRequest & {
  filterResponseData?: (requestId: string) => StreamFilter;
};

function getFilterApi(): WebRequestWithFilter['filterResponseData'] | undefined {
  return (chrome.webRequest as WebRequestWithFilter).filterResponseData;
}

export function isStreamWatchActive(requestId: string): boolean {
  return streamWatchIds.has(requestId);
}

export function attachStreamByteCounter(details: chrome.webRequest.OnBeforeRequestDetails): void {
  if (details.tabId < 0) return;
  if (!isStreamingMediaUrl(details.url)) return;

  const filterResponseData = getFilterApi();
  if (!filterResponseData) return;

  streamWatchIds.add(details.requestId);
  let bytes = 0;
  let closed = false;

  const finish = (): void => {
    if (closed) return;
    closed = true;
    streamWatchIds.delete(details.requestId);
    if (bytes > 0) {
      void ingestWebRequest(
        details.tabId,
        details.requestId,
        details.url,
        bytes,
        undefined
      );
    }
  };

  try {
    const filter = filterResponseData(details.requestId);
    filter.ondata = (event) => {
      bytes += event.data.byteLength;
      filter.write(event.data);
    };
    filter.onstop = () => {
      try {
        filter.disconnect();
      } catch {
        /* already closed */
      }
      finish();
    };
    filter.onerror = () => {
      try {
        filter.disconnect();
      } catch {
        /* ignore */
      }
      finish();
    };
  } catch {
    streamWatchIds.delete(details.requestId);
  }
}
