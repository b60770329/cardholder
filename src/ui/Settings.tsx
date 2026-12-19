import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createBackup, MIN_BACKUP_PASSWORD, restoreBackup } from '../core/backup';
import type { Card } from '../core/types';
import * as vault from '../core/vault';
import { DELAYS, getDelay, setDelay, setPicking } from './autolock';
import { checkNew, isPin, KindSwitch, rememberKind, SecretInput } from './Gate';
import { Header, message } from './parts';

export const lastBackup = () => Number(localStorage.getItem('last-backup') ?? 0);

function BackupForm({ cards }: { cards: Card[] }) {
  const [docs, setDocs] = useState(false);
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [done, setDone] = useState(false);
  const chosen = docs ? cards : cards.filter((c) => c.type !== 'document');
  const skipped = cards.length - chosen.length;

  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < MIN_BACKUP_PASSWORD) return setError(`Нужно не меньше ${MIN_BACKUP_PASSWORD} символов`);
    if (password !== repeat) return setError('Пароли не совпадают');
    setBusy(true);
    setError('');
    try {
      const blob = await createBackup(chosen, password);
      const day = new Date().toLocaleDateString('sv');
      setFile(new File([blob], `kartoteka-${day}.chbackup`, { type: 'application/octet-stream' }));
      setPassword('');
      setRepeat('');
    } catch (err) { setError(message(err)); }
    setBusy(false);
  };
  // Отдельная кнопка: iOS открывает меню сохранения только сразу после нажатия.
  const save = async () => {
    if (!file) return;
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
      else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(file);
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      }
      localStorage.setItem('last-backup', String(Date.now()));
      setDone(true);
    } catch (err) { if ((err as Error).name !== 'AbortError') setError(message(err)); }
  };

  return (
    <section>
      <h2>Резервная копия</h2>
      {file ? (
        <>
          <p>Файл готов: {file.name}. {done ? 'Проверьте, что он появился в выбранном месте.' : 'На iPhone выберите «Сохранить в Файлы» → «На iPhone».'}</p>
          <button className="primary" onClick={save}>Сохранить файл</button>
          <button className="plain" onClick={() => { setFile(null); setDone(false); }}>Готово</button>
        </>
      ) : (
        <form onSubmit={create}>
          <p>{lastBackup() ? `Последняя копия: ${new Date(lastBackup()).toLocaleDateString('ru')}.` : 'Копий ещё не было.'} Если удалить приложение с телефона, карты вернёт только этот файл.</p>
          <label className="check"><input type="checkbox" checked={docs} onChange={(e) => setDocs(e.target.checked)} /> Включить документы</label>
          {skipped > 0 && <p className="warn">Документов вне копии: {skipped}. При потере телефона или удалении приложения они пропадут.</p>}
          <SecretInput label={`Пароль копии, от ${MIN_BACKUP_PASSWORD} символов`} value={password} onChange={setPassword} digits={false} fresh />
          <SecretInput label="Ещё раз" value={repeat} onChange={setRepeat} digits={false} fresh />
          {error && <p className="error" role="alert">{error}</p>}
          <button disabled={busy || !chosen.length}>{busy ? 'Шифрую…' : `Создать копию, карт: ${chosen.length}`}</button>
        </form>
      )}
    </section>
  );
}

