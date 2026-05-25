/**
 * Builds compact geo DB for the extension:
 * - ip-geo.json — country + region + city
 * - ip-asn.json — ASN + оператор
 * - countries.json — country-only fallback
 * - country-labels.json — ISO → name
 */
import { readFileSync, writeFileSync, readdirSync, rmSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const geoDir = join(__dirname, '../public/geo');
const outIpGeo = join(geoDir, 'ip-geo.json');
const outIpAsn = join(geoDir, 'ip-asn.json');
const outCountries = join(geoDir, 'countries.json');
const outLabels = join(geoDir, 'country-labels.json');

function ipToNum(parts) {
  return (
    ((parts[0] << 24) >>> 0) +
    ((parts[1] << 16) >>> 0) +
    ((parts[2] << 8) >>> 0) +
    (parts[3] >>> 0)
  );
}

function cidrToRange(network) {
  const [ip, prefixStr] = network.split('/');
  const prefix = parseInt(prefixStr, 10);
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => Number.isNaN(n))) return null;
  const start = ipToNum(p);
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  const end = (start | ~mask) >>> 0;
  return { start, end };
}

function findCsv(folderHint, namePart) {
  const files = readdirSync(geoDir, { recursive: true }).map(String);
  return files.find(
    (f) => f.includes(folderHint) && f.includes(namePart) && f.endsWith('.csv')
  );
}

