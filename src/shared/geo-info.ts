export interface GeoInfo {
  countryCode: string;
  countryName: string;
  region: string;
  city: string;
  asn?: number;
  asnOrg?: string;
}

export const EMPTY_GEO: GeoInfo = {
  countryCode: '',
  countryName: '',
  region: '',
  city: '',
};

/** Подсказка города, если в GeoLite2-Country нет city (часто у CDN/операторов) */
export function inferCityHint(geo: GeoInfo): string {
  const city = geo.city?.trim();
  if (city) return city;
  const region = geo.region?.trim();
  if (region) return region;
  const org = (geo.asnOrg || '').toLowerCase();
  if (geo.countryCode === 'RU' && (org.includes('rostelecom') || org.includes('ростелеком'))) {
    return 'Москва (вероятно)';
  }
  return '';
}

export function formatCityRegion(geo: GeoInfo): string {
  const hint = inferCityHint(geo);
  if (hint) return hint;
  return '—';
}

export function formatOperator(geo: GeoInfo): string {
  const org = geo.asnOrg?.trim();
  const asn = geo.asn;
  if (org && asn) return `${org} (AS${asn})`;
  if (org) return org;
  if (asn) return `AS${asn}`;
  return '—';
}

export function formatGeoLabel(geo: GeoInfo): string {
  const parts = [
    geo.countryName || geo.countryCode,
    formatCityRegion(geo) !== '—' ? formatCityRegion(geo) : '',
    formatOperator(geo) !== '—' ? formatOperator(geo) : '',
  ].filter(Boolean);
  return parts.join(' · ') || '—';
}

export function formatGeoShort(geo: GeoInfo): string {
  const cityReg = formatCityRegion(geo);
  const op = geo.asn ? `AS${geo.asn}` : '';
  if (cityReg !== '—' && op) return `${cityReg} · ${op}`;
  if (cityReg !== '—') return cityReg;
  if (geo.countryName || geo.countryCode) {
    const cc = geo.countryCode ? ` (${geo.countryCode})` : '';
    return `${geo.countryName || geo.countryCode}${cc}`;
  }
  return '—';
}
