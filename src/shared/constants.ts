export const COLORS = {
  danger: '#FF4E00',
  safe: '#00CC66',
  background: '#1A1A1B',
} as const;

export const SLOGAN = 'Внешний трафик — на виду';

export const DOMESTIC_TLDS = new Set([
  'ru',
  'рф',
  'su',
  'by',
  'бел',
  'moscow',
  'tatar',
  'xn--p1ai',
  'xn--90ais',
  'xn--90ae',
  'xn--80adxhks',
  'xn--80asehdb',
  'xn--j1amh',
]);

/** @deprecated Используйте settings.homeCountryCode */
export const DOMESTIC_COUNTRIES = new Set(['RU', 'BY']);

export const MAX_COUNTRY_STATS = 60;

/** 15 ГБ по умолчанию */
export const DEFAULT_DAILY_LIMIT_MB = 15 * 1024;
export const LIMIT_WARNING_RATIO = 0.8;
export const HOST_CACHE_TTL_MS = 60 * 60 * 1000;
/** Кэш DoH-резолва (dig-подобный) */
export const DNS_CACHE_TTL_MS = 10 * 60 * 1000;
export const GEO_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const BANNER_UPDATE_DEBOUNCE_MS = 200;
export const TRAFFIC_SCAN_MS = 250;
export const TRAFFIC_FLUSH_MS = 350;
export const STATS_POLL_MS = 800;
export const POPUP_POLL_MS = STATS_POLL_MS;
export const BANNER_POLL_MS = 500;
export const LIVE_BROADCAST_MS = 250;
export const MAX_FOREIGN_DOMAINS = 50;
export const TOP_FOREIGN_DISPLAY = 5;
export const HISTORY_DAYS = 30;

export const STORAGE_KEYS = {
  dailyStats: 'dailyStats',
  settings: 'settings',
  geoCache: 'geoCache',
  history: 'history',
  badgeBlink: 'badgeBlink',
} as const;

export const ALARM_NAMES = {
  dateRollover: 'dateRollover',
  badgeBlink: 'badgeBlink',
} as const;
