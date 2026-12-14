// Lot B3-1: the manifest of the theme this build was made with (ALIRE_THEME, default 00-base), read from its theme.ts, so a spec can skip
// what the theme switches off (`test.skip(cond, 'theme: …')`, never a deleted or weakened test) and check the variant it renders.
// Top-level await: the package is ESM ("type": "module").
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ThemeManifest } from '../../src/lib/theme-schema.ts';

export const THEME = process.env.ALIRE_THEME || '00-base';
export const manifest: ThemeManifest = (await import(fileURLToPath(new URL(`../../src/themes/${THEME}/theme.ts`, import.meta.url)))).default;

/** True when the home page renders this block for the active theme (layout.home.sections, and optional.latestUpdates for latestUpdates). */
export const homeHas = (id: string): boolean => manifest.layout.home.sections.includes(id as never) && (id !== 'latestUpdates' || manifest.optional.latestUpdates);

/** True when the theme replaces the header wordmark with zones/Wordmark.astro (B2-5): the fold of the socle's wordmark is not rendered. */
export const themeWordmark = existsSync(fileURLToPath(new URL(`../../src/themes/${THEME}/zones/Wordmark.astro`, import.meta.url)));
