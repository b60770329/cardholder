import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { isValidQuad, type Pt, type Quad } from '../core/geometry';
import { cropQuad, loadCanvas, rotate90 } from '../core/image';
import { Icon, message } from './parts';

const NAMES = ['Левый верхний угол', 'Правый верхний угол', 'Правый нижний угол', 'Левый нижний угол'];
const inset = (w: number, h: number): Quad => {
  const dx = w * 0.08, dy = h * 0.08;
  return [{ x: dx, y: dy }, { x: w - dx, y: dy }, { x: w - dx, y: h - dy }, { x: dx, y: h - dy }];
};

export function Crop({ file, onDone, onCancel }: { file: Blob; onDone: (scan: Blob) => void; onCancel: () => void }) {
  const [src, setSrc] = useState<HTMLCanvasElement | null>(null);
  const [quad, setQuad] = useState<Quad | null>(null);
  const [active, setActive] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const view = useRef<HTMLCanvasElement>(null), loupe = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null);
  const grab = useRef<Pt>({ x: 0, y: 0 });

  const use = (c: HTMLCanvasElement) => { setSrc(c); setQuad(inset(c.width, c.height)); };
  useEffect(() => {
    let live = true;
    loadCanvas(file).then((c) => { if (live) use(c); }, (e) => { if (live) setError(message(e)); });
    return () => { live = false; };
  }, [file]);

  useEffect(() => {
    if (!src || !view.current) return;
    view.current.width = src.width;
    view.current.height = src.height;
    view.current.getContext('2d')!.drawImage(src, 0, 0);
  }, [src]);

  // Лупа: палец закрывает угол, поэтому показываем его увеличенным сбоку.
  useEffect(() => {
    const g = loupe.current?.getContext('2d');
    if (!g || !src || !quad || active < 0) return;
    const r = Math.max(src.width, src.height) / 14, p = quad[active];
    g.fillStyle = '#000';
    g.fillRect(0, 0, 240, 240);
    g.drawImage(src, p.x - r, p.y - r, 2 * r, 2 * r, 0, 0, 240, 240);
    g.strokeStyle = '#f4c95d';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(120, 90); g.lineTo(120, 150); g.moveTo(90, 120); g.lineTo(150, 120);
    g.stroke();
  }, [src, quad, active]);

  const move = (i: number, p: Pt) => {
    if (!src || !quad) return;
    const next = [...quad] as Quad;
    next[i] = { x: Math.min(src.width, Math.max(0, p.x)), y: Math.min(src.height, Math.max(0, p.y)) };
    if (isValidQuad(next)) setQuad(next);
  };
  const toImage = (e: PointerEvent): Pt => {
    const r = box.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * src!.width, y: ((e.clientY - r.top) / r.height) * src!.height };
  };
  const onKey = (i: number) => (e: KeyboardEvent) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d || !src || !quad) return;
    e.preventDefault();
    const step = src.width / (e.shiftKey ? 20 : 200);
    move(i, { x: quad[i].x + d[0] * step, y: quad[i].y + d[1] * step });
  };
  const finish = async () => {
    if (!src || !quad) return;
    setBusy(true);
    await new Promise((r) => setTimeout(r, 30)); // даём кнопке перерисоваться до тяжёлого расчёта
    try { onDone(await cropQuad(src, quad)); } catch (e) { setError(message(e)); setBusy(false); }
  };

  return (
    <div className="overlay dark" role="dialog" aria-label="Обрезка скана">
      <p className="hint">{error || 'Поставьте точки на углы карты'}</p>
      <div className="stage">
        {src && quad && (
          <div className="photo" ref={box} style={{ aspectRatio: `${src.width} / ${src.height}`, width: `min(100%, calc((100dvh - 210px) * ${src.width / src.height}))` }}>
            <canvas ref={view} />
            <svg viewBox={`0 0 ${src.width} ${src.height}`} aria-hidden="true">
              <path className="shade" fillRule="evenodd" d={`M0 0H${src.width}V${src.height}H0Z M${quad.map((p) => `${p.x} ${p.y}`).join('L')}Z`} />
              <polygon points={quad.map((p) => `${p.x},${p.y}`).join(' ')} vectorEffect="non-scaling-stroke" />
            </svg>
            {quad.map((p, i) => (
              <button key={i} className="handle" aria-label={NAMES[i]} style={{ left: `${(p.x / src.width) * 100}%`, top: `${(p.y / src.height) * 100}%` }}
                onKeyDown={onKey(i)}
                onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const at = toImage(e); grab.current = { x: p.x - at.x, y: p.y - at.y }; setActive(i); }}
                onPointerMove={(e) => { if (active !== i) return; const at = toImage(e); move(i, { x: at.x + grab.current.x, y: at.y + grab.current.y }); }}
                onPointerUp={() => setActive(-1)} onPointerCancel={() => setActive(-1)} />
            ))}
          </div>
        )}
        {active >= 0 && <canvas ref={loupe} width="240" height="240" className={active === 0 || active === 3 ? 'loupe right' : 'loupe'} />}
      </div>
      <div className="actions">
        <button onClick={onCancel}>Отмена</button>
        <button onClick={() => src && use(rotate90(src))} disabled={!src || busy} aria-label="Повернуть"><Icon name="rotate" /></button>
        <button className="primary" onClick={finish} disabled={!src || busy}>{busy ? 'Выравниваю…' : 'Обрезать'}</button>
      </div>
    </div>
  );
}
