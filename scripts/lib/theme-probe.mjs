// The template the incremental gate edits for its facts scenario (scripts/check-incremental.mjs, scenario e). The socle's crate facts are
// src/components/crate/FactsCard.astro; a theme that renders its own facts names its template in theme.ts (`probe: { facts }`, the
// manifest field documented in docs/themes.md). Read from the selected theme (ALIRE_THEME, default 00-base) in a child Node process, so
// the TypeScript manifest is loaded the way astro.config.mjs loads it (type stripping, no bundler).
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_FACTS_PROBE = 'src/components/crate/FactsCard.astro';

/** The repository-relative template the facts scenario edits for `themeId` in the tree `root`. Throws when the theme names a template
 * that is not a file of the tree. */
export function factsProbe(root, themeId = '00-base') {
  const manifest = join(root, 'src/themes', themeId, 'theme.ts');
  if (!existsSync(manifest)) return DEFAULT_FACTS_PROBE; // no theme directory: the socle (astro.config.mjs fails such a build)
  const code = `const m = (await import(${JSON.stringify(pathToFileURL(manifest).href)})).default; process.stdout.write(JSON.stringify(m.probe?.facts ?? null));`;
  const facts = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { cwd: root, encoding: 'utf8' }));
  if (facts === null) return DEFAULT_FACTS_PROBE;
  if (!existsSync(join(root, facts))) throw new Error(`theme ${themeId}: probe.facts ${facts} is not a file of the tree`);
  return facts;
}
