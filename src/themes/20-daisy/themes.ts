// Theme 20 · daisyUI lab: the theme registry. Two sources:
//   1. daisyUI's built-in themes (node_modules/daisyui/theme/object.js, 35 themes), read as they are;
//   2. the Alire themes ported from the theme vote, one file per family in alire/ (light + dark entries, and alire/<family>.css for the
//      effects daisy variables cannot express).
// A theme is a flat map of CSS custom properties: daisyUI's own (--color-*, --radius-*, --size-*, --border, --depth, --noise) plus
// the lab's extensions (--dz-*: fonts, heading weight, shadows), which the socle tokens and the theme's pages read (tokens.css).
// Pure data, no DOM: imported by the lab (browser), the pages (build) and bake.mjs (node, type stripping).
import daisyBuiltins from 'daisyui/theme/object.js';
import catalogue from './alire/02-catalogue.ts';
import halftone from './alire/03-halftone.ts';
import synthese from './alire/04-synthese.ts';
import brutalisme from './alire/05-brutalisme.ts';
import arrondi from './alire/06-arrondi.ts';
import retro from './alire/07-retro.ts';
import cartographie from './alire/09-cartographie.ts';
import manuel from './alire/10-manuel.ts';

export type Vars = Record<string, string>;

export interface ThemeDef {
  /** Unique id (data in the lab and in config.ts). Built-ins keep daisyUI's name; Alire themes are `alire-<slug>[-dark]`. */
  name: string;
  /** Shown in the lab. */
  label: string;
  /** `daisy` (built-in) or `alire` (ported from the theme vote). */
  source: 'daisy' | 'alire';
  scheme: 'light' | 'dark';
  /** The other half of the pair (Alire themes): the lab pairs them when "pair" is on. */
  pair?: string;
  /** Optional extra CSS of the family, scoped by `html[data-skin="<skin>"]` in alire/<family>.css. */
  skin?: string;
  vars: Vars;
}

/** The lab's extension variables and their default (what a daisyUI built-in theme gets). */
export const DZ_DEFAULTS: Vars = {
  '--dz-font-sans': '"Schibsted Grotesk", ui-sans-serif, system-ui, sans-serif',
  '--dz-font-heading': '"Schibsted Grotesk", ui-sans-serif, system-ui, sans-serif',
  '--dz-font-mono': '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  '--dz-heading-weight': '800',
  '--dz-heading-tracking': '-0.025em',
  '--dz-heading-case': 'none',
  '--dz-font-scale': '1',
  /** Cards and panels at rest. */
  '--dz-shadow': 'none',
  /** What can be pressed (buttons, link cards) on hover. */
  '--dz-shadow-press': 'none',
  '--dz-measure': '75ch',
};

/** Every daisyUI variable a complete theme declares (daisyUI rule: a custom theme sets all of them). */
export const DAISY_KEYS = [
  '--color-base-100', '--color-base-200', '--color-base-300', '--color-base-content',
  '--color-primary', '--color-primary-content', '--color-secondary', '--color-secondary-content',
  '--color-accent', '--color-accent-content', '--color-neutral', '--color-neutral-content',
  '--color-info', '--color-info-content', '--color-success', '--color-success-content',
  '--color-warning', '--color-warning-content', '--color-error', '--color-error-content',
  '--radius-selector', '--radius-field', '--radius-box', '--size-selector', '--size-field', '--border', '--depth', '--noise',
] as const;

const builtins: ThemeDef[] = Object.entries(daisyBuiltins as Record<string, Vars>)
  .map(([name, raw]) => {
    const { 'color-scheme': scheme, ...vars } = raw;
    return { name, label: name[0].toUpperCase() + name.slice(1), source: 'daisy' as const, scheme: scheme === 'dark' ? 'dark' as const : 'light' as const, vars };
  })
  .sort((a, b) => a.name.localeCompare(b.name));

export const ALIRE_THEMES: ThemeDef[] = [...brutalisme, ...catalogue, ...halftone, ...synthese, ...arrondi, ...retro, ...cartographie, ...manuel];
export const THEMES: ThemeDef[] = [...ALIRE_THEMES, ...builtins];
export const themeByName = (name: string): ThemeDef | undefined => THEMES.find((t) => t.name === name);

/** The full variable map of a theme: the lab defaults, the theme's values, then the lab's own edits. `--dz-rule` (the colour of
 * rules and frames) defaults to base-300 so a daisyUI built-in keeps its own look. */
export function resolvedVars(def: ThemeDef, overrides: Vars = {}): Vars {
  return { ...DZ_DEFAULTS, '--dz-rule': 'var(--color-base-300)', ...def.vars, ...overrides };
}
