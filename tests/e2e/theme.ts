// Lot B3-1: the manifest of the theme this build was made with (ALIRE_THEME, default 00-base), read from its theme.ts, so a spec can skip
// what the theme switches off (`test.skip(cond, 'theme: …')`, never a deleted or weakened test) and check the variant it renders.
// Top-level await: the package is ESM ("type": "module").
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import type { ThemeManifest } from '../../src/lib/theme-schema.ts';

export const THEME = process.env.ALIRE_THEME || '00-base';
export const manifest: ThemeManifest = (await import(fileURLToPath(new URL(`../../src/themes/${THEME}/theme.ts`, import.meta.url)))).default;

/** True when the home page renders this block for the active theme (layout.home.sections, and optional.latestUpdates for latestUpdates). */
export const homeHas = (id: string): boolean => manifest.layout.home.sections.includes(id as never) && (id !== 'latestUpdates' || manifest.optional.latestUpdates);

/** True when the theme replaces the header wordmark with zones/Wordmark.astro (B2-5): the fold of the socle's wordmark is not rendered. */
export const themeWordmark = existsSync(fileURLToPath(new URL(`../../src/themes/${THEME}/zones/Wordmark.astro`, import.meta.url)));

/** A custom property of the page as the browser resolves it on :root ('' when no tokens.css declares it). Tests read the tokens this
 *  way, never the theme id: the same spec then holds for any theme that sets the token. */
export const resolvedToken = (page: Page, name: string): Promise<string> =>
  page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);

/** The line a `--rule-*` token gives (B3-4): the width and the style the browser computes; without the token, the socle's default
 *  (`var(--border-w, 1px) solid`). */
export async function resolvedRule(page: Page, token: '--rule-header' | '--rule-footer'): Promise<{ width: string; style: string }> {
  const v = await resolvedToken(page, token);
  const bw = (await resolvedToken(page, '--border-w')) || '1px';
  if (!v) return { width: bw, style: 'solid' };
  return {
    width: v.match(/\d+(?:\.\d+)?px/)?.[0] ?? bw,
    style: v.match(/\b(none|hidden|dotted|dashed|solid|double|groove|ridge|inset|outset)\b/)?.[1] ?? 'solid',
  };
}

/** The border width of the socle's blocks (--border-w), as resolved; 1px without the token. */
export const borderWidth = async (page: Page): Promise<string> => (await resolvedToken(page, '--border-w')) || '1px';
