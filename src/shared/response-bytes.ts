/** Размер ответа по заголовкам webRequest (сегменты YouTube / DASH / HLS). */

export function parseContentRange(value: string): number {
  const m = /^bytes\s*(\d+)\s*-\s*(\d+)\s*\/\s*(\d+|\*)/i.exec(value.trim());
  if (!m) return 0;
  const start = Number(m[1]);
  const end = Number(m[2]);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return end - start + 1;
}

export function parseResponseBytes(
  headers: chrome.webRequest.HttpHeader[] | undefined,
  statusCode = 200
): number {
  if (!headers || statusCode === 204 || statusCode === 304) return 0;

  let contentLength = 0;
  let contentRange = 0;

  for (const h of headers) {
    const name = h.name.toLowerCase();
    if (name === 'content-length' && h.value) {
      const n = parseInt(h.value, 10);
      if (Number.isFinite(n) && n > contentLength) contentLength = n;
    }
    if (name === 'content-range' && h.value) {
      const n = parseContentRange(h.value);
      if (n > contentRange) contentRange = n;
    }
  }

  return Math.max(contentLength, contentRange);
}

/** Размер из заголовков Response (доступны в page fetch, не в Performance API). */
export function parseHeaderPair(
  contentLength: string | null,
  contentRange: string | null
): number {
  let len = 0;
  let range = 0;
  if (contentLength) {
    const n = parseInt(contentLength, 10);
    if (Number.isFinite(n) && n > 0) len = n;
  }
  if (contentRange) {
    const n = parseContentRange(contentRange);
    if (n > 0) range = n;
  }
  return Math.max(len, range);
}

/** Range в запросе: bytes=0-1048575 */
export function parseRequestRange(headers: { name: string; value?: string }[] | undefined): number {
  if (!headers) return 0;
  for (const h of headers) {
    if (h.name.toLowerCase() !== 'range' || !h.value) continue;
    const m = /^bytes=(\d+)-(\d+)/i.exec(h.value.trim());
    if (!m) return 0;
    const start = Number(m[1]);
    const end = Number(m[2]);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
    return end - start + 1;
  }
  return 0;
}

/** Потоковое видео: чанки без Content-Length, но с телом в webRequest. */
export function isStreamingMediaUrl(url: string): boolean {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    const pathQuery = (u.pathname + u.search).toLowerCase();

    if (host.includes('googlevideo.com') || host.includes('gvt1.com')) return true;
    if (host.includes('youtube.com') && pathQuery.includes('videoplayback')) return true;
    if (/\.(m4s|m3u8|mp4|webm|ts|cmfv|mpd)(\?|$)/i.test(pathQuery)) return true;
    if (/videoplayback|mime=video|mime=audio|sqp=/i.test(pathQuery)) return true;
    return false;
  } catch {
    return false;
  }
}
