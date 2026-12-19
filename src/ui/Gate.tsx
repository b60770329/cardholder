import { useEffect, useState, type FormEvent } from 'react';
import * as vault from '../core/vault';
import { message } from './parts';

const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function SecretInput(p: { label: string; value: string; onChange: (v: string) => void; digits: boolean; fresh?: boolean; autoFocus?: boolean }) {
  return (
    <label className="field">
      <span>{p.label}</span>
      <input type="password" value={p.value} onChange={(e) => p.onChange(e.target.value)} inputMode={p.digits ? 'numeric' : 'text'}
        autoComplete={p.fresh ? 'new-password' : 'current-password'} autoFocus={p.autoFocus} />
    </label>
  );
}

export function KindSwitch({ digits, onChange }: { digits: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="segments">
      <button type="button" aria-pressed={digits} onClick={() => onChange(true)}>PIN</button>
      <button type="button" aria-pressed={!digits} onClick={() => onChange(false)}>Пароль</button>
    </div>
  );
}

export const rememberKind = (digits: boolean) => localStorage.setItem('secret-kind', digits ? 'pin' : 'password');
export const isPin = () => localStorage.getItem('secret-kind') !== 'password';

export function checkNew(secret: string, repeat: string, digits: boolean): string | null {
  if (digits && !/^\d*$/.test(secret)) return 'PIN состоит только из цифр. Для букв выберите «Пароль»';
  if (secret.length < vault.MIN_SECRET) return `Нужно не меньше ${vault.MIN_SECRET} ${digits ? 'цифр' : 'символов'}`;
  if (digits && (/^(\d)\1+$/.test(secret) || '01234567890'.includes(secret) || '09876543210'.includes(secret))) return 'Такой PIN легко угадать, выберите другой';
  if (secret !== repeat) return 'Введённые значения не совпадают';
  return null;
}

function Install({ onSkip }: { onSkip: () => void }) {
  return (
    <main className="gate">
      <img src="./icons/icon-180.png" alt="" width="72" height="72" />
      <h1>Сначала установите приложение</h1>
      <ol>
        <li>Откройте эту страницу в Safari</li>
        <li>Нажмите «Поделиться»</li>
        <li>Выберите «На экран „Домой“»</li>
        <li>Запустите «Картотеку» с новой иконки</li>
      </ol>
      <p>Safari и приложение с иконки хранят данные раздельно. Карты, добавленные здесь, там не появятся.</p>
      <button className="plain" onClick={onSkip}>Всё равно продолжить в браузере</button>
    </main>
  );
}

export function Setup({ onDone }: { onDone: () => void }) {
  const [skip, setSkip] = useState(() => standalone() || !isIOS());
  const [digits, setDigits] = useState(true);
  const [secret, setSecret] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!skip) return <Install onSkip={() => setSkip(true)} />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const bad = checkNew(secret, repeat, digits);
    if (bad) return setError(bad);
    setBusy(true);
    try {
      await vault.create(secret);
      rememberKind(digits);
      navigator.storage?.persist?.().catch(() => {});
      onDone();
    } catch (err) { setError(message(err)); setBusy(false); }
  };
  return (
    <main className="gate">
      <img src="./icons/icon-180.png" alt="" width="72" height="72" />
      <h1>Придумайте {digits ? 'PIN' : 'пароль'}</h1>
      <p>Им шифруются все карты на этом устройстве.{digits && ' Для документов надёжнее длинный пароль.'}</p>
      <form onSubmit={submit}>
        <KindSwitch digits={digits} onChange={(d) => { setDigits(d); setSecret(''); setRepeat(''); setError(''); }} />
        <SecretInput label={digits ? 'PIN, от 6 цифр' : 'Пароль, от 6 символов'} value={secret} onChange={setSecret} digits={digits} fresh />
        <SecretInput label="Ещё раз" value={repeat} onChange={setRepeat} digits={digits} fresh />
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Создаю хранилище…' : 'Создать хранилище'}</button>
      </form>
      <p className="warn">Восстановить забытый {digits ? 'PIN' : 'пароль'} нельзя. Без него карты вернёт только резервная копия.</p>
    </main>
  );
}

export function Unlock({ onDone, onErased }: { onDone: () => void; onErased: () => void }) {
  const [digits, setDigits] = useState(isPin);
  const [secret, setSecret] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(Date.now);
  const wait = Math.ceil((until - now) / 1000);
  useEffect(() => {
    if (!until) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [until]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!secret || busy) return;
    setBusy(true);
    setError('');
    try { await vault.unlock(secret); onDone(); } catch (err) {
      if (err instanceof vault.Throttled) { setNow(Date.now()); setUntil(err.until); } else setError(message(err));
      setSecret('');
      setBusy(false);
    }
  };
  const forgot = async () => {
    if (!confirm('Восстановить PIN или пароль нельзя. Можно стереть все карты на этом устройстве, начать заново и загрузить резервную копию. Стереть все карты?')) return;
    if (!confirm('Карты, которых нет в резервной копии, пропадут навсегда. Точно стереть?')) return;
    try { await vault.erase(); onErased(); } catch (err) { setError(message(err)); }
  };
  return (
    <main className="gate">
      <img src="./icons/icon-180.png" alt="" width="72" height="72" />
      <h1>Картотека</h1>
      <form onSubmit={submit}>
        <SecretInput label={digits ? 'PIN' : 'Пароль'} value={secret} onChange={setSecret} digits={digits} autoFocus />
        {wait > 0 ? <p className="error" role="alert">Слишком много попыток. Подождите {wait} с</p> : error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy || wait > 0}>{busy ? 'Открываю…' : 'Открыть'}</button>
      </form>
      <button className="plain" onClick={() => setDigits(!digits)}>{digits ? 'Показать буквенную клавиатуру' : 'Показать цифровую клавиатуру'}</button>
      <button className="plain" onClick={forgot}>Не помню PIN или пароль</button>
    </main>
  );
}
