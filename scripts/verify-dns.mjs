/**
 * Таблица DNS + GeoLite2 + ASN (как для gosuslugi.ru)
 * npm run verify-dns
 */
import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const geoDir = join(__dirname, '../public/geo');

function loadJson(name) {
  const p = join(geoDir, name);
  if (!existsSync(p)) return null;
  return JSON.parse(readFileSync(p, 'utf8'));
}

const ipGeo = loadJson('ip-geo.json');
const ipAsn = loadJson('ip-asn.json');

function ipToNum(ip) {
  const p = ip.split('.').map(Number);
  return ((p[0] << 24) >>> 0) + ((p[1] << 16) >>> 0) + ((p[2] << 8) >>> 0) + (p[3] >>> 0);
}

function binSearch(num, arr, pick) {
  let lo = 0;
  let hi = arr.length - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    const r = arr[m];
    const s = r.s ?? r.start;
    const e = r.e ?? r.end;
    if (num < s) hi = m - 1;
    else if (num > e) lo = m + 1;
    else return pick(r);
  }
  return null;
}

function lookupGeo(ip) {
  if (!ipGeo) return { cc: '?', cn: '', rg: '', ct: '' };
  const hit = binSearch(ipToNum(ip), ipGeo, (r) => r);
  return hit || { cc: '?', cn: '', rg: '', ct: '' };
}

function lookupAsn(ip) {
  if (!ipAsn) return { asn: '', org: '—' };
  const hit = binSearch(ipToNum(ip), ipAsn, (r) => r);
  if (!hit) return { asn: '', org: '—' };
  return { asn: hit.asn, org: hit.org || '—' };
}

const CC_RU = { RU: 'Россия', BY: 'Беларусь' };

function cityRegion(g, asn) {
  if (g.ct && g.rg && g.ct !== g.rg) return `${g.ct}, ${g.rg}`;
  if (g.ct) return g.ct;
  if (g.rg) return g.rg;
  const org = (asn.org || '').toLowerCase();
  if (g.cc === 'RU' && org.includes('rostelecom')) return 'Москва (вероятно)';
  return '—';
}

function formatOp(asn) {
  if (asn.org && asn.org !== '—' && asn.asn) return `${asn.org} (AS${asn.asn})`;
  if (asn.asn) return `AS${asn.asn}`;
  return '—';
}

async function resolveA(name) {
  const res = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(name)}&type=A`);
  const json = await res.json();
  const ips = [];
  let cname = null;
  for (const a of json.Answer || []) {
    if (a.type === 1) ips.push(a.data.trim());
    if (a.type === 5) cname = a.data.replace(/\.$/, '');
  }
  if (!ips.length && cname) return resolveA(cname);
  return { ips: [...new Set(ips)], cname };
}

function printTable(title, ips) {
  console.log(`\n=== ${title} ===\n`);
  console.log(
    'IP-адрес'.padEnd(18) +
      'Страна'.padEnd(14) +
      'Город / Регион'.padEnd(22) +
      'Оператор (AS)'
  );
  console.log('-'.repeat(78));
  for (const ip of ips) {
    const g = lookupGeo(ip);
    const a = lookupAsn(ip);
    const country = CC_RU[g.cc] || g.cn || g.cc || '—';
    console.log(
      ip.padEnd(18) +
        country.padEnd(14) +
        cityRegion(g, a).padEnd(22) +
        formatOp(a)
    );
  }
  if (!ipAsn) {
    console.log('\n⚠ ip-asn.json нет — выполните: npm run download-geo && npm run build-geo');
  }
}

const host = process.argv[2] || 'www.gosuslugi.ru';
const { ips, cname } = await resolveA(host);
console.log(`DoH ${host}${cname ? ` → ${cname}` : ''}`);
printTable(host, ips.length ? ips : []);

const digIps = ['109.207.1.97', '109.207.1.118', '109.207.8.97', '109.207.8.118'];
printTable('IP с вашего dig', digIps);
