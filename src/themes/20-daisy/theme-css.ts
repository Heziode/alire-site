// Theme 20 · daisyUI lab: turn a light theme and a dark theme into the CSS of the page. Shared by the lab (a <style> it injects, live)
// and bake.mjs (baked.css, the production build). The selectors are the socle's light/dark switch (assets/theme-init.js sets
// <html data-theme="light|dark">; without JS, prefers-color-scheme decides), so the socle's toggle keeps working unchanged.
import { CODE_TOKEN_DEFAULTS, resolvedVars, themeByName, type ThemeDef, type Vars } from './themes.ts';

export interface ThemeChoice {
  /** Theme names (themes.ts). */
  light: string;
  dark: string;
  /** The lab's edits, per mode, on top of the chosen theme. */
  overrides?: { light?: Vars; dark?: Vars; both?: Vars };
}

const block = (sel: string, scheme: string, vars: Vars, indent = '') =>
  `${indent}${sel} {\n${indent}  color-scheme: ${scheme};\n${Object.entries(vars).map(([k, v]) => `${indent}  ${k}: ${v};`).join('\n')}\n${indent}}`;

function pick(name: string, fallback: string): ThemeDef {
  return themeByName(name) ?? themeByName(fallback)!;
}

/** The variables of each mode, after the overrides. */
export function modeVars(choice: ThemeChoice): { light: Vars; dark: Vars; lightDef: ThemeDef; darkDef: ThemeDef } {
  const lightDef = pick(choice.light, 'light');
  const darkDef = pick(choice.dark, 'dark');
  const o = choice.overrides ?? {};
  return {
    lightDef,
    darkDef,
    // S4-2: the code token defaults of the mode, overridden by any --code-token-* the theme declares, then the lab's edits
    light: { ...CODE_TOKEN_DEFAULTS.light, ...resolvedVars(lightDef, { ...o.both, ...o.light }) },
    dark: { ...CODE_TOKEN_DEFAULTS.dark, ...resolvedVars(darkDef, { ...o.both, ...o.dark }) },
  };
}

/** The CSS: light on :root and [data-theme=light], dark on [data-theme=dark] and on a no-JS page whose system prefers dark. */
export function themeCss(choice: ThemeChoice): string {
  const { light, dark, lightDef, darkDef } = modeVars(choice);
  return [
    `/* light: ${lightDef.name} · dark: ${darkDef.name} */`,
    block(':root, :root[data-theme="light"]', lightDef.scheme, light),
    block(':root[data-theme="dark"]', darkDef.scheme, dark),
    `@media (prefers-color-scheme: dark) {\n${block(':root:not([data-theme])', darkDef.scheme, dark, '  ')}\n}`,
  ].join('\n');
}

/** The same choice as daisyUI theme blocks (`@plugin "daisyui/theme"`), for export to another daisyUI project. */
export function daisyPluginCss(choice: ThemeChoice, names = { light: 'alire', dark: 'alire-dark' }): string {
  const { light, dark, lightDef, darkDef } = modeVars(choice);
  const one = (name: string, def: ThemeDef, vars: Vars, isDefault: boolean) => [
    '@plugin "daisyui/theme" {',
    `  name: "${name}";`,
    `  default: ${isDefault};`,
    `  prefersdark: ${!isDefault};`,
    `  color-scheme: ${def.scheme};`,
    ...Object.entries(vars).map(([k, v]) => `  ${k}: ${v};`),
    '}',
  ].join('\n');
  return `${one(names.light, lightDef, light, true)}\n\n${one(names.dark, darkDef, dark, false)}\n`;
}
