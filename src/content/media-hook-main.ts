/**
 * MAIN world: на YouTube fetch/XHR отдают Content-Range/Length,
 * Performance API в изолированном мире — 0 байт (cross-origin).
 */
import { parseHeaderPair, isStreamingMediaUrl } from '../shared/response-bytes';

const SOURCE = 'netborder-media-hook';

function report(url: string, bytes: number): void {
  if (bytes <= 0 || !url.startsWith('http')) return;
  window.postMessage({ source: SOURCE, url, bytes }, '*');
}

function bytesFromResponse(headers: Headers): number {
  return parseHeaderPair(
    headers.get('content-length'),
    headers.get('content-range')
  );
}

function resolveUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  if (input instanceof Request) return input.url;
  return '';
}

const origFetch = window.fetch.bind(window);
window.fetch = async function (
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const res = await origFetch(input, init);
  try {
    const url = resolveUrl(input);
    if (isStreamingMediaUrl(url)) {
      const bytes = bytesFromResponse(res.headers);
      if (bytes > 0) report(url, bytes);
    }
  } catch {
    /* ignore */
  }
  return res;
};

const xhrProto = XMLHttpRequest.prototype;
const origOpen = xhrProto.open;
const origSend = xhrProto.send;

xhrProto.open = function (
  this: XMLHttpRequest,
  method: string,
  url: string | URL,
  async?: boolean,
  username?: string | null,
  password?: string | null
) {
  (this as XMLHttpRequest & { __nbUrl?: string }).__nbUrl =
    typeof url === 'string' ? url : url.href;
  return origOpen.call(this, method, url, async ?? true, username, password);
};

xhrProto.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
  this.addEventListener(
    'load',
    () => {
      try {
        const url = (this as XMLHttpRequest & { __nbUrl?: string }).__nbUrl ?? '';
        if (!isStreamingMediaUrl(url)) return;
        const bytes = parseHeaderPair(
          this.getResponseHeader('content-length'),
          this.getResponseHeader('content-range')
        );
        if (bytes > 0) report(url, bytes);
      } catch {
        /* ignore */
      }
    },
    { once: true }
  );
  return origSend.call(this, body);
};
