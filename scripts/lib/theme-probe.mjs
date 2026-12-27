// The template the incremental gate edits for its facts scenario (scripts/check-incremental.mjs, scenario e). The socle's crate facts are
// src/components/crate/FactsCard.astro; a theme that renders its own facts names its template in theme.ts (`probe: { facts }`, the
// manifest field documented in docs/themes.md). Read from the selected theme (ALIRE_THEME, default 00-base) in a child Node process, so
// the TypeScript manifest is loaded the way astro.config.mjs loads it (type stripping, no bundler).
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEFAULT_FAMILY, familyId } from './theme-env.mjs';

export const DEFAULT_FACTS_PROBE = 'src/components/crate/FactsCard.astro';

/** The repository-relative template the facts scenario edits for `themeId` in the tree `root`. Throws when the theme names a template
 * that is not a file of the tree. */
export function factsProbe(root, themeId = '00-base') {
  const manifest = join(root, 'src/themes', themeId, 'theme.ts');
  if (!existsSync(manifest)) return DEFAULT_FACTS_PROBE; // no theme directory: the socle (astro.config.mjs fails such a build)
  // Theme 20 with a production family (ALIRE_FAMILY, docs/themes.md): the manifest names the default family's facts template; the selected
  // family renders its own alire/<NN>/Facts.astro when it has one, else the socle's FactsCard (the family's facts are what its pages render).
  if (themeId === '20-daisy' && familyId(process.env) !== DEFAULT_FAMILY) {
    const own = `src/themes/20-daisy/alire/${familyId(process.env)}/Facts.astro`;
    return existsSync(join(root, own)) ? own : DEFAULT_FACTS_PROBE;
  }
  const code = `const m = (await import(${JSON.stringify(pathToFileURL(manifest).href)})).default; process.stdout.write(JSON.stringify(m.probe?.facts ?? null));`;
  const facts = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { cwd: root, encoding: 'utf8' }));
  if (facts === null) return DEFAULT_FACTS_PROBE;
  if (!existsSync(join(root, facts))) throw new Error(`theme ${themeId}: probe.facts ${facts} is not a file of the tree`);
  return facts;
}
