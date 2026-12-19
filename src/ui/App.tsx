import { useCallback, useEffect, useState } from 'react';
import { stopOcr } from '../core/ocr';
import { matches, newCard, SIDES, TYPE_KEYS, TYPES, type Card, type CardType } from '../core/types';
import * as vault from '../core/vault';
import { watch } from './autolock';
import { Edit } from './Edit';
import { Setup, Unlock } from './Gate';
import { CodeImage, CodeScreen, Header, Icon, message, useBlobUrl, useScan } from './parts';
import { lastBackup, Settings } from './Settings';

const ruDate = (iso: string) => iso.split('-').reverse().join('.');
const expired = (c: Card) => c.type === 'document' && !!c.fields.expires && c.fields.expires < new Date().toLocaleDateString('sv');

function subtitle(c: Card): string {
  if (c.type === 'business') return [c.fields.position, c.fields.company].filter((v) => v && v !== c.title).join(', ') || c.fields.phone || '';
  if (c.type === 'loyalty') return c.fields.number ?? '';
  if (c.fields.expires) return `${expired(c) ? 'Истёк' : 'Действует до'} ${ruDate(c.fields.expires)}`;
  return c.fields.number ?? '';
}

function List({ cards, broken, onOpen, onAdd, onSettings, onLock }: { cards: Card[]; broken: number; onOpen: (c: Card) => void; onAdd: (t: CardType) => void; onSettings: () => void; onLock: () => void }) {
  const [query, setQuery] = useState('');
  const [type, setType] = useState<CardType | null>(null);
  const shown = cards.filter((c) => (!type || c.type === type) && matches(c, query))
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.title.localeCompare(b.title, 'ru'));
  const stale = cards.length > 0 && Date.now() - lastBackup() > 30 * 86_400_000 && cards.some((c) => c.updatedAt > lastBackup());
  return (
    <>
      <Header title="Картотека">
        <button className="icon-btn" onClick={onLock} aria-label="Заблокировать"><Icon name="lock" /></button>
        <button className="icon-btn" onClick={onSettings} aria-label="Настройки"><Icon name="gear" /></button>
      </Header>
      <main className="list">
        {cards.length > 0 && (
          <>
            <input type="search" className="search" placeholder="Имя, компания, номер" aria-label="Поиск" value={query} onChange={(e) => setQuery(e.target.value)} />
            <div className="chips">
              <button aria-pressed={!type} onClick={() => setType(null)}>Все</button>
              {TYPE_KEYS.map((t) => <button key={t} aria-pressed={type === t} onClick={() => setType(type === t ? null : t)}>{TYPES[t].many}</button>)}
            </div>
          </>
        )}
        {broken > 0 && <p className="warn">Не удалось прочитать карт: {broken}. Возможно, данные повреждены. Восстановите их из резервной копии.</p>}
        {stale && <button className="notice" onClick={onSettings}>{lastBackup() ? 'Есть изменения, которых нет в копии' : 'Резервной копии ещё нет'}<b>Создать</b></button>}
        <ul>
          {shown.map((c) => (
            <li key={c.id}>
              <button className="item" onClick={() => onOpen(c)}>
                {c.thumb ? <img src={c.thumb} alt="" /> : <span className={`plate ${c.type}`}>{c.title.slice(0, 1).toUpperCase()}</span>}
                <span className="text"><strong>{c.title}</strong><small className={expired(c) ? 'bad' : ''}>{subtitle(c) || TYPES[c.type].one}</small></span>
                {c.favorite && <Icon name="star" fill />}
              </button>
            </li>
          ))}
        </ul>
        {cards.length > 0 && !shown.length && <p className="blank">Ничего не найдено</p>}
        {!cards.length && <div className="blank"><h2>Добавьте первую карту</h2><p>Сфотографируйте её или возьмите снимок из галереи. Всё останется на этом устройстве.</p></div>}
      </main>
      <footer className="dock add">
        {TYPE_KEYS.map((t) => <button key={t} onClick={() => onAdd(t)}><Icon name="plus" />{TYPES[t].one}</button>)}
      </footer>
    </>
  );
}

function Scan({ id, label }: { id: string; label: string }) {
  const url = useBlobUrl(useScan(id));
  const [full, setFull] = useState(false);
  return (
    <>
      <button className="scan" onClick={() => setFull(true)} aria-label={`Увеличить: ${label}`}>{url && <img src={url} alt={label} />}</button>
      {full && url && (
        <div className="overlay dark zoom" role="dialog" aria-label={label}>
          <button className="icon-btn corner" onClick={() => setFull(false)} aria-label="Закрыть"><Icon name="close" /></button>
          <img src={url} alt={label} />
        </div>
      )}
    </>
  );
}

