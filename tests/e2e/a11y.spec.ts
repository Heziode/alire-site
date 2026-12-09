import { type Page } from '@playwright/test';
import { test, expect } from './base';
import AxeBuilder from '@axe-core/playwright';
import { SUB, FIX, hydrated, watch } from './helpers';
import { SEARCH_PREFIX } from '../fixtures/external/routes.mts';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

type Setup = (page: Page) => Promise<void>;
const themes: { name: string; scheme: 'light' | 'dark'; expected: 'light' | 'dark'; init?: Setup }[] = [
  { name: 'light (default, OS light)', scheme: 'light', expected: 'light' },
  { name: 'dark (stored alire-theme=dark)', scheme: 'light', expected: 'dark', init: (p) => p.addInitScript(() => localStorage.setItem('alire-theme', 'dark')) },
  { name: 'dark (OS prefers dark, nothing stored)', scheme: 'dark', expected: 'dark' },
];

// base: the fixture site (synthetic zzqa_* crates, no live crate named) for the states that type a query
const states: { name: string; path: string; base?: string; prepare?: (page: Page) => Promise<void> }[] = [
  { name: 'home', path: '' },
  {
    name: 'home with suggestions open and an active option',
    path: '',
    base: FIX,
    prepare: async (page) => {
      const box = page.getByRole('combobox', { name: 'Search crates' });
      await expect(box).toBeVisible();
      await box.fill(SEARCH_PREFIX);
      await expect(page.getByRole('listbox', { name: 'Crate suggestions' })).toBeVisible();
      await box.press('ArrowDown');
      await expect(page.getByRole('listbox', { name: 'Crate suggestions' }).getByRole('option', { selected: true })).toHaveCount(1);
    },
  },
  {
    name: 'search.html with suggestions open and an active option',
    path: 'search.html',
    base: FIX,
    prepare: async (page) => {
      const box = await hydrated(page);
      await box.fill(SEARCH_PREFIX);
      await expect(page.getByRole('listbox', { name: 'Crate suggestions' })).toBeVisible();
      await box.press('ArrowDown');
      await expect(page.getByRole('listbox', { name: 'Crate suggestions' }).getByRole('option', { selected: true })).toHaveCount(1);
    },
  },
  {
    name: 'crates.html with results (one page, no dropdown)',
    path: 'crates.html?q=%23spark%20%23embedded',
    prepare: async (page) => {
      const box = await hydrated(page);
      await expect(page.getByTestId('results')).toBeVisible();
      await box.fill('hal');
      await expect(page.getByTestId('results')).toBeVisible();
      await expect(page.getByRole('listbox')).toHaveCount(0);
    },
  },
  {
    name: 'search.html with results and dropdown open',
    path: 'search.html?q=%23spark%20%23embedded',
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
  { name: 'crates/functional.html (README card + Sections open)', path: 'crates/functional.html', prepare: async (page) => { await page.locator('details[data-sections] summary').click(); } },
  { name: 'crates/hal/versions.html', path: 'crates/hal/versions.html' },
  { name: 'crates/functional/dependencies.html (virtual gnat)', path: 'crates/functional/dependencies.html' },
  { name: 'crates/xmlada/dependents.html (long lists)', path: 'crates/xmlada/dependents.html' },
  { name: 'crates/gnat_arm_elf.html (toolchain)', path: 'crates/gnat_arm_elf.html' },
  { name: 'crates/curl.html (system package)', path: 'crates/curl.html' },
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
        const base = st.base ?? SUB;
        const w = watch(page, base, st.path === 'no-such-page.html' ? [base + st.path] : []);
        if (th.init) await th.init(page);
        await page.goto(base + st.path, { waitUntil: 'networkidle' });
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
