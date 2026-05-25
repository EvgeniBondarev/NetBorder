export type TrafficKind =
  | 'document'
  | 'script'
  | 'stylesheet'
  | 'image'
  | 'media'
  | 'fetch'
  | 'xhr'
  | 'other';

export type TrafficByKind = Record<TrafficKind, number>;

export const TRAFFIC_KIND_LABELS: Record<TrafficKind, string> = {
  document: 'Страницы',
  script: 'Скрипты',
  stylesheet: 'Стили',
  image: 'Изображения',
  media: 'Видео / аудио',
  fetch: 'Fetch API',
  xhr: 'XHR',
  other: 'Прочее',
};

export function emptyTrafficByKind(): TrafficByKind {
  return {
    document: 0,
    script: 0,
    stylesheet: 0,
    image: 0,
    media: 0,
    fetch: 0,
    xhr: 0,
    other: 0,
  };
}

export function mapInitiatorToKind(
  initiatorType: string,
  url: string
): TrafficKind {
  switch (initiatorType) {
    case 'navigation':
    case 'iframe':
      return 'document';
    case 'script':
      return 'script';
    case 'css':
      return 'stylesheet';
    case 'img':
      return 'image';
    case 'video':
    case 'audio':
      return 'media';
    case 'fetch':
      return 'fetch';
    case 'xmlhttprequest':
      return 'xhr';
    default:
      break;
  }
  const lower = url.toLowerCase();
  if (/\.(m3u8|mpd|mp4|webm|m4s|ts|mov|avi|mkv)(\?|$)/i.test(lower)) return 'media';
  if (/\.(jpg|jpeg|png|gif|webp|svg|ico)(\?|$)/i.test(lower)) return 'image';
  if (/\.(js|mjs)(\?|$)/i.test(lower)) return 'script';
  if (/\.(css)(\?|$)/i.test(lower)) return 'stylesheet';
  return 'other';
}

export interface TrafficDelta {
  url: string;
  bytes: number;
  kind: TrafficKind;
}
