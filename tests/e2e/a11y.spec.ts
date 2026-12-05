import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { SUB, hydrated, watch } from './helpers';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

type Setup = (page: Page) => Promise<void>;
const themes: { name: string; scheme: 'light' | 'dark'; expected: 'light' | 'dark'; init?: Setup }[] = [
  { name: 'light (default, OS light)', scheme: 'light', expected: 'light' },
  { name: 'dark (stored alire-theme=dark)', scheme: 'light', expected: 'dark', init: (p) => p.addInitScript(() => localStorage.setItem('alire-theme', 'dark')) },
  { name: 'dark (OS prefers dark, nothing stored)', scheme: 'dark', expected: 'dark' },
];

const states: { name: string; path: string; prepare?: (page: Page) => Promise<void> }[] = [
  { name: 'home', path: '' },
  {
    name: 'home with suggestions open and an active option',
    path: '',
    prepare: async (page) => {
      const box = page.getByRole('combobox', { name: 'Search crates' });
      await expect(box).toBeVisible();
      await box.fill('ha');
      await expect(page.getByRole('listbox', { name: 'Crate suggestions' })).toBeVisible();
      await box.press('ArrowDown');
      await expect(page.getByRole('listbox', { name: 'Crate suggestions' }).getByRole('option', { selected: true })).toHaveCount(1);
    },
  },
  {
    name: 'search.html with suggestions open and an active option',
    path: 'search.html',
    prepare: async (page) => {
      const box = await hydrated(page);
      await box.fill('ha');
      await expect(page.getByRole('listbox', { name: 'Crate suggestions' })).toBeVisible();
      await box.press('ArrowDown');
      await expect(page.getByRole('listbox', { name: 'Crate suggestions' }).getByRole('option', { selected: true })).toHaveCount(1);
    },
  },
  {
    name: 'crates.html with results and dropdown open',
    path: 'crates.html?q=%23spark%20%23embedded',
    prepare: async (page) => {
      const box = await hydrated(page);
      await expect(page.getByTestId('results')).toBeVisible();
      await box.fill('hal');
      await expect(page.getByRole('listbox', { name: 'Crate suggestions' })).toBeVisible();
      await expect(page.getByRole('option').first()).toBeVisible();
    },
  },
  { name: 'crates/hal.html', path: 'crates/hal.html' },
  { name: 'crates/gnatcoll.html (long description + deps)', path: 'crates/gnatcoll.html' },
  { name: 'crates/aws.html', path: 'crates/aws.html' },
  { name: 'tags.html', path: 'tags.html' },
  { name: 'install.html', path: 'install.html' },
  { name: 'publish/pending.html', path: 'publish/pending.html' },
  { name: 'docs/ (legacy single page with TOC)', path: 'docs/' },
  { name: 'docs/getting-started.html', path: 'docs/getting-started.html' },
  { name: '404', path: 'no-such-page.html' },
];

for (const th of themes) {
  test.describe(`axe ${th.name}`, () => {
    test.use({ colorScheme: th.scheme });
    for (const st of states) {
      test(st.name, async ({ page }) => {
        const w = watch(page, SUB, st.path === 'no-such-page.html' ? [SUB + st.path] : []);
        if (th.init) await th.init(page);
        await page.goto(SUB + st.path, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-theme', th.expected);
        if (st.prepare) await st.prepare(page);
        const res = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        const summary = res.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ') + ' | ' + (n.any[0]?.message ?? n.all[0]?.message ?? '')).join(' ;; ')}`);
        expect(summary, summary.join('\n')).toEqual([]);
        w.assertClean();
      });
    }
  });
}

test('first visit with no storage and light OS -> data-theme=light', async ({ page }) => {
  await page.goto(SUB);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await page.evaluate(() => localStorage.getItem('alire-theme'))).toBeNull();
});
