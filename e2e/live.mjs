// Проверка опубликованного сайта на движке Safari. Запуск после e2e/run.mjs (берёт оттуда тестовое фото).
import { devices, webkit } from 'playwright-core';
const url = process.argv[2] ?? 'https://b60770329.github.io/cardholder/';
const { defaultBrowserType: _, ...phone } = devices['iPhone 14'];
const b = await webkit.launch();
const ctx = await b.newContext({ ...phone, locale: 'ru-RU' });
const page = await ctx.newPage();
const bad = [];
ctx.on('request', (r) => { if (/^http/.test(r.url()) && !r.url().startsWith(url)) bad.push(r.url()); });
page.on('console', (m) => { if (m.type() === 'error') bad.push(m.text()); });
page.on('pageerror', (e) => bad.push(e.message));
try {
  await page.goto(url);
  await page.getByText('Сначала установите приложение').waitFor();
  console.log('✓ iPhone видит подсказку об установке');
  await page.getByText('Всё равно продолжить').click();
  await page.getByLabel('PIN, от 6 цифр').fill('493827');
  await page.getByLabel('Ещё раз').fill('493827');
  await page.getByRole('button', { name: 'Создать хранилище' }).click();
  await page.getByText('Добавьте первую карту').waitFor();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 120_000 });
  await ctx.setOffline(true);
  await page.reload();
  await page.getByLabel('PIN', { exact: true }).fill('493827');
  await page.getByRole('button', { name: 'Открыть' }).click();
  console.log('✓ без сети открывается');
  await page.getByRole('button', { name: 'Визитка', exact: true }).click();
  await page.locator('input[data-side=front]').last().setInputFiles('e2e/out/business.jpg');
  await page.getByRole('button', { name: 'Обрезать' }).click();
  await page.getByText('Поля заполнены по скану').waitFor({ timeout: 90_000 });
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await page.locator('.scan img').waitFor();
  console.log('✓ распознавание и сохранение без сети:', await page.locator('h1').innerText());
  console.log(bad.length ? ['ПРОБЛЕМЫ', bad] : '✓ чужих адресов и ошибок нет');
} catch (e) { console.error('ОШИБКА', e.message, bad); process.exitCode = 1; } finally { await b.close(); }
