/** Пути к PNG — должны быть перечислены в manifest (web_accessible_resources), иначе CRXJS не копирует в dist */
export const EXTENSION_ICONS = {
  domestic: {
    16: 'public/icons/icon-domestic-16.png',
    32: 'public/icons/icon-domestic-32.png',
  },
  foreign: {
    16: 'public/icons/icon-foreign-16.png',
    32: 'public/icons/icon-foreign-32.png',
  },
  neutral: {
    16: 'public/icons/icon-neutral-16.png',
    32: 'public/icons/icon-neutral-32.png',
  },
  alert: {
    16: 'public/icons/icon-alert-16.png',
    32: 'public/icons/icon-alert-32.png',
  },
} as const;

/** Для manifest.json — все файлы, которые должны попасть в сборку */
export const ALL_ICON_MANIFEST_PATHS = [
  'public/icons/icon-16.png',
  'public/icons/icon-32.png',
  'public/icons/icon-48.png',
  'public/icons/icon-128.png',
  'public/icons/icon-domestic-16.png',
  'public/icons/icon-domestic-32.png',
  'public/icons/icon-foreign-16.png',
  'public/icons/icon-foreign-32.png',
  'public/icons/icon-neutral-16.png',
  'public/icons/icon-neutral-32.png',
  'public/icons/icon-alert-16.png',
  'public/icons/icon-alert-32.png',
  'public/icons/icon-alert-48.png',
];
