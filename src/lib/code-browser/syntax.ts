// Lot G2a: syntax colouring of the file shown on the Code page. mount.ts imports this module on demand (when a file of a known language is
// shown): it is part of the Code page's JavaScript only (tools/lint-dist.mjs `no-shiki-runtime` refuses shiki on any other page). Shiki's
// fine-grained imports: `shiki/core`, the JavaScript regex engine (no WASM, no change to the CSP: it builds RegExp objects, no eval), one
// grammar per language (languages.ts). The colours are the theme's tokens: shiki's "css-variables" theme names a token kind
// (`var(--shiki-token-keyword)`), turned here into a class (`ct-keyword`) that the kit colours with `--code-token-keyword`
// (src/styles/tokens.css, src/styles/global.css "CodeBrowser"). The output is a list of (text, classes) runs cut from the file's own
// text: mount.ts builds <span class> elements and text nodes from it (no HTML parsing, no style attribute).
import { createCssVariablesTheme, createHighlighterCore, type HighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { LANGS } from './languages.ts';

/** The token kinds of shiki's css-variables theme that get a colour of their own (`--code-token-<kind>`); the rest is the text colour. */
export const TOKEN_KINDS = ['keyword', 'string', 'string-expression', 'comment', 'constant', 'function', 'parameter', 'punctuation', 'link'] as const;
const KIND = new RegExp(`^var\\(--shiki-token-(${TOKEN_KINDS.join('|')})\\)$`);

export interface Run { text: string; classes: string[] }

/** The classes of one token: its kind (`ct-keyword`) and its font style (shiki's bit flags: 1 italic, 2 bold, 4 underline). */
export function tokenClasses(color: string | undefined, fontStyle: number | undefined): string[] {
  const out: string[] = [];
  const m = color ? KIND.exec(color) : null;
  if (m) out.push(`ct-${m[1]}`);
  const fs = fontStyle ?? 0;
  if (fs > 0) {
    if (fs & 1) out.push('ct-italic');
    if (fs & 2) out.push('ct-bold');
    if (fs & 4) out.push('ct-underline');
  }
  return out;
}

const THEME = 'css-variables';
let core: Promise<HighlighterCore> | null = null;
const loaded = new Map<string, Promise<void>>();

function highlighter(): Promise<HighlighterCore> {
  if (!core) {
    const started = createHighlighterCore({
      themes: [createCssVariablesTheme({ name: THEME, variablePrefix: '--shiki-', fontStyle: true })],
      langs: [],
      engine: createJavaScriptRegexEngine(),
    });
    core = started;
    // a failed start is not kept: the next file tries again
    started.catch(() => { if (core === started) core = null; });
  }
  return core;
}

/**
 * The runs of `text` in the language `key` (a key of languages.ts). Rejects when the grammar or the engine cannot be loaded, or when the
 * tokens do not give back the text exactly (the caller then keeps the plain text and says so).
 */
export async function highlight(text: string, key: string): Promise<Run[]> {
  const lang = LANGS[key];
  if (!lang) throw new Error(`no grammar for ${key}`);
  const hl = await highlighter();
  let ready = loaded.get(lang.id);
  if (!ready) {
    const loading = lang.load().then((m) => hl.loadLanguage(...m.default));
    ready = loading;
    loaded.set(lang.id, loading);
    // a grammar that did not load (a chunk lost on the way) is asked again for the next file
    loading.catch(() => { if (loaded.get(lang.id) === loading) loaded.delete(lang.id); });
  }
  await ready;
  const { tokens } = hl.codeToTokens(text, { lang: lang.id, theme: THEME });
  const runs: Run[] = [];
  tokens.forEach((line, i) => {
    if (i > 0) runs.push({ text: '\n', classes: [] });
    for (const t of line) {
      const classes = tokenClasses(t.color, t.fontStyle);
      const prev = runs[runs.length - 1];
      // neighbours with the same classes make one run (fewer nodes); a line break stays a run of its own
      if (prev && prev.text !== '\n' && prev.classes.join(' ') === classes.join(' ')) prev.text += t.content;
      else runs.push({ text: t.content, classes });
    }
  });
  if (runs.map((r) => r.text).join('') !== text) throw new Error('the tokens do not give back the text');
  return runs;
}