function parseCsvLine(line) {
  const result = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (ch === ',' && !inQuotes) {
      result.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  result.push(cur);
  return result;
}

function loadLocations(csvPath, withRegion = false) {
  const lines = readFileSync(join(geoDir, csvPath), 'utf8').split('\n');
  const header = lines[0].split(',').map((h) => h.replace(/"/g, ''));
  const idIdx = header.indexOf('geoname_id');
  const ccIdx = header.indexOf('country_iso_code');
  const cnIdx = header.indexOf('country_name');
  const regIdx = header.indexOf('subdivision_1_name');
  const cityIdx = header.indexOf('city_name');

  const map = new Map();
  const labels = {};

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const cols = parseCsvLine(line);
    const id = cols[idIdx];
    const cc = cols[ccIdx];
    if (!id || !cc) continue;
    map.set(id, {
      cc,
      country: cols[cnIdx] || cc,
      region: withRegion ? cols[regIdx] || '' : '',
      city: withRegion ? cols[cityIdx] || '' : '',
    });
    labels[cc] = cols[cnIdx] || cc;
  }
  return { map, labels };
}

function buildFromBlocks(blocksPath, locMap, withCity) {
  const lines = readFileSync(join(geoDir, blocksPath), 'utf8').split('\n');
  const header = lines[0].split(',').map((h) => h.replace(/"/g, ''));
  const netIdx = header.indexOf('network');
  const gidIdx = header.indexOf('geoname_id');

  const ranges = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const cols = parseCsvLine(line);
    const network = cols[netIdx];
    const gid = cols[gidIdx];
    const loc = locMap.get(gid);
    if (!network || !loc) continue;
    const range = cidrToRange(network);
    if (!range) continue;
    const entry = {
      s: range.start,
      e: range.end,
      cc: loc.cc,
      cn: loc.country,
      rg: loc.region,
    };
    if (withCity && loc.city) entry.ct = loc.city;
    ranges.push(entry);
  }
  return ranges;
}

function mergeRanges(ranges) {
  ranges.sort((a, b) => a.s - b.s);
  const merged = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    const same =
      last &&
      last.cc === r.cc &&
      last.rg === r.rg &&
      (last.ct || '') === (r.ct || '') &&
      r.s <= last.e + 1;
    if (same) {
      last.e = Math.max(last.e, r.e);
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

function buildAsnRanges(blocksPath) {
  const lines = readFileSync(join(geoDir, blocksPath), 'utf8').split('\n');
  const header = lines[0].split(',').map((h) => h.replace(/"/g, ''));
  const netIdx = header.indexOf('network');
  const asnIdx = header.indexOf('autonomous_system_number');
  const orgIdx = header.indexOf('autonomous_system_organization');

  const ranges = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const cols = parseCsvLine(line);
    const network = cols[netIdx];
    const asnRaw = cols[asnIdx];
    const org = cols[orgIdx] || '';
    const asn = parseInt(asnRaw, 10);
    if (!network || !Number.isFinite(asn)) continue;
    const range = cidrToRange(network);
    if (!range) continue;
    ranges.push({ s: range.start, e: range.end, asn, org });
  }
  return mergeAsnRanges(ranges);
}

function outFileSize(path) {
  return (readFileSync(path).length / 1024 / 1024).toFixed(1);
}

function mergeAsnRanges(ranges) {
  ranges.sort((a, b) => a.s - b.s);
  const merged = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    const same = last && last.asn === r.asn && last.org === r.org && r.s <= last.e + 1;
    if (same) last.e = Math.max(last.e, r.e);
    else merged.push({ ...r });
  }
  return merged;
}

function buildAsnJson() {
  const asnBlocks = findCsv('GeoLite2-ASN', 'Blocks-IPv4');
  if (!asnBlocks) {
    console.warn('GeoLite2-ASN CSV not found — skip ip-asn.json (run download-geo)');
    return;
  }
  console.log('Building ip-asn.json...');
  const ranges = buildAsnRanges(asnBlocks);
  writeFileSync(outIpAsn, JSON.stringify(ranges));
  const mb = (readFileSync(outIpAsn).length / 1024 / 1024).toFixed(1);
  console.log(`ip-asn.json: ${ranges.length} ranges, ${mb} MB`);
}

const cityBlocks = findCsv('GeoLite2-City', 'Blocks-IPv4');
const cityLocs = findCsv('GeoLite2-City', 'Locations-en');
const countryBlocks = findCsv('GeoLite2-Country', 'Blocks-IPv4');
const countryLocs = findCsv('GeoLite2-Country', 'Locations-en');

if (cityBlocks && cityLocs) {
  console.log('Building ip-geo.json (country + region + city)...');
  const { map, labels } = loadLocations(cityLocs, true);
  const ranges = mergeRanges(buildFromBlocks(cityBlocks, map, true));
  writeFileSync(outIpGeo, JSON.stringify(ranges));
  writeFileSync(outLabels, JSON.stringify(labels));
  const mb = outFileSize(outIpGeo);
  console.log(`ip-geo.json: ${ranges.length} ranges, ${mb} MB`);
  if (parseFloat(mb) > 45 && countryBlocks && countryLocs) {
    console.warn('Warning: City DB too large — using GeoLite2-Country only (~22 MB)...');
    buildCountryOnly(countryBlocks, countryLocs);
  }
  buildAsnJson();
  cleanupRawCsv();
  process.exit(0);
}

if (countryBlocks && countryLocs) {
  buildCountryOnly(countryBlocks, countryLocs);
  buildAsnJson();
  cleanupRawCsv();
  process.exit(0);
}

console.warn('No GeoLite2 CSV. Run: npm run download-geo');
process.exit(0);

function cleanupRawCsv() {
  for (const name of readdirSync(geoDir)) {
    if (name.startsWith('GeoLite2-') && !name.endsWith('.json')) {
      const p = join(geoDir, name);
      if (existsSync(p)) {
        rmSync(p, { recursive: true, force: true });
        console.log('Removed raw CSV:', name);
      }
    }
  }
}

function buildCountryOnly(blocksPath, locsPath) {
  console.log('Building ip-geo.json from GeoLite2-Country...');
  const { map, labels } = loadLocations(locsPath, false);
  const ranges = mergeRanges(buildFromBlocks(blocksPath, map, false));
  writeFileSync(outIpGeo, JSON.stringify(ranges));
  writeFileSync(outLabels, JSON.stringify(labels));
  const mb = (readFileSync(outIpGeo).length / 1024 / 1024).toFixed(1);
  console.log(`ip-geo.json: ${ranges.length} ranges, ${mb} MB`);
}
