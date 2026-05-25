import '../styles/theme.css';
import { SLOGAN, TOP_FOREIGN_DISPLAY, POPUP_POLL_MS, STORAGE_KEYS } from '../shared/constants';
import { formatCityRegion, formatGeoShort, formatOperator } from '../shared/geo-info';
import { escapeHtml, type IpDetailRow } from '../shared/ip-details';
import {
  animateNumber,
  formatBytesHuman,
  formatLimitLine,
  formatUpdatedAgo,
  limitPercent,
} from '../shared/format';
import {
  TRAFFIC_KIND_LABELS,
  type TrafficKind,
} from '../shared/traffic-types';
import { homeCountryName } from '../shared/home-country';
import { gbToMB, mbToGB, type DailyStats, type Settings } from '../shared/types';
import { isStatsMessage } from '../shared/messaging';
import { renderTrafficChart } from './chart';

document.getElementById('slogan')!.textContent = SLOGAN;

const internalLabel = document.getElementById('internal-label')!;
const internalEl = document.getElementById('internal-mb')!;
const externalEl = document.getElementById('external-mb')!;
const domainList = document.getElementById('domain-list')!;
const limitInput = document.getElementById('limit-input') as HTMLInputElement;
const limitGbLabel = document.getElementById('limit-gb-label')!;
const limitBar = document.getElementById('limit-bar')!;
const limitPct = document.getElementById('limit-pct')!;
const limitLine = document.getElementById('limit-line')!;
const exportBtn = document.getElementById('export-btn')!;
const optionsBtn = document.getElementById('options-btn')!;
const refreshBtn = document.getElementById('refresh-btn')!;
const updatedAt = document.getElementById('updated-at')!;
const chartCanvas = document.getElementById('traffic-chart') as HTMLCanvasElement;
const typeBreakdown = document.getElementById('type-breakdown')!;
const hostIpSection = document.getElementById('host-ip-section')!;
const hostIpName = document.getElementById('host-ip-name')!;
const hostIpBody = document.getElementById('host-ip-body')!;

let currentStats: DailyStats | null = null;
let currentSettings: Settings | null = null;
let lastRenderTs = 0;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let firstChart = true;
let limitSaveTimer: ReturnType<typeof setTimeout> | null = null;

optionsBtn.addEventListener('click', () => void chrome.runtime.openOptionsPage());
refreshBtn.addEventListener('click', () => void loadStats(true));

limitInput.addEventListener('input', () => {
  const gb = parseInt(limitInput.value, 10);
  limitGbLabel.textContent = String(gb);
});

function persistPopupSettings(): void {
  if (!currentSettings) return;
  const gb = parseInt(limitInput.value, 10);
  if (!Number.isFinite(gb) || gb < 1) return;
  const next = { ...currentSettings, dailyLimitMB: gbToMB(gb) };
  currentSettings = next;
  if (limitSaveTimer) clearTimeout(limitSaveTimer);
  limitSaveTimer = setTimeout(() => {
    void chrome.runtime.sendMessage({ type: 'UPDATE_SETTINGS', settings: next });
  }, 320);
}

limitInput.addEventListener('change', () => persistPopupSettings());

exportBtn.addEventListener('click', () => {
  if (!currentStats) return;
  void chrome.runtime.sendMessage({ type: 'GET_STATS' }, (response) => {
    if (!isStatsMessage(response)) return;
    const csv = buildCsv(response.payload.stats);
    downloadCsv(csv, `netborder-${response.payload.stats.date}.csv`);
    exportBtn.textContent = 'Готово ✓';
    setTimeout(() => {
      exportBtn.textContent = 'Скачать отчёт';
    }, 1500);
  });
});

