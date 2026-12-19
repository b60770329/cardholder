const KEY = 'autolock';
const IDLE_MS = 5 * 60_000;
const PICKER_MS = 10 * 60_000;
export const DELAYS: [number, string][] = [[0, 'Сразу'], [60, 'Через минуту'], [300, 'Через 5 минут']];

export const getDelay = () => Number(localStorage.getItem(KEY) ?? 60);
export const setDelay = (s: number) => localStorage.setItem(KEY, String(s));

let picking = false;
/** Камера уводит приложение в фон: пока она открыта, не блокируемся, чтобы не потерять карту. */
export const setPicking = (v: boolean) => { picking = v; };

export function watch(lock: () => void): () => void {
  let hiddenAt = 0, touched = Date.now(), timer = 0;
  const limit = () => (picking ? PICKER_MS : getDelay() * 1000);
  const onVisibility = () => {
    clearTimeout(timer);
    document.documentElement.classList.toggle('hidden-app', document.hidden);
    if (document.hidden) {
      hiddenAt = Date.now();
      if (limit() === 0) lock(); else timer = window.setTimeout(lock, limit());
    } else {
      // В фоне iOS замораживает таймеры, поэтому сверяем время при возвращении.
      if (hiddenAt && Date.now() - hiddenAt >= limit()) lock();
      hiddenAt = 0;
      touched = Date.now();
    }
  };
  const onTouch = () => { touched = Date.now(); };
  const idle = window.setInterval(() => { if (!document.hidden && Date.now() - touched > IDLE_MS) lock(); }, 10_000);
  document.addEventListener('visibilitychange', onVisibility);
  for (const e of ['pointerdown', 'keydown', 'scroll']) window.addEventListener(e, onTouch, true);
  return () => {
    clearTimeout(timer);
    clearInterval(idle);
    picking = false;
    document.removeEventListener('visibilitychange', onVisibility);
    for (const e of ['pointerdown', 'keydown', 'scroll']) window.removeEventListener(e, onTouch, true);
  };
}
