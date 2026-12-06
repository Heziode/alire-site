// Codex F5: Back/Forward restore query, sort and page from the URL; debounce is cancelled; no write-back loop.
import { type Page } from '@playwright/test';
import { test, expect } from './base';
import { SUB, hydrated, watch } from './helpers';

const first = (page: Page) => page.locator('[data-testid="results"] > li a.text-lg').first().innerText();
const count = (page: Page) => page.getByTestId('result-count').innerText();
const historyLength = (page: Page) => page.evaluate(() => history.length);

async function typeAndCommit(page: Page, text: string) {
  const box = page.getByRole('combobox', { name: 'Search crates' });
  await box.focus();
  await box.press('ControlOrMeta+a');
  await box.pressSequentially(text);
  await box.press('Enter');
}

test('type q1, Enter, type q2, Enter; Back -> q1 (input + results), Forward -> q2', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + 'crates.html');
  const box = await hydrated(page);

  await typeAndCommit(page, 'hal');
  await expect(page).toHaveURL(SUB + 'crates.html?q=hal');
  const first1 = await first(page);
  const count1 = await count(page);

  await typeAndCommit(page, 'aunit');
  await expect(page).toHaveURL(SUB + 'crates.html?q=aunit');
  const first2 = await first(page);
  const count2 = await count(page);
  expect(count2).not.toBe(count1);

  await page.goBack();
  await expect(page).toHaveURL(SUB + 'crates.html?q=hal');
  await expect(box).toHaveValue('hal');
  expect(await count(page)).toBe(count1);
  expect(await first(page)).toBe(first1);

  await page.goForward();
  await expect(page).toHaveURL(SUB + 'crates.html?q=aunit');
  await expect(box).toHaveValue('aunit');
  expect(await count(page)).toBe(count2);
  expect(await first(page)).toBe(first2);

  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(SUB + 'crates.html');
  await expect(box).toHaveValue('');
  w.assertClean();
});

test('keystroke debounce replaces the typing entry: typing one query adds exactly one history entry', async ({ page }) => {
  await page.goto(SUB + 'crates.html');
  const box = await hydrated(page);
  const before = await historyLength(page);
  await box.pressSequentially('gnatcoll', { delay: 120 }); // several debounce windows
  await expect(page).toHaveURL(SUB + 'crates.html?q=gnatcoll');
  await box.press('Enter');
  expect(await historyLength(page)).toBe(before + 1);
});

test('leaving the input commits the typed query (blur -> pushState), a later edit starts a new entry', async ({ page }) => {
  await page.goto(SUB + 'crates.html');
  const box = await hydrated(page);
  await box.pressSequentially('hal');
  await page.getByLabel('Sort').focus(); // blur
  await expect(page).toHaveURL(SUB + 'crates.html?q=hal');
  await box.focus();
  await box.press('ControlOrMeta+a');
  await box.pressSequentially('aunit');
  await expect(page).toHaveURL(SUB + 'crates.html?q=aunit');
  await page.goBack();
  await expect(page).toHaveURL(SUB + 'crates.html?q=hal');
  await expect(box).toHaveValue('hal');
});

test('popstate cancels a pending debounce and writes nothing back; history length is stable', async ({ page }) => {
  await page.goto(SUB + 'crates.html');
  const box = await hydrated(page);
  await typeAndCommit(page, 'hal');
  await expect(page).toHaveURL(SUB + 'crates.html?q=hal');
  await box.press('ControlOrMeta+a');
  await box.pressSequentially('zzz-pending'); // debounce armed, not yet fired
  await page.goBack(); // before 250 ms elapse
  await expect(page).toHaveURL(SUB + 'crates.html');
  await expect(box).toHaveValue('');
  const len = await historyLength(page);
  await page.waitForTimeout(600); // a leaked timer would have rewritten the URL by now
  await expect(page).toHaveURL(SUB + 'crates.html');
  expect(await historyLength(page)).toBe(len);
  await page.goForward();
  await expect(page).toHaveURL(SUB + 'crates.html?q=hal');
  await expect(box).toHaveValue('hal');
  await page.waitForTimeout(600);
  await expect(page).toHaveURL(SUB + 'crates.html?q=hal');
  expect(await historyLength(page)).toBe(len);
});

test('sort and page changes are history entries; Back restores sort and page', async ({ page }) => {
  await page.goto(SUB + 'crates.html');
  await hydrated(page);
  const sort = page.getByLabel('Sort');
  await sort.selectOption('name-desc');
  await expect(page).toHaveURL(SUB + 'crates.html?sort=name-desc');
  await page.getByRole('navigation', { name: 'Pagination' }).getByRole('link', { name: 'Page 2', exact: true }).click();
  await expect(page).toHaveURL(SUB + 'crates.html?sort=name-desc&page=2');
  const desc2 = await first(page);
  await page.goBack();
  await expect(page).toHaveURL(SUB + 'crates.html?sort=name-desc');
  await expect(sort).toHaveValue('name-desc');
  expect(await first(page)).not.toBe(desc2);
  await page.goBack();
  await expect(page).toHaveURL(SUB + 'crates.html');
  await expect(sort).toHaveValue('name-asc');
  await page.goForward();
  await page.goForward();
  await expect(page).toHaveURL(SUB + 'crates.html?sort=name-desc&page=2');
  expect(await first(page)).toBe(desc2);
});

test('a legacy ?s= deep link is read without being rewritten on load (no write-back)', async ({ page }) => {
  await page.goto(SUB + 'crates.html?s=hal');
  const box = await hydrated(page);
  await expect(box).toHaveValue('hal');
  const len = await historyLength(page);
  await page.waitForTimeout(600);
  expect(page.url()).toBe(SUB + 'crates.html?s=hal');
  expect(await historyLength(page)).toBe(len);
});
