import bannerCss from './banner.css?inline';
import { BANNER_POLL_MS, BANNER_UPDATE_DEBOUNCE_MS } from '../shared/constants';
import {
  guardInterval,
  isExtensionAlive,
  onExtensionTeardown,
  safeSendMessage,
  teardownExtensionContext,
} from '../shared/extension-context';
import { formatBytesHuman, formatSpeedBps } from '../shared/format';
import { formatGeoShort } from '../shared/geo-info';
import { isBorderStateMessage } from '../shared/messaging';
import { formatMB, type TabBorderState } from '../shared/types';

const HOST_ID = 'netborder-root';
const SPACER_ID = 'netborder-spacer';
const BANNER_OFFSET_VAR = '--netborder-banner-offset';
const SHELL_HEIGHT = 44;
const NAV_WATCH_MS = 1500;

let shadowRoot: ShadowRoot | null = null;
let metaEl: HTMLElement | null = null;
let speedEl: HTMLElement | null = null;
let lastSpeedText = '';
let lastSpeedPaint = 0;
const SPEED_PAINT_MS = 1000;
let geoEl: HTMLElement | null = null;
let lastUpdate = 0;
let currentHost = '';
let lastState: TabBorderState | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let navTimer: ReturnType<typeof setInterval> | null = null;
let lastHref = location.href;
let domObserver: MutationObserver | null = null;

function setPageOffset(active: boolean): void {
  const html = document.documentElement;
  const body = document.body;
  if (!body) return;
  if (active) {
    html.style.setProperty(BANNER_OFFSET_VAR, `${SHELL_HEIGHT}px`);
    body.style.transition = 'padding-top 0.35s ease';
    body.style.paddingTop = `var(${BANNER_OFFSET_VAR})`;
    if (!document.getElementById(SPACER_ID)) {
      const spacer = document.createElement('div');
      spacer.id = SPACER_ID;
      spacer.setAttribute('aria-hidden', 'true');
      spacer.style.cssText = 'height:0;margin:0;padding:0;border:0;';
      body.prepend(spacer);
    }
  } else {
    html.style.removeProperty(BANNER_OFFSET_VAR);
    body.style.paddingTop = '';
    body.style.transition = '';
    document.getElementById(SPACER_ID)?.remove();
  }
}

function mountBanner(): void {
  if (document.getElementById(HOST_ID)) return;

  const root = document.createElement('div');
  root.id = HOST_ID;
  root.style.cssText =
    'position:fixed;top:0;left:0;right:0;z-index:2147483647;pointer-events:none;';
  shadowRoot = root.attachShadow({ mode: 'closed' });

  const style = document.createElement('style');
  style.textContent = bannerCss;
  shadowRoot.appendChild(style);

  const shell = document.createElement('div');
  shell.className = 'nb-shell';
  shell.innerHTML = `
    <div class="banner">
      <div class="banner-main">
        <span class="banner-dot"></span>
        <span class="banner-label">Внешний ресурс</span>
        <span class="banner-geo" data-role="geo"></span>
      </div>
      <span class="banner-meta" data-role="meta"></span><span class="banner-speed is-idle" data-role="speed"></span>
      <button class="banner-btn" data-role="ignore" type="button" title="Больше не показывать на этом сайте">Скрыть</button>
    </div>
    <div class="nb-edge" aria-hidden="true"></div>
  `;
  shadowRoot.appendChild(shell);

  metaEl = shell.querySelector('[data-role="meta"]');
  speedEl = shell.querySelector('[data-role="speed"]');
  geoEl = shell.querySelector('[data-role="geo"]');
  shell.querySelector('[data-role="ignore"]')?.addEventListener('click', () => {
    safeSendMessage({ type: 'IGNORE_HOST', host: currentHost });
    stopPoll();
    unmountBanner();
  });

  document.documentElement.prepend(root);
  setPageOffset(true);
}

function unmountBanner(): void {
  document.getElementById(HOST_ID)?.remove();
  shadowRoot = null;
  metaEl = null;
  speedEl = null;
  lastSpeedText = '';
  lastSpeedPaint = 0;
  geoEl = null;
  setPageOffset(false);
}

function smoothText(el: HTMLElement | null, text: string): void {
  if (!el || el.textContent === text) return;
  el.style.opacity = '0.55';
  el.textContent = text;
  requestAnimationFrame(() => {
    el.style.opacity = '1';
  });
}

function formatBannerMeta(state: TabBorderState): string {
  return `${formatMB(state.sessionExternalBytes)} МБ · день ${formatBytesHuman(state.dailyExternalBytes)}`;
}

function updateSpeed(state: TabBorderState): void {
  if (!speedEl) return;
  const now = Date.now();
  const bps = state.sessionSpeedBps ?? 0;

  if (bps <= 0) {
    if (lastSpeedText) {
      speedEl.textContent = '';
      speedEl.classList.add('is-idle');
      lastSpeedText = '';
    }
    return;
  }

  if (now - lastSpeedPaint < SPEED_PAINT_MS && lastSpeedText) return;

  const text = ` · ${formatSpeedBps(bps)}`;
  if (!text || text === lastSpeedText) return;

  lastSpeedPaint = now;
  lastSpeedText = text;
  speedEl.textContent = text;
  speedEl.classList.remove('is-idle');
}

