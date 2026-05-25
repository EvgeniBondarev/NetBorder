/**
 * Downloads GeoLite2-Country.mmdb (requires free MaxMind account).
 *
 * Set env vars:
 *   MAXMIND_ACCOUNT_ID
 *   MAXMIND_LICENSE_KEY
 *
 * Usage: npm run download-geo
 */
import { mkdirSync, createWriteStream, unlinkSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { pipeline } from 'stream/promises';
import { execSync } from 'child_process';
import { getMaxMindCreds } from './load-env.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(__dirname, '../public/geo');
const { accountId, licenseKey } = getMaxMindCreds();

if (!accountId || !licenseKey) {
  console.warn(
    'Skip: создайте .env из .env.example с MAXMIND_ACCOUNT_ID и MAXMIND_LICENSE_KEY.\n' +
      'Extension works with TLD-only detection without the database.'
  );
  process.exit(0);
}

mkdirSync(outDir, { recursive: true });
const auth = Buffer.from(`${accountId}:${licenseKey}`).toString('base64');

const DATABASES = [
  { name: 'GeoLite2-Country-CSV', file: 'GeoLite2-Country.zip' },
  { name: 'GeoLite2-City-CSV', file: 'GeoLite2-City.zip' },
  { name: 'GeoLite2-ASN-CSV', file: 'GeoLite2-ASN.zip' },
];

for (const db of DATABASES) {
  const url = `https://download.maxmind.com/geoip/databases/${db.name}/download?suffix=zip`;
  console.log(`Downloading ${db.name}...`);
  const res = await fetch(url, { headers: { Authorization: `Basic ${auth}` } });
  if (!res.ok) {
    console.error(`${db.name} failed:`, res.status, await res.text());
    process.exit(1);
  }
  const tmp = join(outDir, db.file);
  await pipeline(res.body, createWriteStream(tmp));
  execSync(`unzip -o "${tmp}" -d "${outDir}"`, { stdio: 'inherit' });
  try {
    unlinkSync(tmp);
  } catch {
    /* ignore */
  }
  console.log(`OK: ${db.name}`);
}

console.log('GeoLite2 CSV extracted to public/geo/');
console.log('Run: npm run build-geo');
