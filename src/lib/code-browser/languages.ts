// Lot G2a: which files of the Code page are coloured, and in which grammar. No shiki import here (mount.ts imports this module statically;
// the highlighter, syntax.ts, is imported on demand): each grammar is a dynamic import(), a chunk of its own, fetched the first time a
// file of its language is opened.
import type { LanguageRegistration } from 'shiki/core';

/** Files above either bound are shown as plain text (with a note): colouring them would hold the page for too long. */
export const MAX_HIGHLIGHT_BYTES = 256 * 1024;
export const MAX_HIGHLIGHT_LINES = 5000;

export interface Lang { id: string; label: string; load: () => Promise<{ default: LanguageRegistration[] }> }
const ADA: Lang = { id: 'ada', label: 'Ada', load: () => import('shiki/langs/ada.mjs') };
export const LANGS: Record<string, Lang> = {
  ada: ADA,
  // no GPR grammar in shiki: a project file is close enough to Ada (same comments, strings, keywords `project`, `is`, `end`, `for`, `use`)
  gpr: { id: 'ada', label: 'GPR (Ada grammar)', load: ADA.load },
  toml: { id: 'toml', label: 'TOML', load: () => import('shiki/langs/toml.mjs') },
  markdown: { id: 'markdown', label: 'Markdown', load: () => import('shiki/langs/markdown.mjs') },
  c: { id: 'c', label: 'C', load: () => import('shiki/langs/c.mjs') },
  cpp: { id: 'cpp', label: 'C++', load: () => import('shiki/langs/cpp.mjs') },
  python: { id: 'python', label: 'Python', load: () => import('shiki/langs/python.mjs') },
  shell: { id: 'shellscript', label: 'Shell', load: () => import('shiki/langs/shellscript.mjs') },
  json: { id: 'json', label: 'JSON', load: () => import('shiki/langs/json.mjs') },
  yaml: { id: 'yaml', label: 'YAML', load: () => import('shiki/langs/yaml.mjs') },
  makefile: { id: 'make', label: 'Makefile', load: () => import('shiki/langs/make.mjs') },
};
const BY_EXT: Record<string, string> = {
  ads: 'ada', adb: 'ada', ada: 'ada', gpr: 'gpr', toml: 'toml', md: 'markdown', markdown: 'markdown',
  c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', hh: 'cpp', hxx: 'cpp', py: 'python',
  sh: 'shell', bash: 'shell', json: 'json', yaml: 'yaml', yml: 'yaml', mk: 'makefile',
};
const BY_NAME: Record<string, string> = { makefile: 'makefile', gnumakefile: 'makefile' };

/** The language of a file from its name (`src/hal.ads` → Ada, `Makefile` → Makefile), or null: shown as plain text. */
export function languageOf(fileName: string): { key: string; label: string } | null {
  const base = fileName.slice(fileName.lastIndexOf('/') + 1).toLowerCase();
  const dot = base.lastIndexOf('.');
  const key = BY_NAME[base] ?? (dot > 0 ? BY_EXT[base.slice(dot + 1)] : undefined);
  if (key === undefined) return null;
  return { key, label: LANGS[key]!.label };
}
