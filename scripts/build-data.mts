// Data pipeline: alire-index TOML -> src/generated/*.json + public/api/v1/** + public/badges/**.
// Astro pages import only src/generated JSON.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readIndex } from './lib/manifest.mts';
import { buildCrates } from './lib/model.mts';
import { crateFreshness, readIndexGit } from './lib/git.mts';
import { buildOutputs, toJson } from './lib/emit.mts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cloneDir = resolve(root, process.env.ALIRE_INDEX_DIR ?? '../.cache/alire-index');

const manifests = readIndex(join(cloneDir, 'index'));
const crates = buildCrates(manifests);

const git = readIndexGit(cloneDir);
const prefixOf = new Map(manifests.map((m) => [m.crate, m.prefix]));
for (const c of crates) {
  const f = crateFreshness(cloneDir, git, c.name, prefixOf.get(c.name)!);
  c.last_modified = f.last_modified;
  c.freshness = f.freshness;
}

const out = buildOutputs(crates, git);

const gen = join(root, 'src/generated');
for (const d of [gen, join(root, 'public/api'), join(root, 'public/badges')]) rmSync(d, { recursive: true, force: true });

function write(base: string, files: Map<string, string>) {
  for (const [rel, content] of files) {
    const p = join(base, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, content);
  }
}
write(join(root, 'public/api/v1'), out.api);
write(join(root, 'public/badges'), out.badges);
mkdirSync(gen, { recursive: true });
writeFileSync(join(gen, 'index.json'), toJson(out.indexJson));
writeFileSync(join(gen, 'stats.json'), toJson(out.statsJson));
writeFileSync(join(gen, 'crates.json'), toJson(crates));
console.log(`build-data: ${crates.length} crates, ${manifests.length} manifests, index ${git.commit.slice(0, 8)} (${git.branch})`);
