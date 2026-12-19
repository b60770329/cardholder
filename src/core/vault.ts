import { deriveKey, ITERATIONS, open, random, seal, utf8, type Bytes, type Sealed } from './crypto';
import * as db from './db';
import { SIDES, type Card, type Side } from './types';

interface Lock { salt: Bytes; iterations: number; iv: Bytes; wrapped: ArrayBuffer }
interface Attempts { count: number; until: number }

export const MIN_SECRET = 6;
const FREE_ATTEMPTS = 5;
let key: CryptoKey | null = null;

export class WrongSecret extends Error { constructor() { super('Неверный PIN или пароль'); } }
export class Throttled extends Error {
  until: number;
  constructor(until: number) { super('Слишком много попыток'); this.until = until; }
}

const need = (): CryptoKey => { if (!key) throw new Error('Приложение заблокировано'); return key; };
const ctx = (store: string, id: string) => utf8(`cardholder:${store}:${id}`);

export const exists = async () => (await db.get('meta', 'lock')) !== undefined;
export const isOpen = () => key !== null;
export const lock = () => { key = null; };

async function wrap(dek: CryptoKey, secret: string): Promise<Lock> {
  if (secret.length < MIN_SECRET) throw new Error(`Минимум ${MIN_SECRET} символов`);
  const salt = random(16), iv = random(12);
  const kek = await deriveKey(secret, salt, ITERATIONS, ['wrapKey']);
  return { salt, iv, iterations: ITERATIONS, wrapped: await crypto.subtle.wrapKey('raw', dek, kek, { name: 'AES-GCM', iv }) };
}

async function unwrap(secret: string, extractable: boolean): Promise<CryptoKey> {
  const l = await db.get<Lock>('meta', 'lock');
  if (!l) throw new Error('Хранилище не создано');
  const a = (await db.get<Attempts>('meta', 'attempts')) ?? { count: 0, until: 0 };
  if (Date.now() < a.until) throw new Throttled(a.until);
  const kek = await deriveKey(secret, l.salt, l.iterations, ['unwrapKey']);
  let dek: CryptoKey;
  try {
    dek = await crypto.subtle.unwrapKey('raw', l.wrapped, kek, { name: 'AES-GCM', iv: l.iv }, 'AES-GCM', extractable, ['encrypt', 'decrypt']);
  } catch {
    const count = a.count + 1;
    const until = count < FREE_ATTEMPTS ? 0 : Date.now() + Math.min(3_600_000, 30_000 * 2 ** (count - FREE_ATTEMPTS));
    await db.write([{ store: 'meta', key: 'attempts', value: { count, until } }]);
    if (until) throw new Throttled(until);
    throw new WrongSecret();
  }
  if (a.count) await db.write([{ store: 'meta', key: 'attempts' }]);
  return dek;
}

export async function create(secret: string): Promise<void> {
  if (await exists()) throw new Error('Хранилище уже создано');
  const dek = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  await db.write([{ store: 'meta', key: 'lock', value: await wrap(dek, secret) }]);
  key = await unwrap(secret, false);
}

export async function unlock(secret: string): Promise<void> { key = await unwrap(secret, false); }

export async function changeSecret(current: string, next: string): Promise<void> {
  const dek = await unwrap(current, true);
  await db.write([{ store: 'meta', key: 'lock', value: await wrap(dek, next) }]);
}

export async function erase(): Promise<void> { key = null; await db.clear(); }

export async function listCards(): Promise<{ cards: Card[]; broken: number }> {
  const k = need();
  let broken = 0;
  const cards = await Promise.all((await db.all<Sealed>('cards')).map(async ([id, s]) => {
    try { return JSON.parse(new TextDecoder().decode(await open(k, s, ctx('cards', id)))) as Card; } catch { broken++; return null; }
  }));
  return { cards: cards.filter((c) => c !== null), broken };
}

export async function getImage(id: string): Promise<Blob> {
  const k = need();
  const s = await db.get<Sealed>('images', id);
  if (!s) throw new Error('Скан не найден');
  return new Blob([await open(k, s, ctx('images', id))], { type: 'image/jpeg' });
}

/** Blob — заменить сторону, null — удалить, undefined — оставить как есть. */
export type ImageChanges = Partial<Record<Side, Blob | null>>;

export async function saveCard(card: Card, changes: ImageChanges = {}, touch = true): Promise<Card> {
  const k = need();
  const next: Card = { ...card, images: { ...card.images }, updatedAt: touch ? Date.now() : card.updatedAt };
  const ops: db.Op[] = [];
  for (const side of SIDES) {
    const change = changes[side];
    if (change === undefined) continue;
    const old = next.images[side];
    if (old) { ops.push({ store: 'images', key: old }); delete next.images[side]; }
    if (change) {
      const id = crypto.randomUUID();
      ops.push({ store: 'images', key: id, value: await seal(k, await change.arrayBuffer(), ctx('images', id)) });
      next.images[side] = id;
    }
  }
  ops.push({ store: 'cards', key: next.id, value: await seal(k, utf8(JSON.stringify(next)), ctx('cards', next.id)) });
  await db.write(ops);
  return next;
}

export async function deleteCard(card: Card): Promise<void> {
  await db.write([{ store: 'cards', key: card.id }, ...Object.values(card.images).map((id) => ({ store: 'images' as const, key: id }))]);
}
