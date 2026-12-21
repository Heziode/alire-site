// Theme 20 · daisyUI lab: the theme registry. Two sources:
//   1. daisyUI's built-in themes (node_modules/daisyui/theme/object.js, 35 themes), read as they are;
//   2. the Alire themes ported from the theme vote (05 Brutalisme and the seven the owner kept), one light and one dark entry each.
// A theme is a flat map of CSS custom properties: daisyUI's own (--color-*, --radius-*, --size-*, --border, --depth, --noise) plus
// the lab's extensions (--dz-*: fonts, heading weight, shadows), which the socle tokens and the theme's pages read (tokens.css).
// Pure data, no DOM: imported by the lab (browser), the pages (build) and bake.mjs (node, type stripping).
import daisyBuiltins from 'daisyui/theme/object.js';
import { PORTED } from './themes-ported.ts';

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
  /** Optional extra CSS of the family, scoped by `html[data-skin="<skin>"]` in skins.css (halftone dots, hard shadows…). */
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

// ---- Alire themes (ported from src/themes/NN-*/tokens.css of each theme branch). ----

/** 05 · Brutalisme: square corners, 3 px rules in ink, Archivo 900, one blue, the hard offset shadow of what can be pressed. */
const brutalisme: ThemeDef[] = [
  {
    name: 'alire-brutalisme', label: 'Brutalisme', source: 'alire', scheme: 'light', pair: 'alire-brutalisme-dark', skin: 'brutalisme',
    vars: {
      '--color-base-100': '#F3EEE4', '--color-base-200': '#FFFCF5', '--color-base-300': '#E8E0D0', '--color-base-content': '#15120E',
      '--color-primary': '#1F5ACC', '--color-primary-content': '#FFFFFF',
      '--color-secondary': '#15120E', '--color-secondary-content': '#F3EEE4',
      '--color-accent': '#FFD23F', '--color-accent-content': '#15120E',
      '--color-neutral': '#15120E', '--color-neutral-content': '#F3EEE4',
      '--color-info': '#1F5ACC', '--color-info-content': '#FFFFFF',
      '--color-success': '#1A6B3A', '--color-success-content': '#FFFFFF',
      '--color-warning': '#8A4B00', '--color-warning-content': '#FFFFFF',
      '--color-error': '#B42318', '--color-error-content': '#FFFFFF',
      '--radius-selector': '0rem', '--radius-field': '0rem', '--radius-box': '0rem',
      '--size-selector': '0.25rem', '--size-field': '0.28125rem', '--border': '3px', '--depth': '0', '--noise': '0',
      '--dz-font-sans': '"Archivo", ui-sans-serif, "Helvetica Neue", Arial, sans-serif',
      '--dz-font-heading': '"Archivo", ui-sans-serif, "Helvetica Neue", Arial, sans-serif',
      '--dz-font-mono': '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
      '--dz-heading-weight': '900', '--dz-heading-tracking': '-0.02em',
      '--dz-rule': '#15120E',
      '--dz-shadow': 'none', '--dz-shadow-press': '6px 6px 0 #15120E', '--dz-measure': '72ch',
    },
  },
  {
    name: 'alire-brutalisme-dark', label: 'Brutalisme (dark)', source: 'alire', scheme: 'dark', pair: 'alire-brutalisme', skin: 'brutalisme',
    vars: {
      '--color-base-100': '#16130F', '--color-base-200': '#201C17', '--color-base-300': '#3D352B', '--color-base-content': '#F3EDE2',
      '--color-primary': '#8DB1FF', '--color-primary-content': '#12100C',
      '--color-secondary': '#F3EDE2', '--color-secondary-content': '#16130F',
      '--color-accent': '#FFD23F', '--color-accent-content': '#16130F',
      '--color-neutral': '#3D352B', '--color-neutral-content': '#F3EDE2',
      '--color-info': '#8DB1FF', '--color-info-content': '#12100C',
      '--color-success': '#7FD69A', '--color-success-content': '#12100C',
      '--color-warning': '#F2B45A', '--color-warning-content': '#12100C',
      '--color-error': '#FF8A80', '--color-error-content': '#12100C',
      '--radius-selector': '0rem', '--radius-field': '0rem', '--radius-box': '0rem',
      '--size-selector': '0.25rem', '--size-field': '0.28125rem', '--border': '3px', '--depth': '0', '--noise': '0',
      '--dz-font-sans': '"Archivo", ui-sans-serif, "Helvetica Neue", Arial, sans-serif',
      '--dz-font-heading': '"Archivo", ui-sans-serif, "Helvetica Neue", Arial, sans-serif',
      '--dz-font-mono': '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
      '--dz-heading-weight': '900', '--dz-heading-tracking': '-0.02em',
      '--dz-rule': '#D8CFBF',
      '--dz-shadow': 'none', '--dz-shadow-press': '6px 6px 0 #7D7466', '--dz-measure': '72ch',
    },
  },
];

export const ALIRE_THEMES: ThemeDef[] = [...brutalisme, ...PORTED];
export const THEMES: ThemeDef[] = [...ALIRE_THEMES, ...builtins];
export const themeByName = (name: string): ThemeDef | undefined => THEMES.find((t) => t.name === name);

/** The full variable map of a theme: the lab defaults, the theme's values, then the lab's own edits. `--dz-rule` (the colour of
 * rules and frames) defaults to base-300 so a daisyUI built-in keeps its own look. */
export function resolvedVars(def: ThemeDef, overrides: Vars = {}): Vars {
  return { ...DZ_DEFAULTS, '--dz-rule': 'var(--color-base-300)', ...def.vars, ...overrides };
}
