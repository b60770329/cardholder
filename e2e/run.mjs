// Полный проход по приложению в Chrome с экраном iPhone. Запуск: npm run build && npm run e2e
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { chromium, devices, webkit } from 'playwright-core';
import { prepareZXingModule, writeBarcode } from 'zxing-wasm/full';

const OUT = 'e2e/out', BASE = '/cardholder/';
mkdirSync(OUT, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json' };
// Отдаём из подпапки, как GitHub Pages.
const server = createServer((q, s) => {
  const p = new URL(q.url, 'http://x').pathname;
  try {
    const f = p.slice(BASE.length) || 'index.html';
    const body = readFileSync(`dist/${f}`);
    s.writeHead(200, { 'content-type': MIME[extname(f)] ?? 'application/octet-stream' }).end(body);
  } catch { s.writeHead(404).end(); }
}).listen(4179);
const ORIGIN = 'http://localhost:4179', URL_ = ORIGIN + BASE;

// BROWSER=webkit — движок Safari (нужен: npx playwright-core install webkit)
const browser = await (process.env.BROWSER === 'webkit' ? webkit.launch() : chromium.launch({ channel: 'chrome' }));
const { userAgent: _, defaultBrowserType: __, ...phone } = devices['iPhone 14'];
const step = (s) => console.log('✓', s);

// «Фото» карты под углом на тёмном столе.
async function photo(name, inner) {
  const p = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  await p.setContent(`<style>body{margin:0;background:#4a3b30;height:900px;perspective:2200px;font-family:Arial}
    .c{position:absolute;left:150px;top:170px;width:900px;height:540px;background:#fff;color:#111;transform:rotate(4deg) rotateX(10deg);padding:50px;box-sizing:border-box;font-size:34px;line-height:1.5}</style><div class="c">${inner}</div>`);
  const corners = await p.evaluate(() => {
    const c = document.querySelector('.c');
    return [['left:0;top:0'], ['right:0;top:0'], ['right:0;bottom:0'], ['left:0;bottom:0']].map(([s]) => {
      const m = document.createElement('i'); m.style.cssText = `position:absolute;width:0;height:0;${s}`; c.append(m);
      const r = m.getBoundingClientRect(); return { x: r.x / 1200, y: r.y / 900 };
    });
  });
  await p.screenshot({ path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 90 });
  await p.close();
  return { file: `${OUT}/${name}.jpg`, corners };
}

const wasm = readFileSync('node_modules/zxing-wasm/dist/full/zxing_full.wasm');
prepareZXingModule({ overrides: { wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.length) } });
const ean = (await writeBarcode('4006381333931', { format: 'EAN13', scale: 4 })).svg.replace('<svg', '<svg style="width:600px;height:230px" preserveAspectRatio="none"');
const business = await photo('business', '<b style="font-size:46px">Иванов Иван Петрович</b><br>Коммерческий директор<br>ООО «Ромашка»<br>+7 (495) 123-45-67<br>ivanov@romashka.ru<br>г. Москва, ул. Ленина, д. 5');
const loyalty = await photo('loyalty', `<b>Карта покупателя</b><br><br>${ean}`);
const qr = (await writeBarcode('https://example.com/promo', { format: 'QRCode', scale: 4 })).svg.replace('<svg', '<svg style="width:300px;height:300px"');
const loyaltyFront = await photo('loyalty_front', `<b>Книжный магазин</b><br>${qr}`);

async function open() {
  const ctx = await browser.newContext({ ...phone, locale: 'ru-RU', acceptDownloads: true });
  const page = await ctx.newPage();
  const log = { external: [], errors: [] };
  ctx.on('request', (r) => { if (!/^(data|blob):/.test(r.url()) && !r.url().startsWith(ORIGIN)) log.external.push(r.url()); });
  page.on('console', (m) => { if (m.type() === 'error') log.errors.push(m.text()); });
  page.on('pageerror', (e) => log.errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.goto(URL_);
  return { ctx, page, log };
}
const setup = async (page, pin) => {
  await page.getByLabel('PIN, от 6 цифр').fill(pin);
  await page.getByLabel('Ещё раз').fill(pin);
  await page.getByRole('button', { name: 'Создать хранилище' }).click();
  await page.getByText('Добавьте первую карту').waitFor();
};
const shot = (page, n) => page.screenshot({ path: `${OUT}/${n}.png` });
async function crop(page, { file, corners }, choose) {
  if (choose) await (await choose()).setFiles(file);
  else await page.locator('input[data-side=front]').last().setInputFiles(file);
  await page.locator('.handle').first().waitFor();
  const box = await page.locator('.photo').boundingBox();
  for (let i = 0; i < 4; i++) {
    const h = await page.locator('.handle').nth(i).boundingBox();
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + corners[i].x * box.width, box.y + corners[i].y * box.height, { steps: 5 });
    if (i === 3) await shot(page, `crop-${file.match(/(\w+)\.jpg/)[1]}`);
    await page.mouse.up();
  }
  await page.getByRole('button', { name: 'Обрезать' }).click();
}