function buildCsv(stats: DailyStats): string {
  const header = 'date,internal_mb,external_mb,domain,domain_mb';
  const rows = stats.foreignDomains.map((d) =>
    [
      stats.date,
      (stats.internalBytes / (1024 * 1024)).toFixed(2),
      (stats.externalBytes / (1024 * 1024)).toFixed(2),
      d.host,
      (d.bytes / (1024 * 1024)).toFixed(2),
    ].join(',')
  );
  if (rows.length === 0) {
    return `${header}\n${stats.date},0,0,,\n`;
  }
  return `${header}\n${rows.join('\n')}\n`;
}

function downloadCsv(content: string, filename: string): void {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const KIND_ICONS: Record<TrafficKind, string> = {
  media: '▶',
  fetch: '⇄',
  xhr: '⇄',
  script: '{ }',
  stylesheet: '◎',
  image: '▣',
  document: '◈',
  other: '·',
};

function renderTypeBreakdown(stats: DailyStats): void {
  const kinds = Object.keys(TRAFFIC_KIND_LABELS) as TrafficKind[];
  const items = kinds
    .map((k) => ({ k, bytes: stats.externalByKind[k] }))
    .filter((x) => x.bytes > 0)
    .sort((a, b) => b.bytes - a.bytes);

  if (items.length === 0) {
    typeBreakdown.innerHTML =
      '<li class="text-[#6a6a6a] py-2 text-center">Пока нет внешнего трафика</li>';
    return;
  }

  const total = stats.externalBytes || 1;
  typeBreakdown.innerHTML = items
    .map(({ k, bytes }) => {
      const pct = Math.round((bytes / total) * 100);
      return `<li>
        <div class="flex justify-between mb-1">
          <span class="text-[#9a9a9a]"><span class="inline-block w-4">${KIND_ICONS[k]}</span> ${TRAFFIC_KIND_LABELS[k]}</span>
          <span class="text-[#FF4E00] font-medium">${formatBytesHuman(bytes)}</span>
        </div>
        <div class="h-1 rounded-full bg-[#1A1A1B] overflow-hidden">
          <div class="h-full bg-[#FF4E00]/80 rounded-full transition-all duration-500" style="width:${pct}%"></div>
        </div>
      </li>`;
    })
    .join('');
}

function renderDomains(stats: DailyStats): void {
  const top = stats.foreignDomains.slice(0, TOP_FOREIGN_DISPLAY);
  if (top.length === 0) {
    domainList.innerHTML =
      '<li class="text-[#6a6a6a] py-2 text-center">Зарубежных сайтов пока нет</li>';
    return;
  }
  domainList.innerHTML = top
    .map((d) => {
      const geo = formatGeoShort({
        countryCode: d.countryCode || '',
        countryName: d.countryName || '',
        region: d.region || '',
        city: d.city || '',
      });
      const geoLine = geo !== '—' ? `<span class="text-[10px] text-[#6a6a6a]">${geo}</span>` : '';
      return `<li class="rounded-lg bg-[#1A1A1B]/60 px-2 py-1.5">
        <div class="flex justify-between gap-2 items-start">
          <div class="min-w-0">
            <div class="truncate font-medium text-[#e8e8e8]">${d.host}</div>
            ${geoLine}
          </div>
          <span class="text-[#FF4E00] shrink-0 font-medium">${formatBytesHuman(d.bytes)}</span>
        </div>
      </li>`;
    })
    .join('');
}

function renderLimitBar(stats: DailyStats, settings: Settings): void {
  const pct = limitPercent(stats.externalBytes, settings.dailyLimitMB);
  limitBar.style.width = `${pct}%`;
  limitBar.className = `h-full rounded-full transition-all duration-500 ease-out ${
    pct >= 100 ? 'bg-[#FF4E00]' : pct >= 80 ? 'bg-[#FF4E00]/90' : 'bg-gradient-to-r from-[#00CC66] to-[#FF4E00]'
  }`;
  limitPct.textContent = `${Math.round(pct)}%`;
  limitPct.className =
    pct >= 80 ? 'font-medium text-[#FF4E00]' : 'font-medium text-[#e8e8e8]';
  limitLine.textContent = formatLimitLine(stats.externalBytes, settings.dailyLimitMB);
}

function renderUI(stats: DailyStats, settings: Settings, animate = true): void {
  currentStats = stats;
  currentSettings = settings;
  lastRenderTs = Date.now();
  updatedAt.textContent = `Обновлено: ${formatUpdatedAgo(lastRenderTs)}`;

  const gb = Math.round(mbToGB(settings.dailyLimitMB));
  limitInput.value = String(Math.min(100, Math.max(1, gb)));
  limitGbLabel.textContent = String(gb);
  internalLabel.textContent = homeCountryName(settings.homeCountryCode);

  renderLimitBar(stats, settings);

  if (animate) {
    animateNumber(internalEl, stats.internalBytes, (n) => formatBytesHuman(n));
    animateNumber(externalEl, stats.externalBytes, (n) => formatBytesHuman(n));
  } else {
    internalEl.textContent = formatBytesHuman(stats.internalBytes);
    externalEl.textContent = formatBytesHuman(stats.externalBytes);
    internalEl.dataset.value = String(stats.internalBytes);
    externalEl.dataset.value = String(stats.externalBytes);
  }

  renderTrafficChart(chartCanvas, stats.internalBytes, stats.externalBytes, !firstChart);
  firstChart = false;
  renderTypeBreakdown(stats);
  renderDomains(stats);
}

function renderHostIpTable(host: string, rows: IpDetailRow[]): void {
  if (!rows.length) {
    hostIpSection.classList.add('hidden');
    return;
  }
  hostIpSection.classList.remove('hidden');
  hostIpName.textContent = host;
  hostIpBody.innerHTML = rows
    .map(
      (r) => `<tr class="border-b border-[#3d3d40]/30 last:border-0 text-[#e8e8e8]">
        <td class="py-1.5 pr-2 font-mono text-[#FF4E00]/90">${escapeHtml(r.ip)}</td>
        <td class="py-1.5 pr-2">${escapeHtml(r.countryName || r.countryCode || '—')}</td>
        <td class="py-1.5 pr-2 text-[#9a9a9a]">${escapeHtml(formatCityRegion(r))}</td>
        <td class="py-1.5 text-[#9a9a9a]">${escapeHtml(formatOperator(r))}</td>
      </tr>`
    )
    .join('');
}

function loadHostIpInfo(): void {
  void chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs[0];
    if (!tab?.url?.startsWith('http')) {
      hostIpSection.classList.add('hidden');
      return;
    }
    void chrome.runtime.sendMessage({ type: 'GET_HOST_IP_INFO' }, (res) => {
      if (res?.type === 'HOST_IP_INFO' && res.rows?.length) {
        renderHostIpTable(res.host, res.rows);
      } else {
        hostIpSection.classList.add('hidden');
      }
    });
  });
}

function loadStats(manual = false): void {
  refreshBtn.classList.add('opacity-50');
  void chrome.runtime.sendMessage({ type: 'GET_STATS' }, (response) => {
    refreshBtn.classList.remove('opacity-50');
    if (isStatsMessage(response)) {
      renderUI(response.payload.stats, response.payload.settings, !manual);
      lastRenderTs = Date.now();
      updatedAt.textContent = `Обновлено: ${formatUpdatedAgo(lastRenderTs)}`;
    }
  });
  loadHostIpInfo();
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[STORAGE_KEYS.dailyStats]) {
    loadStats(false);
  }
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'STATS_CHANGED') loadStats(false);
});

function startPolling(): void {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(() => {
    loadStats(false);
    if (lastRenderTs) {
      updatedAt.textContent = `Обновлено: ${formatUpdatedAgo(lastRenderTs)}`;
    }
  }, POPUP_POLL_MS);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    loadStats(false);
    loadHostIpInfo();
  }
});

loadStats(true);
startPolling();
