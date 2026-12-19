import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createBackup, restoreBackup } from '../src/core/backup';
import { configure, drawCode, guessFormat } from '../src/core/codes';
import * as db from '../src/core/db';
import { isValidQuad, outputSize, projector, warp, type Quad } from '../src/core/geometry';
import { parseBusinessCard } from '../src/core/parse';
import { matches, newCard, type Card } from '../src/core/types';
import * as vault from '../src/core/vault';

const PIN = '493827', scan = (s: string) => new Blob([s]);
const card = (p: Partial<Card> = {}): Card => ({ ...newCard('business'), title: 'Секретный Иван', ...p });

beforeEach(async () => { vi.useRealTimers(); await vault.erase(); });

describe('хранилище', () => {
  it('сохраняет карту и скан, после блокировки не отдаёт', async () => {
    await vault.create(PIN);
    const c = await vault.saveCard(card(), { front: scan('фото') });
    vault.lock();
    await expect(vault.listCards()).rejects.toThrow();
    await expect(vault.getImage(c.images.front!)).rejects.toThrow();
    await expect(vault.unlock('000000')).rejects.toThrow(vault.WrongSecret);
    await vault.unlock(PIN);
    expect((await vault.listCards()).cards[0].title).toBe('Секретный Иван');
    expect(await (await vault.getImage(c.images.front!)).text()).toBe('фото');
  });

  it('на диске нет открытого текста', async () => {
    await vault.create(PIN);
    await vault.saveCard(card(), { front: scan('SCANBYTES') });
    for (const s of ['cards', 'images'] as const) {
      const rows = await db.all<{ data: ArrayBuffer }>(s);
      expect(rows).toHaveLength(1);
      const t = new TextDecoder().decode(rows[0][1].data);
      expect(t).not.toContain('Секретный');
      expect(t).not.toContain('SCANBYTES');
    }
  });

  it('подменённая запись не расшифровывается', async () => {
    await vault.create(PIN);
    const a = await vault.saveCard(card()), b = await vault.saveCard(card());
    await db.write([{ store: 'cards', key: a.id, value: await db.get('cards', b.id) }]);
    expect(await vault.listCards()).toMatchObject({ broken: 1, cards: [{ id: b.id }] });
  });

  it('смена PIN сохраняет данные', async () => {
    await vault.create(PIN);
    await vault.saveCard(card());
    await vault.changeSecret(PIN, 'новый пароль');
    vault.lock();
    await expect(vault.unlock(PIN)).rejects.toThrow();
    await vault.unlock('новый пароль');
    expect((await vault.listCards()).cards).toHaveLength(1);
  });

  it('после пяти ошибок даже верный PIN ждёт', async () => {
    await vault.create(PIN);
    vault.lock();
    for (let i = 0; i < 5; i++) await expect(vault.unlock('000000')).rejects.toThrow();
    await expect(vault.unlock(PIN)).rejects.toThrow(vault.Throttled);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 31_000 });
    await vault.unlock(PIN);
    expect(vault.isOpen()).toBe(true);
  });

  it('замена и удаление не оставляют старых сканов', async () => {
    await vault.create(PIN);
    let c = await vault.saveCard(card(), { front: scan('1'), back: scan('2') });
    c = await vault.saveCard(c, { front: scan('3'), back: null });
    expect(await db.all('images')).toHaveLength(1);
    await vault.deleteCard(c);
    expect(await db.all('images')).toHaveLength(0);
  });
});