const a = await open();
const { page, ctx } = a;
try {
  await shot(page, '1-setup');
  await page.getByLabel('PIN, от 6 цифр').fill('123456');
  await page.getByLabel('Ещё раз').fill('123456');
  await page.getByRole('button', { name: 'Создать хранилище' }).click();
  await page.getByText('легко угадать').waitFor();
  await setup(page, '493827');
  await shot(page, '2-empty');
  step('хранилище создано, слабый PIN отклонён');

  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await ctx.setOffline(true);
  server.closeAllConnections(); server.close();
  step('сервер выключен, дальше всё офлайн');

  await page.getByRole('button', { name: 'Визитка', exact: true }).click();
  const t0 = Date.now();
  await crop(page, business);
  await page.getByText('Поля заполнены по скану').waitFor({ timeout: 90_000 });
  const read = {};
  for (const l of ['Имя', 'Компания', 'Должность', 'Телефон', 'Почта', 'Адрес']) read[l] = await page.getByLabel(l, { exact: true }).inputValue();
  console.log(read, `${Date.now() - t0} мс`);
  assert.equal(read['Имя'], 'Иванов Иван Петрович');
  assert.equal(read['Телефон'].replace(/\D/g, ''), '74951234567');
  assert.equal(read['Почта'], 'ivanov@romashka.ru');
  await shot(page, '3-edit');
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await page.getByRole('heading', { name: 'Иванов Иван Петрович' }).waitFor();
  await page.locator('.scan img').waitFor();
  await shot(page, '4-view');
  await page.getByLabel('Назад').click();
  step('визитка обрезана, распознана и сохранена офлайн');

  await page.getByRole('button', { name: 'Скидочная', exact: true }).click();
  await crop(page, loyaltyFront);
  await page.getByText('Теперь оборот').waitFor();
  await page.waitForTimeout(1500);
  await shot(page, '8-ask-back');
  await crop(page, loyalty, async () => (await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Снять оборот' }).click()]))[0]);
  await page.getByText('Найден код EAN-13').waitFor();
  assert.equal(await page.getByLabel('Номер карты').inputValue(), '4006381333931');
  await page.getByLabel('Магазин').fill('Книжный');
  await shot(page, '9-two-sides');
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await page.locator('.scan img').nth(1).waitFor();
  await page.getByLabel('Показать код на весь экран').click();
  await page.locator('.overlay .code').waitFor();
  await shot(page, '5-code');
  await page.getByLabel('Закрыть').click();
  await page.getByLabel('Избранное').click();
  await page.getByLabel('Назад').click();
  step('две стороны скидочной карты, штрихкод с оборота важнее QR с лицевой');

  await page.getByRole('button', { name: 'Документ', exact: true }).click();
  await page.getByLabel('Название').fill('Пропуск в офис');
  await page.getByLabel('Действует до').fill('2020-01-31');
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await page.getByLabel('Назад').click();
  await page.getByText('Истёк 31.01.2020').waitFor();
  await shot(page, '6-list');
  await page.getByLabel('Поиск').fill('4951234567');
  assert.equal(await page.locator('.item').count(), 1);
  await page.getByLabel('Поиск').fill('');
  step('документ и поиск');

  await page.reload();
  await page.getByLabel('PIN', { exact: true }).fill('111111');
  await page.getByRole('button', { name: 'Открыть' }).click();
  await page.getByText('Неверный PIN').waitFor();
  await page.getByLabel('PIN', { exact: true }).fill('493827');
  await page.getByRole('button', { name: 'Открыть' }).click();
  await page.locator('.item').nth(2).waitFor();
  step('перезапуск офлайн, вход по PIN');

  await page.getByLabel('Настройки').click();
  await page.getByText('Документов вне копии: 1').waitFor();
  await page.getByLabel('Пароль копии, от 8 символов').fill('резерв-2026');
  await page.getByLabel('Ещё раз').fill('резерв-2026');
  await page.getByRole('button', { name: /Создать копию/ }).click();
  await page.getByRole('button', { name: 'Сохранить файл' }).waitFor();
  await page.evaluate(() => { navigator.canShare = () => false; });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Сохранить файл' }).click()]);
  await dl.saveAs(`${OUT}/copy.chbackup`);
  await page.screenshot({ path: `${OUT}/7-settings.png`, fullPage: true });
  step('резервная копия сохранена');

  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); localStorage.setItem('autolock', '0'); document.dispatchEvent(new Event('visibilitychange')); });
  await page.getByRole('button', { name: 'Открыть', includeHidden: true }).waitFor({ state: 'attached' });
  step('блокировка при сворачивании');

  server.listen(4179);
  const b = await open();
  await setup(b.page, '718293');
  await b.page.getByLabel('Настройки').click();
  await b.page.locator('input[data-restore]').setInputFiles(`${OUT}/copy.chbackup`);
  await b.page.getByLabel('Пароль копии', { exact: true }).fill('резерв-2026');
  await b.page.getByRole('button', { name: 'Восстановить' }).click();
  await b.page.getByText('Добавлено: 2').waitFor();
  await b.page.getByLabel('Назад').click();
  await b.page.getByText('Иванов Иван Петрович').click();
  await b.page.locator('.scan img').waitFor();
  step('копия восстановлена на «новом телефоне», документа в ней нет');

  for (const l of [a.log, b.log]) { assert.deepEqual(l.external, []); assert.deepEqual(l.errors, []); }
  step('нет обращений к чужим адресам и ошибок в консоли');
} catch (e) {
  await shot(page, 'fail');
  console.error('ОШИБКА', e.message, a.log);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
