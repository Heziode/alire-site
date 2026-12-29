// Test infrastructure (run by `npm run test:e2e` via the pretest hook): builds a SECOND copy of the site into
// .fixture-build/dist whose config/tombstones.toml is tests/fixtures/tombstones.toml. The real index has no removed
// crate, so this is the only way to render and exercise real tombstone pages in a browser. Nothing here ships.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readIndex } from './lib/manifest.mts';
import { buildCrates } from './lib/model.mts';
import { README_LINK_ONLY_CRATE, FIXTURE_SITE_URL } from '../tests/fixtures/external/routes.mts';
import { writeCiFixture } from '../tests/fixtures/crates-ci/make.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, '.fixture-build');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of ['src', 'public', 'scripts', 'config', 'data', 'astro.config.mjs', 'package.json', 'tsconfig.json']) {
  cpSync(join(root, f), join(out, f), { recursive: true });
}
// build-docs.mts publishes raw docs only for URLs of the legacy inventory
mkdirSync(join(out, 'tests'), { recursive: true });
cpSync(join(root, 'tests/legacy-urls.txt'), join(out, 'tests/legacy-urls.txt'));
for (const f of ['.npmrc']) if (existsSync(join(root, f))) cpSync(join(root, f), join(out, f));
cpSync(join(root, 'tests/fixtures/tombstones.toml'), join(out, 'config/tombstones.toml'));
mkdirSync(join(out, 'tests/fixtures'), { recursive: true });
cpSync(join(root, 'tests/fixtures/external'), join(out, 'tests/fixtures/external'), { recursive: true });
cpSync(join(root, 'tests/fixtures/readme'), join(out, 'tests/fixtures/readme'), { recursive: true });
// public/api, public/badges and src/generated are outputs of the data step: regenerated inside the copy.
for (const d of ['public/api', 'public/badges', 'public/docs', 'src/generated']) rmSync(join(out, d), { recursive: true, force: true });

// node_modules is resolved from the parent directory (site/node_modules).
// External data comes from the fixture route table (hostile PR fields, look-alike download URLs), never the network.
// Crate-CI results: a synthetic tree (tests/fixtures/crates-ci/make.mjs) for three releases picked from whatever the live index holds
// (the first four crates, in name order, that have a release, then the next one with two releases): no live crate is named anywhere. The picks are written to
// .fixture-build/ci-fixture.json for tests/e2e/crate-ci.spec.ts.
const indexDir = resolve(root, process.env.ALIRE_INDEX_DIR ?? '../.cache/alire-index');
const withRelease = buildCrates(readIndex(join(indexDir, 'index'))).filter((c) => c.versions.length > 0);
if (withRelease.length < 4) throw new Error('crate-CI fixture: the index needs at least 4 crates with a release');
// README link-only override (takedown rule): the synthetic crate of the 'link_only_override' scenario (served a valid README by the
// fixture) is listed in the COPY's config/thresholds.toml; the data step must then show link-only pages for it.
const linkOnlyPick = README_LINK_ONLY_CRATE;
const thresholds = join(out, 'config/thresholds.toml');
const th = readFileSync(thresholds, 'utf8');
if (!/^readme_link_only = \[\]$/m.test(th)) throw new Error('README fixture: config/thresholds.toml has no empty readme_link_only line to replace');
writeFileSync(thresholds, th.replace(/^readme_link_only = \[\]$/m, `readme_link_only = [${JSON.stringify(linkOnlyPick)}]`));
const [recent, staleOnly, none, untestedOnly] = withRelease.slice(0, 4).map((c) => ({ name: c.name, version: c.versions[0].version }));
// grouped: the next crate with at least two releases (its previous release gets a result too: an earlier release with results)
const g2 = withRelease.slice(4).find((c) => c.versions.length >= 2);
if (!g2) throw new Error('crate-CI fixture: the index needs a fifth crate with at least two releases');
const grouped = { name: g2.name, version: g2.versions[0].version, older: g2.versions[1].version };
const ciDir = join(out, 'crates-ci');
const { snapshotAt } = writeCiFixture(ciDir, { recent, staleOnly, none, untestedOnly, grouped });
writeFileSync(join(out, 'ci-fixture.json'), JSON.stringify({ recent, staleOnly, none, untestedOnly, grouped, snapshotAt }) + '\n');
// CRATE_CI_SYNC=success: the synthetic tree stands for a tree this build synced (the fixture writes it whole, marker last).
const env = { ...process.env, ALIRE_CRATES_CI_DIR: ciDir, CRATE_CI_SYNC: 'success', SITE_URL: FIXTURE_SITE_URL, ALIRE_FETCH_FIXTURE: 'tests/fixtures/external/routes.mts', ALIRE_INDEX_DIR: resolve(root, process.env.ALIRE_INDEX_DIR ?? '../.cache/alire-index'), ALIRE_DOCS_DIR: resolve(root, process.env.ALIRE_DOCS_DIR ?? '../.cache/alire-docs') };
execFileSync('npm', ['run', 'build'], { cwd: out, env, stdio: ['ignore', 'ignore', 'inherit'] });
console.log(`[build-fixture] ${join(out, 'dist')} built with fixture tombstones`);
