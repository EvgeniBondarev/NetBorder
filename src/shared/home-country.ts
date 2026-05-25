/** Домашняя страна пользователя (не «внешний» трафик). */

export interface HomeCountryOption {
  code: string;
  name: string;
}

export const HOME_COUNTRY_OPTIONS: HomeCountryOption[] = [
  { code: 'RU', name: 'Россия' },
  { code: 'BY', name: 'Беларусь' },
  { code: 'UA', name: 'Украина' },
  { code: 'KZ', name: 'Казахстан' },
  { code: 'US', name: 'США' },
  { code: 'DE', name: 'Германия' },
  { code: 'GB', name: 'Великобритания' },
  { code: 'FR', name: 'Франция' },
  { code: 'PL', name: 'Польша' },
  { code: 'NL', name: 'Нидерланды' },
  { code: 'FI', name: 'Финляндия' },
  { code: 'CN', name: 'Китай' },
  { code: 'IN', name: 'Индия' },
  { code: 'BR', name: 'Бразилия' },
  { code: 'TR', name: 'Турция' },
  { code: 'IL', name: 'Израиль' },
  { code: 'AE', name: 'ОАЭ' },
  { code: 'JP', name: 'Япония' },
  { code: 'KR', name: 'Корея' },
  { code: 'CA', name: 'Канада' },
  { code: 'AU', name: 'Австралия' },
];

const TLDS_BY_HOME: Record<string, readonly string[]> = {
  RU: [
    'ru',
    'рф',
    'su',
    'moscow',
    'tatar',
    'xn--p1ai',
    'xn--90ae',
    'xn--80adxhks',
    'xn--80asehdb',
    'xn--j1amh',
  ],
  BY: ['by', 'бел', 'xn--90ais'],
  UA: ['ua', 'укр', 'xn--j1amh'],
  KZ: ['kz'],
  US: ['us'],
  DE: ['de'],
  GB: ['uk', 'co.uk'],
  FR: ['fr'],
  PL: ['pl'],
  NL: ['nl'],
  FI: ['fi'],
  CN: ['cn'],
  IN: ['in'],
  BR: ['br'],
  TR: ['tr'],
  IL: ['il'],
  AE: ['ae'],
  JP: ['jp'],
  KR: ['kr'],
  CA: ['ca'],
  AU: ['au'],
};

export function normalizeHomeCountryCode(code: string | undefined): string {
  const c = (code || 'RU').toUpperCase().trim();
  return HOME_COUNTRY_OPTIONS.some((o) => o.code === c) ? c : 'RU';
}

export function homeCountryName(code: string): string {
  const c = normalizeHomeCountryCode(code);
  return HOME_COUNTRY_OPTIONS.find((o) => o.code === c)?.name ?? c;
}

export function isHomeCountry(code: string, homeCode: string): boolean {
  if (!code) return false;
  return code.toUpperCase() === normalizeHomeCountryCode(homeCode);
}

export function tldsForHomeCountry(homeCode: string): Set<string> {
  const c = normalizeHomeCountryCode(homeCode);
  return new Set(TLDS_BY_HOME[c] ?? []);
}
