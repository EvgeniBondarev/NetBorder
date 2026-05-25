export function formatBytesHuman(bytes: number, digits = 1): string {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(digits)} ГБ`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(digits)} МБ`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(0)} КБ`;
  }
  return `${bytes} Б`;
}

export function formatLimitLine(usedBytes: number, limitMB: number): string {
  const limitBytes = limitMB * 1024 * 1024;
  const pct = limitBytes > 0 ? Math.min(100, Math.round((usedBytes / limitBytes) * 100)) : 0;
  return `${formatBytesHuman(usedBytes)} из ${Math.round(limitMB / 1024)} ГБ (${pct}%)`;
}

export function limitPercent(usedBytes: number, limitMB: number): number {
  const limitBytes = limitMB * 1024 * 1024;
  if (limitBytes <= 0) return 0;
  return Math.min(100, (usedBytes / limitBytes) * 100);
}

/** Темп загрузки для баннера: «+120 КБ/с» (округление, без дрожания цифр) */
export function formatSpeedBps(bps: number): string {
  if (bps <= 0) return '';
  if (bps >= 1024 * 1024) {
    return `+${(bps / (1024 * 1024)).toFixed(1)} МБ/с`;
  }
  const kb = bps / 1024;
  const rounded =
    kb >= 100 ? Math.round(kb / 20) * 20 : kb >= 30 ? Math.round(kb / 10) * 10 : Math.round(kb / 5) * 5;
  if (rounded <= 0) return '';
  return `+${rounded} КБ/с`;
}

export function formatUpdatedAgo(ts: number): string {
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 5) return 'только что';
  if (sec < 60) return `${sec} сек назад`;
  return `${Math.floor(sec / 60)} мин назад`;
}

export function animateNumber(
  el: HTMLElement,
  target: number,
  formatter: (n: number) => string,
  durationMs = 380
): void {
  const start = parseFloat(el.dataset.value ?? '0') || 0;
  const delta = target - start;
  if (Math.abs(delta) < 0.5) {
    el.textContent = formatter(target);
    el.dataset.value = String(target);
    return;
  }
  const t0 = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - t0) / durationMs);
    const eased = 1 - (1 - t) ** 3;
    const cur = start + delta * eased;
    el.textContent = formatter(cur);
    if (t < 1) requestAnimationFrame(step);
    else {
      el.textContent = formatter(target);
      el.dataset.value = String(target);
    }
  };
  requestAnimationFrame(step);
}
