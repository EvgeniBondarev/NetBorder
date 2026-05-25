export type BorderClass = 'domestic' | 'foreign';

export interface ForeignDomainEntry {
  host: string;
  bytes: number;
  ts: number;
  countryCode?: string;
  countryName?: string;
  region?: string;
  city?: string;
}

export interface CountryTrafficEntry {
  countryCode: string;
  countryName: string;
  bytes: number;
}

import type { TrafficByKind } from './traffic-types';
import { emptyTrafficByKind } from './traffic-types';

export interface DailyStats {
  date: string;
  internalBytes: number;
  externalBytes: number;
  internalByKind: TrafficByKind;
  externalByKind: TrafficByKind;
  foreignDomains: ForeignDomainEntry[];
  /** Внешний трафик по странам назначения (без домашней) */
  externalByCountry: CountryTrafficEntry[];
}

export interface Settings {
  dailyLimitMB: number;
  ignoredHosts: string[];
  showBanner: boolean;
  /** ISO-код домашней страны (внутренний трафик) */
  homeCountryCode: string;
}

export interface GeoCacheEntry {
  cc: string;
  exp: number;
  cn?: string;
  rg?: string;
  ct?: string;
  asn?: number;
  asnOrg?: string;
}

export type GeoCache = Record<string, GeoCacheEntry>;

export interface HistoryDay {
  date: string;
  internalBytes: number;
  externalBytes: number;
}

export interface TabBorderState {
  isForeign: boolean;
  host: string;
  sessionExternalBytes: number;
  /** Байт/с по сессии вкладки (скользящее окно ~4 с) */
  sessionSpeedBps?: number;
  dailyExternalBytes: number;
  dailyLimitMB?: number;
  limitPercent?: number;
  countryCode?: string;
  countryName?: string;
  region?: string;
  city?: string;
}

export type MessageType =
  | { type: 'BORDER_STATE'; payload: TabBorderState }
  | { type: 'IGNORE_HOST'; host: string }
  | { type: 'GET_STATS' }
  | { type: 'STATS'; payload: { stats: DailyStats; settings: Settings } }
  | { type: 'PAGE_NAVIGATED'; host: string; url?: string }
  | { type: 'GET_HOST_IP_INFO'; host?: string }
  | { type: 'HOST_IP_INFO'; host: string; rows: import('./ip-details').IpDetailRow[] };

export const DEFAULT_SETTINGS: Settings = {
  dailyLimitMB: 15 * 1024,
  ignoredHosts: [],
  showBanner: true,
  homeCountryCode: 'RU',
};

export function mbToGB(mb: number): number {
  return mb / 1024;
}

export function gbToMB(gb: number): number {
  return gb * 1024;
}

export function formatGBFromMB(mb: number, digits = 2): string {
  return mbToGB(mb).toFixed(digits);
}

export const DEFAULT_STATS = (): DailyStats => ({
  date: todayLocal(),
  internalBytes: 0,
  externalBytes: 0,
  internalByKind: emptyTrafficByKind(),
  externalByKind: emptyTrafficByKind(),
  foreignDomains: [],
  externalByCountry: [],
});

/** Миграция старых записей без разбивки по типам */
export function normalizeStats(stats: DailyStats): DailyStats {
  return {
    ...stats,
    internalByKind: stats.internalByKind ?? emptyTrafficByKind(),
    externalByKind: stats.externalByKind ?? emptyTrafficByKind(),
    externalByCountry: stats.externalByCountry ?? [],
  };
}

export function todayLocal(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function bytesToMB(bytes: number): number {
  return bytes / (1024 * 1024);
}

export function formatMB(bytes: number, digits = 2): string {
  return bytesToMB(bytes).toFixed(digits);
}
