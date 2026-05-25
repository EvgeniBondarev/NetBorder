import { normalizeHomeCountryCode, tldsForHomeCountry } from './home-country';
import type { BorderClass } from './types';

const MULTI_PART_TLDS = new Set(['co.uk', 'com.au', 'org.uk']);

export function extractHostname(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function getTld(hostname: string): string {
  const parts = hostname.split('.');
  if (parts.length < 2) return hostname;

  const lastTwo = `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
  if (MULTI_PART_TLDS.has(lastTwo) && parts.length >= 3) {
    return parts[parts.length - 1];
  }
  return parts[parts.length - 1];
}

export function classifyByTld(hostname: string, homeCountryCode = 'RU'): BorderClass {
  const tlds = tldsForHomeCountry(normalizeHomeCountryCode(homeCountryCode));
  const tld = getTld(hostname);
  if (tlds.has(tld)) return 'domestic';
  const punyTld = tryPunycodeTld(tld);
  if (punyTld && tlds.has(punyTld)) return 'domestic';
  return 'foreign';
}

function tryPunycodeTld(tld: string): string | null {
  if (!tld.startsWith('xn--')) return null;
  return tld;
}

export function isDomesticTld(hostname: string, homeCountryCode = 'RU'): boolean {
  return classifyByTld(hostname, homeCountryCode) === 'domestic';
}
