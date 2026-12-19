import { useEffect, useState, type ReactNode } from 'react';
import { drawCode, FORMATS, isSquare } from '../core/codes';
import type { Code } from '../core/types';
import { getImage } from '../core/vault';

export const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

const PATHS = {
  back: 'M15 5l-7 7 7 7', plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6L6 18',
  gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 7a2 2 0 104 0 2 2 0 10-4 0M6 17a2 2 0 104 0 2 2 0 10-4 0',
  star: 'M12 4l2.5 5.1 5.5.8-4 3.9 1 5.5-5-2.6-5 2.6 1-5.5-4-3.9 5.5-.8z',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3', rotate: 'M19 12a7 7 0 11-2-5l2 2M19 4v5h-5',
  camera: 'M4 8h4l1.5-2.5h5L16 8h4v11H4zM12 16.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7z',
};
export function Icon({ name, fill }: { name: keyof typeof PATHS; fill?: boolean }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Header({ title, onBack, children }: { title: string; onBack?: () => void; children?: ReactNode }) {
  return (
    <header className="bar">
      {onBack && <button className="icon-btn" onClick={onBack} aria-label="Назад"><Icon name="back" /></button>}
      <h1>{title}</h1>
      {children}
    </header>
  );
}

export function useBlobUrl(blob: Blob | null | undefined): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) { setUrl(undefined); return; }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

export function useScan(id: string | undefined): Blob | null {
  const [blob, setBlob] = useState<Blob | null>(null);
  useEffect(() => {
    let live = true;
    setBlob(null);
    if (id) getImage(id).then((b) => { if (live) setBlob(b); }, () => {});
    return () => { live = false; };
  }, [id]);
  return blob;
}

export function CodeImage({ code }: { code: Code }) {
  const [state, setState] = useState<{ svg?: string; error?: string }>({});
  useEffect(() => {
    let live = true;
    drawCode(code).then((svg) => { if (live) setState({ svg }); }, (e) => { if (live) setState({ error: message(e) }); });
    return () => { live = false; };
  }, [code.text, code.format]);
  if (state.error) return <p className="error">{state.error}</p>;
  return state.svg
    ? <img className={isSquare(code.format) ? 'code square' : 'code'} src={`data:image/svg+xml,${encodeURIComponent(state.svg)}`} alt={`${FORMATS[code.format] ?? 'Код'}: ${code.text}`} />
    : null;
}

export function CodeScreen({ code, title, onClose }: { code: Code; title: string; onClose: () => void }) {
  useEffect(() => {
    // Не даём экрану погаснуть, пока код показывают на кассе.
    let wake: WakeLockSentinel | undefined, done = false;
    navigator.wakeLock?.request('screen').then((w) => { if (done) w.release(); else wake = w; }, () => {});
    return () => { done = true; wake?.release(); };
  }, []);
  return (
    <div className="overlay white" role="dialog" aria-label="Код карты">
      <button className="icon-btn corner" onClick={onClose} aria-label="Закрыть"><Icon name="close" /></button>
      <strong>{title}</strong>
      <CodeImage code={code} />
      <p className="code-text">{code.text}</p>
      <small>Если сканер не читает код, прибавьте яркость экрана</small>
    </div>
  );
}
