import { test, expect } from './base';
import { emailHits } from '../support/emails.mts';
import { SUB, watch } from './helpers';

test('docs index: deep link to a kramdown anchor scrolls to its heading; TOC link follows by keyboard', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + 'docs/#alr-on-linux');
  const h = page.locator('h3#alr-on-linux, h4#alr-on-linux').first();
  await expect(h).toBeVisible();
  await expect(h).toBeInViewport();
  await expect(page.getByRole('heading', { level: 1, name: 'Documentation' })).toHaveCount(1);
  // keyboard: the contents navigation is reachable and a TOC link moves to the anchor
  const toc = page.getByRole('navigation', { name: 'Documentation contents' });
  const link = toc.getByRole('link', { name: 'Publishing your projects in Alire' });
  await link.focus();
  await expect(link).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#publishing-your-projects-in-alire$/);
  await expect(page.locator('#publishing-your-projects-in-alire')).toBeInViewport();
  w.assertClean();
});

test('docs page: relative links stay under the mount, cross-page .md link works, AEP page has one h1', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + 'docs/private-crates.html');
  await expect(page.getByRole('link', { name: 'All documentation' })).toHaveAttribute('href', '../docs/index.html'); // B7-7: the file, not the folder
  const cross = page.locator('a[href^="settings.html"]').first();
  await expect(cross).toBeVisible();
  await cross.click();
  await expect(page).toHaveURL(new RegExp(`${SUB}docs/settings\\.html`));
  await page.goto(SUB + 'docs/AEPs/aep-0001.html');
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'All documentation' })).toHaveAttribute('href', '../../docs/index.html');
  w.assertClean();
});

test('docs: no third-party request, no plaintext email, off-origin badge image not loaded', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + 'docs/');
  expect(await page.locator('img[src^="http"]').count()).toBe(0);
  // the dist gate's detector (Unicode/IDN, entity- and percent-decoded, per-block text; RFC 2606 example domains exempt)
  expect(emailHits(await (await page.request.get(SUB + 'docs/')).text())).toEqual([]);
  await page.goto(SUB + 'docs/AEPs/aep-0001.html');
  // addresses are click-to-reveal buttons (same mechanism as the crate pages), keyboard operable
  const btn = page.getByRole('button', { name: 'Show email' }).first();
  await btn.focus();
  await page.keyboard.press('Enter');
  const mail = page.locator('pre a[href^="mailto:"]').first();
  await expect(mail).toBeFocused();
  await expect(mail).toHaveAttribute('href', 'mailto:amosteo@unizar.es');
  w.assertClean();
});
