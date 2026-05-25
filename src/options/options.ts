import '../styles/theme.css';
import { Chart, type ChartConfiguration } from 'chart.js/auto';
import { COLORS, STATS_POLL_MS, STORAGE_KEYS } from '../shared/constants';
import {
  formatBytesHuman,
  formatLimitLine,
  formatUpdatedAgo,
  limitPercent,
} from '../shared/format';
import { HOME_COUNTRY_OPTIONS, homeCountryName } from '../shared/home-country';
import { gbToMB, mbToGB, type DailyStats, type HistoryDay, type Settings } from '../shared/types';
import { isStatsMessage } from '../shared/messaging';

const showBannerEl = document.getElementById('show-banner') as HTMLInputElement;
const homeCountryEl = document.getElementById('home-country') as HTMLSelectElement;
const limitInput = document.getElementById('limit-input') as HTMLInputElement;
const limitGbLabel = document.getElementById('limit-gb-label')!;
const refreshBtn = document.getElementById('refresh-btn')!;
const updatedAt = document.getElementById('updated-at')!;
const autosaveHint = document.getElementById('autosave-hint')!;
const saveStatus = document.getElementById('save-status')!;
const historyBody = document.getElementById('history-body')!;
const historyCanvas = document.getElementById('history-chart') as HTMLCanvasElement;
const ignoredList = document.getElementById('ignored-list')!;
const ignoredEmpty = document.getElementById('ignored-empty')!;
const todayInternal = document.getElementById('today-internal')!;
const todayInternalLabel = document.getElementById('today-internal-label')!;
const todayExternal = document.getElementById('today-external')!;
const todayLimitPct = document.getElementById('today-limit-pct')!;
const todayLimitBar = document.getElementById('today-limit-bar')!;
const countryBody = document.getElementById('country-body')!;
const countryEmpty = document.getElementById('country-empty')!;

let settings: Settings | null = null;
let historyChart: Chart | null = null;
let lastLoadTs = 0;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let statusTimer: ReturnType<typeof setTimeout> | null = null;
let applyingUi = false;
let skipSettingsSyncReload = false;
let homeCountryInit = false;

function initHomeCountrySelect(selected: string): void {
  if (!homeCountryInit) {
    homeCountryEl.innerHTML = HOME_COUNTRY_OPTIONS.map(
      (o) => `<option value="${o.code}">${o.name}</option>`
    ).join('');
    homeCountryInit = true;
  }
  homeCountryEl.value = selected;
}

function collectSettingsFromForm(): Settings | null {
  if (!settings) return null;
  const gb = parseInt(limitInput.value, 10);
  return {
    ...settings,
    showBanner: showBannerEl.checked,
    homeCountryCode: homeCountryEl.value,
    dailyLimitMB: Number.isFinite(gb) && gb > 0 ? gbToMB(gb) : settings.dailyLimitMB,
  };
}

function flashSaved(): void {
  saveStatus.classList.remove('opacity-0');
  if (statusTimer) clearTimeout(statusTimer);
  statusTimer = setTimeout(() => saveStatus.classList.add('opacity-0'), 1600);
}

function pushSettings(next: Settings, debounceMs: number): void {
  settings = next;
  skipSettingsSyncReload = true;
  setTimeout(() => {
    skipSettingsSyncReload = false;
  }, 600);

  if (saveTimer) clearTimeout(saveTimer);
  const run = () => {
    void chrome.runtime.sendMessage({ type: 'UPDATE_SETTINGS', settings: next }, () => {
      flashSaved();
    });
  };
  if (debounceMs <= 0) run();
  else saveTimer = setTimeout(run, debounceMs);
}

function persistSettings(debounceMs = 280): void {
  if (applyingUi) return;
  const next = collectSettingsFromForm();
  if (!next) return;
  pushSettings(next, debounceMs);
}

function onHomeCountryChange(): void {
  if (!settings || applyingUi) return;
  const code = homeCountryEl.value;
  const next = { ...settings, homeCountryCode: code };
  todayInternalLabel.textContent = `Сегодня · ${homeCountryName(code)}`;
  pushSettings(next, 0);
}

function bindAutosave(): void {
  showBannerEl.addEventListener('change', () => persistSettings(200));
  homeCountryEl.addEventListener('change', () => onHomeCountryChange());
  limitInput.addEventListener('input', () => {
    const gb = parseInt(limitInput.value, 10);
    limitGbLabel.textContent = `${gb} ГБ`;
  });
  limitInput.addEventListener('change', () => persistSettings(200));
}

