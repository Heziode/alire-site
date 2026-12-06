// D-J44: src/integrations/incremental-data.mjs marks modules as content data, which Astro leaves out of the incremental route
// hash: such a module reaches a restored page only through the pages' cacheKeys. The marked set must stay exactly the generated
// JSON data plus the README file list, and that list module must stay a bare glob.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import incrementalData, { CONTENT_DATA_META, DATA_ONLY_MODULE } from '../../src/integrations/incremental-data.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const PINNED = `// The README files of the data step (src/generated/readme/<crate>.json), loaded lazily: for pinnedReadme() (./readme.ts).
// A module of its own because its compiled code IS the list of files, which changes whenever a crate gains or loses a README:
// src/integrations/incremental-data.mjs marks it as content data like src/generated/*.json, so that list does not re-render
// every crate and release page (D-J44); the pages put the entry they read in their cacheKey. Nothing else belongs here: this module
// is in no hash, so logic or imports added to it would change pages silently (tests/unit/incremental-data.test.mts pins it).
export const README_DIR = '../generated/readme/';
export const readmeFiles = import.meta.glob('../generated/readme/*.json', { import: 'default' });`;

test('src/lib/readme-files.ts is exactly the pinned bare glob', () => {
  assert.equal(DATA_ONLY_MODULE, 'src/lib/readme-files.ts');
  assert.equal(readFileSync(join(root, DATA_ONLY_MODULE), 'utf8').trim(), PINNED,
    `${DATA_ONLY_MODULE} is marked as content data (src/integrations/incremental-data.mjs), so it is excluded from Astro's incremental ` +
    'route hash: any logic or import added there changes rendered pages without changing a hash or a cacheKey, and stale pages are ' +
    'restored. Keep it a bare glob; if it really must change, update the cacheKeys of the pages that use it AND this pinned copy, deliberately.');
});

/** The transform hook the integration registers, for a project at `projectRoot`. */
function transformOf(projectRoot: string) {
  let plugins: any[] = [];
  const hook = (incrementalData() as any).hooks['astro:config:setup'];
  hook({ config: { root: pathToFileURL(`${projectRoot}/`) }, updateConfig: (c: any) => { plugins = c.vite.plugins; } });
  assert.equal(plugins.length, 1);
  return (id: string) => plugins[0].transform('export default {}', id);
}

const walk = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])) : []);

test('incremental-data marks exactly src/generated/**/*.json and src/lib/readme-files.ts of this project', () => {
  const transform = transformOf(root);
  const marked = (id: string) => {
    const r = transform(id);
    if (r === undefined) return false;
    assert.deepEqual(r.meta, CONTENT_DATA_META);
    return true;
  };
  // every module of src/ (src/generated only exists after the data step)
  const all = walk(join(root, 'src'));
  assert.ok(all.includes(join(root, DATA_ONLY_MODULE)));
  const expected = all.filter((f) => (f.startsWith(join(root, 'src/generated/')) && f.endsWith('.json')) || f === join(root, DATA_ONLY_MODULE));
  assert.deepEqual(all.filter(marked), expected);
  for (const rel of ['src/generated/index.json', 'src/generated/readme/zzqa_alpha.json', 'src/generated/readme/zzqa_alpha.json?import']) {
    assert.ok(marked(`${root}/${rel}`), rel);
  }
  for (const id of [
    `${root}/src/generated/index.ts`, `${root}/src/generated/../pages/x.json`, `${root}/src/lib/readme-files.tsx`, `${root}/src/lib/readme.ts`,
    `${root}/src/lib/readme-files.ts.bak`, `${root}/src/pages/crates/[name].astro`, `${root}/src/layouts/Base.astro`,
    `${root}/node_modules/some-dep/src/generated/data.json`, `${root}/node_modules/some-dep/src/lib/readme-files.ts`,
    `/elsewhere/src/generated/index.json`, `/elsewhere/src/lib/readme-files.ts`, `\0virtual:src/generated/x.json`,
  ]) assert.equal(marked(id), false, id);
});