function RestoreForm({ onRestored }: { onRestored: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const restore = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const r = await restoreBackup(file, password);
      setResult(`Добавлено: ${r.added}, обновлено: ${r.updated}, без изменений: ${r.skipped}`);
      setFile(null);
      setPassword('');
      onRestored();
    } catch (err) { setError(message(err)); }
    setBusy(false);
  };
  return (
    <section>
      <h2>Восстановление</h2>
      <p>Карты из копии добавятся к имеющимся. Если карта уже есть, останется более новая версия.</p>
      <input ref={input} type="file" hidden data-restore onChange={(e) => { setPicking(false); setFile(e.target.files?.[0] ?? null); setResult(''); setError(''); e.target.value = ''; }} />
      <button onClick={() => { setPicking(true); input.current?.click(); }}>{file ? `Файл: ${file.name}` : 'Выбрать файл копии'}</button>
      {file && (
        <form onSubmit={restore}>
          <SecretInput label="Пароль копии" value={password} onChange={setPassword} digits={false} />
          <button className="primary" disabled={busy || !password}>{busy ? 'Восстанавливаю…' : 'Восстановить'}</button>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <p className="status" role="status">{result}</p>
    </section>
  );
}

function SecretForm() {
  const [open, setOpen] = useState(false);
  const [digits, setDigits] = useState(isPin);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const bad = checkNew(next, repeat, digits);
    if (bad) return setError(bad);
    setBusy(true);
    setError('');
    try {
      await vault.changeSecret(current, next);
      rememberKind(digits);
      setOpen(false);
      setOk(true);
    } catch (err) { setError(message(err)); }
    setCurrent(''); setNext(''); setRepeat('');
    setBusy(false);
  };
  if (!open) return <><button onClick={() => { setOpen(true); setOk(false); }}>Сменить PIN или пароль</button>{ok && <p className="status" role="status">Изменено</p>}</>;
  return (
    <form onSubmit={submit}>
      <SecretInput label="Текущий PIN или пароль" value={current} onChange={setCurrent} digits={isPin()} />
      <KindSwitch digits={digits} onChange={(d) => { setDigits(d); setNext(''); setRepeat(''); }} />
      <SecretInput label={digits ? 'Новый PIN' : 'Новый пароль'} value={next} onChange={setNext} digits={digits} fresh />
      <SecretInput label="Ещё раз" value={repeat} onChange={setRepeat} digits={digits} fresh />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? 'Сохраняю…' : 'Сменить'}</button>
      <button type="button" className="plain" onClick={() => setOpen(false)}>Отмена</button>
    </form>
  );
}

export function Settings({ cards, onBack, onChanged, onErased }: { cards: Card[]; onBack: () => void; onChanged: () => void; onErased: () => void }) {
  const [delay, setDelayState] = useState(getDelay);
  const [info, setInfo] = useState<{ persisted?: boolean; mb?: string; offline?: boolean }>({});
  const [error, setError] = useState('');
  useEffect(() => {
    (async () => {
      const persisted = await navigator.storage?.persisted?.();
      const usage = (await navigator.storage?.estimate?.())?.usage;
      const reg = await navigator.serviceWorker?.getRegistration();
      setInfo({ persisted, mb: usage === undefined ? undefined : (usage / 1e6).toFixed(0), offline: !!reg?.active });
    })().catch(() => {});
  }, [cards]);
  const erase = async () => {
    if (!confirm('Стереть все карты и сканы на этом устройстве?')) return;
    if (!confirm('Вернуть их можно будет только из резервной копии. Точно стереть?')) return;
    try { await vault.erase(); for (const k of ['autolock', 'secret-kind', 'last-backup']) localStorage.removeItem(k); onErased(); } catch (e) { setError(message(e)); }
  };
  return (
    <>
      <Header title="Настройки" onBack={onBack} />
      <main className="form settings">
        <BackupForm cards={cards} />
        <RestoreForm onRestored={onChanged} />
        <section>
          <h2>Защита</h2>
          <label className="field"><span>Блокировать после сворачивания</span>
            <select value={delay} onChange={(e) => { setDelay(Number(e.target.value)); setDelayState(Number(e.target.value)); }}>
              {DELAYS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <SecretForm />
        </section>
        <section>
          <h2>Хранение</h2>
          <dl>
            <div><dt>Работа без интернета</dt><dd>{info.offline ? 'готово' : 'ещё загружается'}</dd></div>
            <div><dt>Защита от автоочистки</dt><dd>{info.persisted ? 'включена' : 'не подтверждена'}</dd></div>
            {info.mb && <div><dt>Занято, вместе с приложением</dt><dd>{info.mb} МБ</dd></div>}
          </dl>
          <button className="danger" onClick={erase}>Стереть все данные</button>
          {error && <p className="error" role="alert">{error}</p>}
        </section>
      </main>
    </>
  );
}
