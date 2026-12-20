import { useEffect, useRef, useState } from 'react';
import { findCode, FORMATS, guessFormat, isSquare } from '../core/codes';
import { makeThumb } from '../core/image';
import { recognize, stopOcr } from '../core/ocr';
import { parseBusinessCard } from '../core/parse';
import { SIDES, TYPE_KEYS, TYPES, type Card, type Side } from '../core/types';
import { getImage, saveCard, type ImageChanges } from '../core/vault';
import { setPicking } from './autolock';
import { Crop } from './Crop';
import { CodeImage, Header, Icon, message, useBlobUrl, useScan } from './parts';

const SIDE_NAME: Record<Side, string> = { front: 'Лицевая сторона', back: 'Оборот' };

function SideSlot(p: { side: Side; savedId?: string; change?: Blob | null; onFile: (f: File) => void; onRemove: () => void; ask?: boolean; onAsked?: () => void }) {
  const saved = useScan(p.change === undefined ? p.savedId : undefined);
  const url = useBlobUrl(p.change === undefined ? saved : p.change);
  const camera = useRef<HTMLInputElement>(null), gallery = useRef<HTMLInputElement>(null);
  const pick = (input: HTMLInputElement | null) => { p.onAsked?.(); setPicking(true); input?.click(); };
  useEffect(() => {
    const end = () => setPicking(false);
    const inputs = [camera.current, gallery.current];
    inputs.forEach((i) => i?.addEventListener('cancel', end));
    return () => inputs.forEach((i) => i?.removeEventListener('cancel', end));
  }, []);
  const input = (ref: typeof camera, capture: boolean) => (
    <input ref={ref} type="file" accept="image/*" capture={capture ? 'environment' : undefined} hidden data-side={p.side}
      onChange={(e) => { setPicking(false); const f = e.target.files?.[0]; e.target.value = ''; if (f) p.onFile(f); }} />
  );
  return (
    <div className="slot">
      <span>{SIDE_NAME[p.side]}</span>
      {url ? <img src={url} alt={SIDE_NAME[p.side]} /> : <div className="empty"><Icon name="camera" /></div>}
      <div className="row">
        <button type="button" onClick={() => pick(camera.current)}>{url ? 'Переснять' : 'Снять'}</button>
        <button type="button" onClick={() => pick(gallery.current)}>Из галереи</button>
        {url && <button type="button" className="danger" onClick={p.onRemove}>Убрать</button>}
      </div>
      {input(camera, true)}{input(gallery, false)}
      {p.ask && (
        <div className="overlay sheet" role="dialog" aria-label="Оборот карты">
          <div>
            <h2>Теперь оборот</h2>
            <p>На обороте скидочных карт обычно штрихкод или номер.</p>
            <button type="button" className="primary" onClick={() => pick(camera.current)}>Снять оборот</button>
            <button type="button" onClick={() => pick(gallery.current)}>Выбрать из галереи</button>
            <button type="button" className="plain" onClick={p.onAsked}>Оборот не нужен</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function Edit({ initial, isNew, onSaved, onCancel }: { initial: Card; isNew: boolean; onSaved: (c: Card) => void; onCancel: () => void }) {
  const [card, setCard] = useState(initial);
  const [changes, setChanges] = useState<ImageChanges>({});
  const [crop, setCrop] = useState<{ side: Side; file: Blob } | null>(null);
  const [askBack, setAskBack] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const live = useRef(true);
  const autoCode = useRef(''); // код, найденный на скане, а не введённый вручную
  const type = useRef(card.type);
  type.current = card.type;
  useEffect(() => { live.current = true; return () => { live.current = false; stopOcr(); }; }, []);

  const patch = (p: Partial<Card>) => { setDirty(true); setCard((c) => ({ ...c, ...p })); };
  const setField = (key: string, value: string) => { setDirty(true); setCard((c) => ({ ...c, fields: { ...c.fields, [key]: value } })); };

  const readText = async (scan: Blob) => {
    setReading(true);
    setError('');
    setStatus('Распознаю текст…');
    try {
      const text = await recognize(scan, (p) => { if (live.current) setStatus(`Распознаю текст… ${Math.round(p * 100)}%`); });
      if (!live.current) return;
      setDirty(true);
      if (type.current === 'business') {
        const r = parseBusinessCard(text);
        // Заполняем только пустые поля: введённое вручную важнее распознанного.
        setCard((c) => ({
          ...c, title: c.title || r.title || '',
          fields: { ...c.fields, ...Object.fromEntries(Object.entries(r.fields).filter(([k]) => !c.fields[k])) },
        }));
        setStatus(r.title || Object.keys(r.fields).length ? 'Поля заполнены по скану. Проверьте, нет ли ошибок' : 'Не удалось найти на скане имя и контакты');
      } else {
        setCard((c) => ({ ...c, note: [c.note, text].filter(Boolean).join('\n\n') }));
        setStatus(text ? 'Текст добавлен в заметку. Проверьте, нет ли ошибок' : 'Текст на скане не найден');
      }
    } catch (e) { if (live.current) { setStatus(''); setError(`Не удалось распознать текст: ${message(e)}`); } } finally { if (live.current) setReading(false); }
  };

  const addScan = async (side: Side, scan: Blob, original: Blob) => {
    setCrop(null);
    setDirty(true);
    setChanges((c) => ({ ...c, [side]: scan }));
    if (type.current === 'loyalty' && side === 'front' && !changes.back && (changes.back === null || !card.images.back)) setAskBack(true);
    setStatus('Ищу штрихкод…');
    const code = await findCode(scan).then((c) => c ?? findCode(original)).catch(() => null);
    if (!live.current) return;
    if (code) {
      const previous = autoCode.current;
      setCard((c) => {
        // Штрихкод с другой стороны важнее найденного раньше QR, но введённое вручную не трогаем.
        const better = !!c.code && c.code.text === previous && isSquare(c.code.format) && !isSquare(code.format);
        if (c.code && !better) return c;
        const number = c.type === 'loyalty' && code.text.length <= 40 && (!c.fields.number || c.fields.number === previous);
        return { ...c, code, fields: number ? { ...c.fields, number: code.text } : c.fields };
      });
      if (!previous || !isSquare(code.format)) autoCode.current = code.text;
    }
    setStatus(code ? `Найден код ${FORMATS[code.format]}` : '');
    if (type.current === 'business' && side === 'front') await readText(scan);
  };

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const next = { ...card, title: card.title.trim() || card.fields.company?.trim() || TYPES[card.type].one };
      // Картинка в списке — лицевая сторона, а если её нет, то оборот.
      const kept = (s: Side) => (changes[s] === undefined && card.images[s] ? getImage(card.images[s]) : changes[s]);
      const cover = (await kept('front')) ?? (await kept('back'));
      if (cover) next.thumb = await makeThumb(cover); else delete next.thumb;
      if (next.code && !next.code.text.trim()) delete next.code;
      onSaved(await saveCard(next, changes));
    } catch (e) {
      setError(e instanceof DOMException && e.name === 'QuotaExceededError' ? 'На телефоне не хватает места' : `Не удалось сохранить: ${message(e)}`);
      setSaving(false);
    }
  };
  const cancel = () => { if (!dirty || confirm('Выйти без сохранения?')) onCancel(); };
  const def = TYPES[card.type];
  const scan = changes.front ?? changes.back;

  return (
    <>
      <Header title={isNew ? 'Новая карта' : 'Изменить карту'} onBack={cancel} />
      <main className="form">
        <div className="segments">
          {TYPE_KEYS.map((t) => <button key={t} aria-pressed={t === card.type} onClick={() => patch({ type: t })}>{TYPES[t].one}</button>)}
        </div>
        <div className="slots">
          {SIDES.map((s) => (
            <SideSlot key={s} side={s} savedId={card.images[s]} change={changes[s]} onFile={(file) => { setError(''); setCrop({ side: s, file }); }}
              ask={s === 'back' && askBack} onAsked={() => setAskBack(false)}
              onRemove={() => { setDirty(true); setChanges((c) => ({ ...c, [s]: null })); }} />
          ))}
        </div>
        {scan && <button onClick={() => readText(scan)} disabled={reading}>{card.type === 'business' ? 'Заполнить поля по скану' : 'Распознать текст в заметку'}</button>}
        <p className="status" role="status">{status}</p>

        <label className="field"><span>{def.title}</span><input value={card.title} onChange={(e) => patch({ title: e.target.value })} /></label>
        {def.fields.map((f) => (
          <label className="field" key={f.key}><span>{f.label}</span>
            <input type={f.input === 'date' ? 'date' : 'text'} inputMode={f.input && f.input !== 'date' ? f.input : undefined} autoCapitalize={f.input ? 'off' : undefined}
              autoComplete="off" value={card.fields[f.key] ?? ''} onChange={(e) => setField(f.key, e.target.value)} />
          </label>
        ))}

        {card.code ? (
          <fieldset>
            <legend>Штрихкод или QR</legend>
            <label className="field"><span>Содержимое</span><input value={card.code.text} autoCapitalize="off" autoComplete="off" onChange={(e) => patch({ code: { ...card.code!, text: e.target.value } })} /></label>
            <label className="field"><span>Формат</span>
              <select value={card.code.format} onChange={(e) => patch({ code: { ...card.code!, format: e.target.value } })}>
                {Object.entries(FORMATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            {card.code.text && <CodeImage code={card.code} />}
            <button className="danger" onClick={() => patch({ code: undefined })}>Убрать код</button>
          </fieldset>
        ) : (
          <button onClick={() => { const text = card.type === 'loyalty' ? (card.fields.number ?? '').replace(/\s/g, '') : ''; patch({ code: { text, format: text ? guessFormat(text) : 'Code128' } }); }}>Ввести штрихкод вручную</button>
        )}

        <label className="field"><span>Заметка</span><textarea rows={4} value={card.note} onChange={(e) => patch({ note: e.target.value })} /></label>
        {error && <p className="error" role="alert">{error}</p>}
      </main>
      <footer className="dock"><button className="primary" onClick={save} disabled={saving || reading}>{saving ? 'Сохраняю…' : reading ? 'Идёт распознавание…' : 'Сохранить'}</button></footer>
      {crop && <Crop file={crop.file} onCancel={() => setCrop(null)} onDone={(s) => addScan(crop.side, s, crop.file)} />}
    </>
  );
}
