import { deriveKey, ITERATIONS, open, random, seal, utf8 } from './crypto';
import { SIDES, TYPE_KEYS, type Card } from './types';
import * as vault from './vault';

// Файл: "CHBK1" | salt 16 | iterations u32 | iv 12 | AES-GCM( длина JSON u32 | JSON | сканы подряд )
const MAGIC = utf8('CHBK1');
const HEAD = MAGIC.length + 16 + 4;
export const MIN_BACKUP_PASSWORD = 8;

interface Payload { cards: unknown[]; images: { id: string; size: number }[] }

export async function createBackup(cards: Card[], password: string): Promise<Blob> {
  if (password.length < MIN_BACKUP_PASSWORD) throw new Error(`Пароль копии — минимум ${MIN_BACKUP_PASSWORD} символов`);
  const ids = cards.flatMap((c) => Object.values(c.images));
  const blobs = await Promise.all(ids.map((id) => vault.getImage(id)));
  const payload: Payload = { cards, images: ids.map((id, i) => ({ id, size: blobs[i].size })) };
  const json = utf8(JSON.stringify(payload));
  const len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, json.length);
  const plain = await new Blob([len, json, ...blobs]).arrayBuffer();

  const head = new Uint8Array(HEAD);
  const salt = random(16);
  head.set(MAGIC);
  head.set(salt, MAGIC.length);
  new DataView(head.buffer).setUint32(MAGIC.length + 16, ITERATIONS);
  const s = await seal(await deriveKey(password, salt, ITERATIONS, ['encrypt']), plain, head);
  return new Blob([head, s.iv, s.data], { type: 'application/octet-stream' });
}

const str = (v: unknown, max = 20_000) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Date.now());

function clean(raw: any): Card | null {
  if (!raw || typeof raw.id !== 'string' || !/^[\w-]{8,64}$/.test(raw.id) || !TYPE_KEYS.includes(raw.type)) return null;
  const card: Card = {
    id: raw.id, type: raw.type, title: str(raw.title), note: str(raw.note), favorite: raw.favorite === true,
    fields: Object.fromEntries(Object.entries(raw.fields ?? {}).map(([k, v]) => [k, str(v)])),
    images: {}, createdAt: num(raw.createdAt), updatedAt: num(raw.updatedAt),
  };
  if (str(raw.code?.text)) card.code = { text: str(raw.code.text), format: str(raw.code.format, 30) };
  if (str(raw.thumb, 30).startsWith('data:image/jpeg;base64,')) card.thumb = raw.thumb;
  for (const s of SIDES) if (typeof raw.images?.[s] === 'string') card.images[s] = raw.images[s];
  return card;
}

export interface RestoreResult { added: number; updated: number; skipped: number }

/** Карты из копии объединяются с имеющимися; при совпадении остаётся более новая версия. */
export async function restoreBackup(file: Blob, password: string): Promise<RestoreResult> {
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf.slice(0, HEAD));
  if (buf.byteLength < HEAD + 28 || !MAGIC.every((b, i) => head[i] === b)) throw new Error('Это не файл резервной копии');
  const iterations = new DataView(head.buffer).getUint32(MAGIC.length + 16);
  const key = await deriveKey(password, head.slice(MAGIC.length, MAGIC.length + 16), iterations, ['decrypt']);
  let plain: ArrayBuffer;
  try {
    plain = await open(key, { iv: new Uint8Array(buf.slice(HEAD, HEAD + 12)), data: buf.slice(HEAD + 12) }, head);
  } catch { throw new Error('Неверный пароль или файл повреждён'); }

  const jsonLen = new DataView(plain).getUint32(0);
  const payload = JSON.parse(new TextDecoder().decode(new Uint8Array(plain, 4, jsonLen))) as Payload;
  const images = new Map<string, Blob>();
  let at = 4 + jsonLen;
  for (const { id, size } of payload.images) { images.set(id, new Blob([plain.slice(at, at + size)])); at += size; }

  const mine = new Map((await vault.listCards()).cards.map((c) => [c.id, c]));
  const res: RestoreResult = { added: 0, updated: 0, skipped: 0 };
  for (const raw of payload.cards) {
    const card = clean(raw);
    const old = card && mine.get(card.id);
    if (!card || (old && old.updatedAt >= card.updatedAt)) { res.skipped++; continue; }
    const changes: vault.ImageChanges = {};
    for (const s of SIDES) changes[s] = images.get(card.images[s] ?? '') ?? null;
    await vault.saveCard({ ...card, images: old?.images ?? {} }, changes, false);
    if (old) res.updated++; else res.added++;
  }
  return res;
}