refreshBtn.addEventListener('click', () => void load(true));

function renderIgnoredList(hosts: string[]): void {
  if (hosts.length === 0) {
    ignoredList.innerHTML = '';
    ignoredEmpty.classList.remove('hidden');
    return;
  }
  ignoredEmpty.classList.add('hidden');
  ignoredList.innerHTML = hosts
    .map(
      (host) => `<li class="flex items-center justify-between gap-3 rounded-xl bg-[#1A1A1B] px-3 py-2.5">
        <span class="truncate text-sm text-[#e8e8e8]">${host}</span>
        <button
          type="button"
          data-host="${host}"
          class="shrink-0 text-xs px-2 py-1 rounded-lg border border-[#3d3d40] text-[#9a9a9a] hover:border-[#FF4E00] hover:text-[#FF4E00] transition"
        >Убрать</button>
      </li>`
    )
    .join('');

  ignoredList.querySelectorAll('button[data-host]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const host = btn.getAttribute('data-host');
      if (!host || !settings) return;
      void chrome.runtime.sendMessage({ type: 'REMOVE_IGNORED_HOST', host }, () => {
        settings!.ignoredHosts = settings!.ignoredHosts.filter((h) => h !== host);
        renderIgnoredList(settings!.ignoredHosts);
        flashSaved();
      });
    });
  });
}

function renderCountryStats(stats: DailyStats, homeCode: string): void {
  const rows = (stats.externalByCountry ?? []).filter(
    (c) => c.countryCode && c.countryCode !== homeCode
  );
  if (rows.length === 0) {
    countryBody.innerHTML = '';
    countryEmpty.classList.remove('hidden');
    return;
  }
  countryEmpty.classList.add('hidden');
  const total = rows.reduce((s, r) => s + r.bytes, 0) || 1;
  countryBody.innerHTML = rows
    .map((c) => {
      const pct = Math.round((c.bytes / total) * 100);
      return `<tr class="border-b border-[#3d3d40]/30 last:border-0">
        <td class="py-2.5 pr-4 text-[#e8e8e8]">${c.countryName || c.countryCode}</td>
        <td class="py-2.5 pr-4 text-[#9a9a9a] font-mono text-xs">${c.countryCode}</td>
        <td class="py-2.5 text-right tabular-nums">
          <span class="text-[#FF4E00]">${formatBytesHuman(c.bytes)}</span>
          <span class="text-[10px] text-[#6a6a6a] ml-1">${pct}%</span>
        </td>
      </tr>`;
    })
    .join('');
}

function renderTodaySummary(stats: DailyStats, s: Settings): void {
  const homeName = homeCountryName(s.homeCountryCode);
  todayInternalLabel.textContent = `Сегодня · ${homeName}`;
  todayInternal.textContent = formatBytesHuman(stats.internalBytes);
  todayExternal.textContent = formatBytesHuman(stats.externalBytes);
  const pct = limitPercent(stats.externalBytes, s.dailyLimitMB);
  todayLimitPct.textContent = `${Math.round(pct)}%`;
  todayLimitPct.className = `text-xl font-semibold tabular-nums ${
    pct >= 80 ? 'text-[#FF4E00]' : 'text-[#e8e8e8]'
  }`;
  todayLimitBar.style.width = `${pct}%`;
  todayLimitBar.title = formatLimitLine(stats.externalBytes, s.dailyLimitMB);
  renderCountryStats(stats, s.homeCountryCode);
}

function applySettingsToForm(s: Settings): void {
  applyingUi = true;
  showBannerEl.checked = s.showBanner;
  initHomeCountrySelect(s.homeCountryCode);
  const gb = Math.round(mbToGB(s.dailyLimitMB));
  limitInput.value = String(Math.min(100, Math.max(1, gb)));
  limitGbLabel.textContent = `${gb} ГБ`;
  renderIgnoredList(s.ignoredHosts);
  applyingUi = false;
}

