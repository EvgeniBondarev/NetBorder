/** Защита от "Extension context invalidated" после перезагрузки расширения */

let tornDown = false;
const teardownFns: (() => void)[] = [];

export function onExtensionTeardown(fn: () => void): void {
  teardownFns.push(fn);
}

export function isExtensionAlive(): boolean {
  try {
    return !tornDown && typeof chrome !== 'undefined' && !!chrome.runtime?.id;
  } catch {
    return false;
  }
}

function isHardContextError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('Extension context invalidated');
}

export function teardownExtensionContext(): void {
  if (tornDown) return;
  tornDown = true;
  for (const fn of teardownFns) {
    try {
      fn();
    } catch {
      /* ignore */
    }
  }
}

export function safeSendMessage<R = unknown>(
  message: Record<string, unknown>,
  callback?: (response: R) => void
): void {
  if (!isExtensionAlive()) return;

  try {
    const promise = chrome.runtime.sendMessage(message);
    promise.catch((err) => {
      if (!isExtensionAlive() || isHardContextError(err)) {
        teardownExtensionContext();
      }
      /* временные ошибки (SW спит, нет ответа) — не отключаем контент-скрипт */
    });
    if (callback) {
      promise
        .then((res) => {
          if (!isExtensionAlive()) return;
          callback(res as R);
        })
        .catch(() => {
          /* см. выше */
        });
    }
  } catch (err) {
    if (isHardContextError(err)) teardownExtensionContext();
  }
}

export function guardInterval(fn: () => void, ms: number): ReturnType<typeof setInterval> {
  return setInterval(() => {
    if (!isExtensionAlive()) return;
    try {
      fn();
    } catch (err) {
      if (isHardContextError(err)) teardownExtensionContext();
    }
  }, ms);
}
