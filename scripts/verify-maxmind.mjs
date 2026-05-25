/**
 * Проверка MaxMind API и локальной базы GeoLite2.
 * npm run verify-geo
 */
import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { getMaxMindCreds } from './load-env.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const geoDir = join(__dirname, '../public/geo');

const { accountId, licenseKey } = getMaxMindCreds();
console.log('=== MaxMind credentials ===');
console.log('Account ID:', accountId || '(not set)');
console.log('License Key:', licenseKey ? `${licenseKey.slice(0, 6)}…${licenseKey.slice(-4)}` : '(not set)');

if (!accountId || !licenseKey) {
  console.error('Создайте .env из .env.example');
  process.exit(1);
}

const auth = Buffer.from(`${accountId}:${licenseKey}`).toString('base64');
const testUrl =
  'https://download.maxmind.com/geoip/databases/GeoLite2-Country-CSV/download?suffix=zip';

console.log('\n=== API check (HEAD) ===');
const head = await fetch(testUrl, { method: 'HEAD', headers: { Authorization: `Basic ${auth}` } });
console.log('Status:', head.status, head.status === 200 ? 'OK — ключ активен' : 'FAILED');
if (!head.ok) {
  console.error(await fetch(testUrl, { headers: { Authorization: `Basic ${auth}` } }).then((r) => r.text()));
  process.exit(1);
}

function ipToNum(ip) {
  const p = ip.split('.').map(Number);
  return ((p[0] << 24) >>> 0) + ((p[1] << 16) >>> 0) + ((p[2] << 8) >>> 0) + (p[3] >>> 0);
}

function lookupIp(ranges, ip) {
  const n = ipToNum(ip);
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = ranges[mid];
    const start = r.s ?? r.start;
    const end = r.e ?? r.end;
    if (n < start) hi = mid - 1;
    else if (n > end) lo = mid + 1;
    else return r;
  }
  return null;
}

const ipGeoPath = join(geoDir, 'ip-geo.json');
const countriesPath = join(geoDir, 'countries.json');

let ranges = [];
let mode = 'none';
if (existsSync(ipGeoPath)) {
  ranges = JSON.parse(readFileSync(ipGeoPath, 'utf8'));
  mode = 'ip-geo (City)';
} else if (existsSync(countriesPath)) {
  ranges = JSON.parse(readFileSync(countriesPath, 'utf8'));
  mode = 'countries (Country only)';
}

console.log('\n=== Local database ===');
console.log('Mode:', mode);
console.log('Ranges:', ranges.length);

const samples = [
  { host: 'google.com', ip: '142.250.185.78' },
  { host: 'yandex.ru', ip: '77.88.55.88' },
  { host: 'github.com', ip: '140.82.121.4' },
  { host: 'amazon.de', ip: '3.120.0.1' },
];

console.log('\n=== Sample lookups ===');
console.log('Host'.padEnd(16), 'IP'.padEnd(18), 'Country', 'Region', 'City');
console.log('-'.repeat(70));

for (const { host, ip } of samples) {
  const r = lookupIp(ranges, ip);
  if (!r) {
    console.log(host.padEnd(16), ip.padEnd(18), '—', '—', '—');
    continue;
  }
  const cc = r.cc ?? r.country;
  console.log(
    host.padEnd(16),
    ip.padEnd(18),
    `${cc} (${r.cn || cc})`.padEnd(20),
    (r.rg || '—').slice(0, 18),
    (r.ct || '—').slice(0, 16)
  );
}

console.log('\nГотово. Запустите npm run build для упаковки в расширение.');