function renderHistoryTable(days: HistoryDay[]): void {
  if (days.length === 0) {
    historyBody.innerHTML = `<tr><td colspan="3" class="py-8 text-center text-[#6a6a6a]">История появится после первого полного дня использования</td></tr>`;
    return;
  }
  historyBody.innerHTML = days
    .map(
      (d, i) => `<tr class="${i === 0 ? 'bg-[#FF4E00]/5' : ''} border-b border-[#3d3d40]/30 last:border-0">
        <td class="py-3 pr-4 text-[#e8e8e8]">${d.date}${i === 0 ? ' <span class="text-[10px] text-[#FF4E00]">сегодня</span>' : ''}</td>
        <td class="py-3 text-[#00CC66] tabular-nums">${formatBytesHuman(d.internalBytes)}</td>
        <td class="py-3 text-[#FF4E00] tabular-nums">${formatBytesHuman(d.externalBytes)}</td>
      </tr>`
    )
    .join('');
}

function renderHistoryChart(days: HistoryDay[]): void {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  const labels = sorted.map((d) => d.date.slice(5));
  const external = sorted.map((d) => d.externalBytes / (1024 * 1024));

  const config: ChartConfiguration<'line'> = {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Внешний (МБ)',
          data: external,
          borderColor: COLORS.danger,
          backgroundColor: 'rgba(255, 78, 0, 0.12)',
          fill: true,
          tension: 0.35,
          pointRadius: 3,
          pointHoverRadius: 5,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 500, easing: 'easeOutQuart' },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#2a2a2c',
          titleColor: '#e8e8e8',
          bodyColor: '#9a9a9a',
        },
      },
      scales: {
        x: {
          ticks: { color: '#9a9a9a', maxRotation: 0 },
          grid: { color: 'rgba(61,61,64,0.4)' },
        },
        y: {
          ticks: { color: '#9a9a9a' },
          grid: { color: 'rgba(61,61,64,0.4)' },
        },
      },
    },
  };

  if (historyChart) {
    historyChart.data.labels = labels;
    historyChart.data.datasets[0].data = external;
    historyChart.update('active');
    return;
  }
  historyChart = new Chart(historyCanvas, config);
}

async function load(manual = false): Promise<void> {
  if (manual) refreshBtn.classList.add('opacity-50');

  const [statsRes, historyRes] = await Promise.all([
    chrome.runtime.sendMessage({ type: 'GET_STATS' }),
    chrome.storage.local.get(STORAGE_KEYS.history),
  ]);

  if (manual) refreshBtn.classList.remove('opacity-50');
  lastLoadTs = Date.now();
  updatedAt.textContent = `Обновлено: ${formatUpdatedAgo(lastLoadTs)}`;

  if (isStatsMessage(statsRes)) {
    settings = statsRes.payload.settings;
    applySettingsToForm(settings);
    renderTodaySummary(statsRes.payload.stats, settings);
  }

  const history = (historyRes[STORAGE_KEYS.history] as HistoryDay[] | undefined) ?? [];
  const today = statsRes && isStatsMessage(statsRes) ? statsRes.payload.stats : null;
  const allDays = [...history];
  if (today) {
    const idx = allDays.findIndex((d) => d.date === today.date);
    const entry = {
      date: today.date,
      internalBytes: today.internalBytes,
      externalBytes: today.externalBytes,
    };
    if (idx >= 0) allDays[idx] = entry;
    else allDays.unshift(entry);
  }
  allDays.sort((a, b) => b.date.localeCompare(a.date));

  renderHistoryTable(allDays);
  renderHistoryChart([...allDays].sort((a, b) => a.date.localeCompare(b.date)));
}

async function refreshStatsLight(): Promise<void> {
  const statsRes = await chrome.runtime.sendMessage({ type: 'GET_STATS' });
  if (!isStatsMessage(statsRes)) return;
  settings = statsRes.payload.settings;
  renderTodaySummary(statsRes.payload.stats, settings);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[STORAGE_KEYS.dailyStats]) void refreshStatsLight();
  if (area === 'sync' && changes[STORAGE_KEYS.settings]) {
    if (skipSettingsSyncReload) return;
    void load(false);
  }
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'STATS_CHANGED') void load(false);
});

function startPolling(): void {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(() => {
    void load(false);
    if (lastLoadTs) {
      updatedAt.textContent = `Обновлено: ${formatUpdatedAgo(lastLoadTs)}`;
    }
  }, STATS_POLL_MS);
}

bindAutosave();
autosaveHint.classList.remove('hidden');
void load(true);
startPolling();