describe('резервная копия', () => {
  it('восстанавливается в новом хранилище', async () => {
    await vault.create(PIN);
    const c = await vault.saveCard(card({ code: { text: '123', format: 'Code128' } }), { front: scan('лицо'), back: scan('оборот') });
    const file = await createBackup([c], 'пароль-копии');
    expect(await file.text()).not.toContain('Секретный');
    await vault.erase();
    await vault.create('другой-пин');
    await expect(restoreBackup(file, 'не тот пароль')).rejects.toThrow('Неверный пароль');
    expect(await restoreBackup(file, 'пароль-копии')).toEqual({ added: 1, updated: 0, skipped: 0 });
    const r = (await vault.listCards()).cards[0];
    expect(r).toMatchObject({ title: c.title, code: c.code, updatedAt: c.updatedAt });
    expect(await (await vault.getImage(r.images.back!)).text()).toBe('оборот');
    expect((await restoreBackup(file, 'пароль-копии')).skipped).toBe(1);
  });

  it('не затирает более новую карту и отвергает чужой файл', async () => {
    await vault.create(PIN);
    const c = await vault.saveCard(card());
    const file = await createBackup([c], 'пароль-копии');
    await new Promise((r) => setTimeout(r, 5));
    await vault.saveCard({ ...c, title: 'Новее' });
    await restoreBackup(file, 'пароль-копии');
    expect((await vault.listCards()).cards[0].title).toBe('Новее');
    await expect(restoreBackup(scan('x'.repeat(200)), 'пароль-копии')).rejects.toThrow('не файл');
  });
});

describe('разбор визитки', () => {
  it('русская', () => {
    const text = 'ООО «Ромашка»\nИВАНОВ Иван Петрович\nКоммерческий директор\nТел.: +7 (495) 123-45-67\nмоб. 8 916 765 43 21\ne-mail: Ivanov@romashka.ru\nwww.romashka.ru\nг. Москва, ул. Ленина, д. 5';
    expect(parseBusinessCard(text)).toEqual({ title: 'Иванов Иван Петрович', fields: {
      company: 'ООО «Ромашка»', position: 'Коммерческий директор', phone: '+7 (495) 123-45-67', phone2: '8 916 765 43 21',
      email: 'ivanov@romashka.ru', site: 'www.romashka.ru', address: 'г. Москва, ул. Ленина, д. 5' } });
  });
  it('английская', () => {
    expect(parseBusinessCard('Jane Smith\nProduct Manager\nAcme Ltd\njane@acme.com\n+44 20 7946 0958')).toEqual({ title: 'Jane Smith',
      fields: { position: 'Product Manager', company: 'Acme Ltd', email: 'jane@acme.com', phone: '+44 20 7946 0958' } });
  });
  it('пустой текст', () => expect(parseBusinessCard('')).toEqual({ title: undefined, fields: {} }));
});

describe('геометрия', () => {
  const q: Quad = [{ x: 10, y: 5 }, { x: 90, y: 15 }, { x: 80, y: 70 }, { x: 5, y: 60 }];
  it('углы переходят в углы', () => {
    const p = projector(q);
    [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], i) => {
      expect(p(u, v).x).toBeCloseTo(q[i].x);
      expect(p(u, v).y).toBeCloseTo(q[i].y);
    });
  });
  it('полный кадр не искажается', () => {
    const data = Uint8ClampedArray.from({ length: 64 }, (_, i) => (i % 4 === 3 ? 255 : i * 3));
    const full: Quad = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }];
    expect([...warp({ data, width: 4, height: 4 }, full, 4, 4)]).toEqual([...data]);
  });
  it('проверяет форму и размер', () => {
    expect(isValidQuad(q)).toBe(true);
    expect(isValidQuad([q[1], q[0], q[2], q[3]])).toBe(false);
    expect(Math.max(...Object.values(outputSize(q, 40)))).toBe(40);
  });
});

describe('коды и поиск', () => {
  it('угадывает формат и рисует код', async () => {
    const wasm = readFileSync('node_modules/zxing-wasm/dist/full/zxing_full.wasm');
    configure({ wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.length) });
    expect(guessFormat('4006381333931')).toBe('EAN13');
    expect(guessFormat('4006381333932')).toBe('Code128');
    expect(guessFormat('Привет')).toBe('QRCode');
    expect(await drawCode({ text: '4006381333931', format: 'EAN13' })).toContain('<svg');
    await expect(drawCode({ text: 'abc', format: 'EAN13' })).rejects.toThrow('не подходит');
  });
  it('ищет по словам и по цифрам телефона', () => {
    const c = card({ title: 'Пётр', fields: { phone: '+7 (495) 123-45-67' } });
    expect(matches(c, 'петр')).toBe(true);
    expect(matches(c, '4951234567')).toBe(true);
    expect(matches(c, 'анна')).toBe(false);
  });
});
