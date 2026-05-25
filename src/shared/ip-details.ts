import type { GeoInfo } from './geo-info';
import { formatCityRegion, formatOperator } from './geo-info';

export interface IpDetailRow extends GeoInfo {
  ip: string;
}

export function formatIpDetailsTable(rows: IpDetailRow[]): string {
  if (!rows.length) return 'Нет данных DNS';
  const lines = rows.map((r) => {
    const city = formatCityRegion(r);
    const op = formatOperator(r);
    const country = r.countryName || r.countryCode || '—';
    return `${r.ip}  ${country}  ${city}  ${op}`;
  });
  return lines.join('\n');
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