function href(kind: string | undefined, value: string): string | undefined {
  if (kind === 'tel') return `tel:${value.replace(/[^\d+]/g, '')}`;
  if (kind === 'email') return `mailto:${encodeURIComponent(value).replace('%40', '@')}`;
  if (kind === 'url') return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

function View({ card, onBack, onEdit, onFavorite, onDelete }: { card: Card; onBack: () => void; onEdit: () => void; onFavorite: () => void; onDelete: () => void }) {
  const [code, setCode] = useState(false);
  const [copied, setCopied] = useState('');
  const copy = (key: string, value: string) => navigator.clipboard.writeText(value).then(() => { setCopied(key); setTimeout(() => setCopied(''), 1500); }, () => {});
  const def = TYPES[card.type];
  return (
    <>
      <Header title={card.title} onBack={onBack}>
        <button className="icon-btn" onClick={onFavorite} aria-pressed={card.favorite} aria-label="Избранное"><Icon name="star" fill={card.favorite} /></button>
      </Header>
      <main className="view">
        {card.code && <button className="code-card" onClick={() => setCode(true)} aria-label="Показать код на весь экран"><CodeImage code={card.code} /><span>{card.code.text}</span></button>}
        {SIDES.map((s) => card.images[s] && <Scan key={s} id={card.images[s]} label={s === 'front' ? 'Лицевая сторона' : 'Оборот'} />)}
        <dl>
          {def.fields.filter((f) => card.fields[f.key]).map((f) => {
            const raw = card.fields[f.key], value = f.input === 'date' ? ruDate(raw) : raw, link = href(f.input, raw);
            return (
              <div key={f.key}>
                <dt>{f.label}</dt>
                <dd>{link ? <a href={link} target={f.input === 'url' ? '_blank' : undefined} rel="noreferrer">{value}</a> : value}</dd>
                <button className="plain" onClick={() => copy(f.key, value)} aria-label={`Скопировать: ${f.label}`}>{copied === f.key ? 'Готово' : 'Копировать'}</button>
              </div>
            );
          })}
        </dl>
        {card.note && <p className="note">{card.note}</p>}
        <div className="row"><button onClick={onEdit}>Изменить</button><button className="danger" onClick={onDelete}>Удалить</button></div>
      </main>
      {code && card.code && <CodeScreen code={card.code} title={card.title} onClose={() => setCode(false)} />}
    </>
  );
}

type Screen = { name: 'list' | 'settings' } | { name: 'view'; id: string } | { name: 'edit'; card: Card; isNew: boolean };

function Main({ onLock, onErased }: { onLock: () => void; onErased: () => void }) {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [broken, setBroken] = useState(0);
  const [error, setError] = useState('');
  const [screen, setScreen] = useState<Screen>({ name: 'list' });
  const reload = useCallback(async () => {
    try { const r = await vault.listCards(); setCards(r.cards); setBroken(r.broken); } catch (e) { setError(message(e)); }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => { window.scrollTo(0, 0); }, [screen]);
  const act = (job: () => Promise<unknown>) => job().then(reload).catch((e) => setError(message(e)));
  const list = () => setScreen({ name: 'list' });

  if (error) return <main className="gate"><p className="error">{error}</p><button onClick={() => { setError(''); reload(); }}>Повторить</button></main>;
  if (!cards) return null;
  if (screen.name === 'settings') return <Settings cards={cards} onBack={list} onChanged={reload} onErased={onErased} />;
  if (screen.name === 'edit') {
    const { card, isNew } = screen;
    const view = (id: string) => setScreen({ name: 'view', id });
    return <Edit initial={card} isNew={isNew} onCancel={() => (isNew ? list() : view(card.id))} onSaved={async (c) => { await reload(); view(c.id); }} />;
  }
  const card = screen.name === 'view' && cards.find((c) => c.id === screen.id);
  if (card) {
    return (
      <View key={card.id} card={card} onBack={list} onEdit={() => setScreen({ name: 'edit', card, isNew: false })}
        onFavorite={() => act(() => vault.saveCard({ ...card, favorite: !card.favorite }))}
        onDelete={() => { if (confirm(`Удалить «${card.title}» вместе со сканами?`)) { list(); act(() => vault.deleteCard(card)); } }} />
    );
  }
  return <List cards={cards} broken={broken} onLock={onLock} onSettings={() => setScreen({ name: 'settings' })}
    onOpen={(c) => setScreen({ name: 'view', id: c.id })} onAdd={(t) => setScreen({ name: 'edit', card: newCard(t), isNew: true })} />;
}

/** Обновление ставится только по нажатию, чтобы не прервать ввод карты. */
function useUpdate(): (() => void) | null {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  useEffect(() => {
    if (!import.meta.env.PROD || !navigator.serviceWorker) return;
    const had = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !reloaded) { reloaded = true; location.reload(); } });
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      const check = () => { if (reg.waiting && navigator.serviceWorker.controller) setWaiting(reg.waiting); };
      check();
      reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', check));
    }, () => {});
  }, []);
  return waiting && (() => waiting.postMessage('update'));
}

export function App() {
  const [state, setState] = useState<'loading' | 'setup' | 'locked' | 'open' | 'failed'>('loading');
  const update = useUpdate();
  const lock = useCallback(() => { vault.lock(); stopOcr(); setState('locked'); }, []);
  const start = useCallback(() => { vault.exists().then((e) => setState(e ? 'locked' : 'setup'), () => setState('failed')); }, []);
  useEffect(start, [start]);
  useEffect(() => (state === 'open' ? watch(lock) : undefined), [state, lock]);
  return (
    <>
      {update && state !== 'open' && <button className="notice update" onClick={update}>Доступна новая версия<b>Обновить</b></button>}
      {state === 'setup' && <Setup onDone={() => setState('open')} />}
      {state === 'locked' && <Unlock onDone={() => setState('open')} onErased={() => setState('setup')} />}
      {state === 'open' && <Main onLock={lock} onErased={() => setState('setup')} />}
      {state === 'failed' && <main className="gate"><h1>Хранилище недоступно</h1><p>Возможно, включён частный доступ Safari. Откройте приложение в обычном режиме.</p><button onClick={start}>Повторить</button></main>}
    </>
  );
}