function applyState(state: TabBorderState): void {
  currentHost = state.host;
  lastState = state;

  if (!state.isForeign) {
    unmountBanner();
    stopPoll();
    return;
  }

  mountBanner();

  smoothText(metaEl, formatBannerMeta(state));
  updateSpeed(state);

  if (geoEl) {
    const label = formatGeoShort({
      countryCode: state.countryCode || '',
      countryName: state.countryName || '',
      region: state.region || '',
      city: state.city || '',
    });
    geoEl.textContent = label !== '—' ? ` · ${label}` : '';
  }
}

function ensureBannerDom(): void {
  if (!lastState?.isForeign) return;
  if (!document.getElementById(HOST_ID)) {
    mountBanner();
    applyState(lastState);
  }
}

function pollLiveState(): void {
  if (!isExtensionAlive()) return;

  ensureBannerDom();

  safeSendMessage<{ payload?: TabBorderState; isForeignPage?: boolean }>(
    { type: 'GET_LIVE_STATE' },
    (res) => {
      if (!res?.payload) return;
      const sameHost = !!lastState && res.payload.host === lastState.host;

      if (res.isForeignPage) {
        applyState({ ...res.payload, isForeign: res.payload.isForeign });
        if (!pollTimer) startPoll();
        return;
      }

      if (lastState?.isForeign && sameHost) {
        applyState({
          ...lastState,
          sessionExternalBytes: res.payload.sessionExternalBytes,
          sessionSpeedBps: res.payload.sessionSpeedBps,
          dailyExternalBytes: res.payload.dailyExternalBytes,
          dailyLimitMB: res.payload.dailyLimitMB,
          limitPercent: res.payload.limitPercent,
        });
        return;
      }

      applyState({ ...res.payload, isForeign: false });
    }
  );
}

function startPoll(): void {
  stopPoll();
  pollTimer = guardInterval(pollLiveState, BANNER_POLL_MS);
}

function stopPoll(): void {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
}

function stopBanner(): void {
  stopPoll();
  stopNavWatch();
  stopDomWatch();
  unmountBanner();
  lastState = null;
}

function notifyPageNav(): void {
  if (!isExtensionAlive()) return;
  const host = location.hostname;
  if (!host) return;
  safeSendMessage({ type: 'PAGE_NAVIGATED', host, url: location.href });
}

function onLocationMaybeChanged(): void {
  if (location.href === lastHref) return;
  lastHref = location.href;
  notifyPageNav();
  pollLiveState();
}

function hookHistory(): void {
  const wrap = (
    original: History['pushState'] | History['replaceState']
  ): typeof history.pushState => {
    return function (this: History, ...args: Parameters<History['pushState']>) {
      const result = original.apply(this, args);
      onLocationMaybeChanged();
      return result;
    };
  };

  try {
    history.pushState = wrap(history.pushState);
    history.replaceState = wrap(history.replaceState);
  } catch {
    /* readonly history in some frames */
  }

  window.addEventListener('popstate', onLocationMaybeChanged);
  window.addEventListener('hashchange', onLocationMaybeChanged);
}

function startNavWatch(): void {
  stopNavWatch();
  hookHistory();
  navTimer = guardInterval(onLocationMaybeChanged, NAV_WATCH_MS);
}

function stopNavWatch(): void {
  if (navTimer) clearInterval(navTimer);
  navTimer = null;
}

function startDomWatch(): void {
  stopDomWatch();
  domObserver = new MutationObserver(() => ensureBannerDom());
  domObserver.observe(document.documentElement, { childList: true, subtree: false });
  if (document.body) {
    domObserver.observe(document.body, { childList: true });
  }
}

function stopDomWatch(): void {
  domObserver?.disconnect();
  domObserver = null;
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    onLocationMaybeChanged();
    pollLiveState();
  }
});

window.addEventListener('pageshow', (e) => {
  if (!isExtensionAlive()) return;
  lastHref = location.href;
  notifyPageNav();
  if (e.persisted) pollLiveState();
});

onExtensionTeardown(stopBanner);

try {
  chrome.runtime.onMessage.addListener((message) => {
    if (!isExtensionAlive()) {
      teardownExtensionContext();
      return;
    }
    if (!isBorderStateMessage(message)) return;
    const now = Date.now();
    if (now - lastUpdate < BANNER_UPDATE_DEBOUNCE_MS && message.payload.isForeign) {
      applyState(message.payload);
      return;
    }
    lastUpdate = now;
    applyState(message.payload);
    if (message.payload.isForeign) startPoll();
  });
} catch {
  /* context already dead */
}

startNavWatch();
startDomWatch();
notifyPageNav();
pollLiveState();
startPoll();
