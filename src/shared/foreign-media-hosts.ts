/** CDN/хосты видеопотоков — всегда «внешний» трафик (не RU CDN edge). */

const FOREIGN_MEDIA_SUFFIXES = [
  'googlevideo.com',
  'gvt1.com',
  'youtube.com',
  'ytimg.com',
  'ggpht.com',
  'googleusercontent.com',
  'youtu.be',
];

export function isForeignMediaHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return FOREIGN_MEDIA_SUFFIXES.some((s) => h === s || h.endsWith(`.${s}`));
}
