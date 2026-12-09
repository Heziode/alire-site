// Workflow contract (criteria 4, 7, 9 in part): permissions per job, cron strings, SHA-pinned actions, `if: failure()` on
// alert, no secrets, no forbidden triggers. actionlint runs when installed; the structural checks always run.
// No YAML dependency: the workflows are written in a regular two-space layout and parsed textually.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../../../.github/workflows/', import.meta.url));
const read = (f: string) => readFileSync(join(dir, f), 'utf8');
const all = readdirSync(dir).filter((f) => f.endsWith('.yml')).sort();

/** job name -> its text block (lines indented 4+ under `  name:`). */
function jobs(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l === 'jobs:');
  assert.ok(start >= 0, 'jobs: present');
  let cur: string | null = null;
  for (const l of lines.slice(start + 1)) {
    const m = /^  ([\w-]+):\s*$/.exec(l);
    if (m) { cur = m[1]; out[cur] = ''; } else if (cur) out[cur] += `${l}\n`;
  }
  return out;
}

/** `permissions: {}` -> {}; block form -> map; absent -> null. Only the job's own (4-space) permissions key. */
function perms(block: string): Record<string, string> | null {
  const lines = block.split('\n');
  const i = lines.findIndex((l) => /^    permissions:/.test(l));
  if (i < 0) return null;
  if (/^    permissions:\s*\{\}\s*$/.test(lines[i])) return {};
  const out: Record<string, string> = {};
  for (const l of lines.slice(i + 1)) {
    const m = /^      ([\w-]+):\s*(\w+)\s*$/.exec(l);
    if (!m) break;
    out[m[1]] = m[2];
  }
  return out;
}

const topPerms = (text: string) => /^permissions:\s*\{\}\s*$/m.test(text);

test('actionlint passes on every workflow (when installed)', (t) => {
  const r = spawnSync('actionlint', [...all.map((f) => join(dir, f))], { encoding: 'utf8' });
  if (r.error && (r.error as NodeJS.ErrnoException).code === 'ENOENT') { t.skip('actionlint not installed; structural checks below still run'); return; }
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('every workflow has top-level permissions: {} (criterion 7)', () => {
  for (const f of all) assert.ok(topPerms(read(f)), f);
});

test('every `uses:` is pinned to a 40-hex commit SHA with a version comment (criterion 9, R17)', () => {
  let n = 0;
  for (const f of all) {
    for (const l of read(f).split('\n')) {
      const m = /^\s*(?:-\s*)?uses:\s*(\S+)(.*)$/.exec(l);
      if (!m) continue;
      n++;
      assert.match(m[1], /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/, `${f}: ${l.trim()}`);
      assert.match(m[2], /#\s*v\d/, `${f}: version comment on ${l.trim()}`);
    }
  }
  assert.ok(n >= 20, `checked ${n} uses`);
});

test('no secrets, no forbidden triggers anywhere (criteria 7, 9)', () => {
  for (const f of all) {
    const t = read(f);
    assert.ok(!/\bsecrets\./.test(t), `${f}: secrets.*`);
    assert.ok(!/pull_request_target|workflow_run|issue_comment/.test(t), `${f}: forbidden trigger`);
  }
});

test('build.yml: triggers, per-job permissions (doc 11:238-257), alert is `if: failure()`', () => {
  const t = read('build.yml');
  assert.match(t, /^\s+- cron: "17 \*\/3 \* \* \*"$/m);
  assert.match(t, /^  workflow_dispatch:$/m);
  assert.match(t, /^  push:\n    branches: \[main\]$/m);
  const j = jobs(t);
  assert.deepEqual(Object.keys(j), ['fetch', 'build', 'deploy', 'snapshot', 'report', 'alert']);
  assert.deepEqual(perms(j.fetch), {});
  assert.deepEqual(perms(j.build), { contents: 'read' });
  assert.deepEqual(perms(j.deploy), { pages: 'write', 'id-token': 'write' });
  assert.deepEqual(perms(j.snapshot), { contents: 'write' });
  assert.deepEqual(perms(j.alert), { issues: 'write' });
  assert.deepEqual(perms(j.report), { issues: 'write' });
  assert.match(j.alert, /^    if: failure\(\)$/m);
  assert.match(j.alert, /scripts\/ops\/alert\.mjs build-failing/);
  assert.match(j.deploy, /environment:\n      name: github-pages/);
  assert.match(j.deploy, /actions\/deploy-pages@/);
  assert.match(j.build, /npm run lint:dist/);
  assert.match(j.build, /scripts\/ops\/size-budget\.mjs dist/);
  assert.match(j.build, /npm run test:unit/);
  assert.match(j.alert, /needs: \[fetch, build, deploy, snapshot, report\]/);
  assert.match(j.build, /src\/generated\/degraded\.json/);
  assert.match(j.snapshot, /github-actions\[bot\]/);
  // F2: build must refuse while an incident is active, at plan time and again right before deploying
  assert.match(j.fetch, /--incident work\/incident\.json/);
  assert.match(j.fetch, /blocked: \$\{\{ steps\.plan\.outputs\.blocked \}\}/);
  assert.match(j.fetch, /if: steps\.plan\.outputs\.deploy != 'true' && steps\.plan\.outputs\.blocked != 'true'/);
  assert.match(j.build, /if: needs\.fetch\.outputs\.deploy == 'true'/);
  assert.ok(j.deploy.indexOf('incident-gate.mjs') > 0 && j.deploy.indexOf('incident-gate.mjs') < j.deploy.indexOf('actions/deploy-pages@'), 'gate runs before deploy-pages');
  // F3: last-good caches of the generator's external inputs persist across runs (SHA-pinned actions/cache)
  assert.match(j.build, /actions\/cache@[0-9a-f]{40} # v4/);
  assert.match(j.build, /\.cache\/external/);
  assert.match(j.build, /\.cache\/alire-docs/);
  assert.ok(j.build.indexOf('actions/cache@') < j.build.indexOf('npm run build'), 'cache restored before the build');
  assert.ok(!/TODO-integration/.test(j.build), 'no integration TODO left in the build job');
  assert.match(j.build, /run: scripts\/sync-docs\.sh \.\.\/\.cache\/alire-docs/);
  assert.ok(j.build.indexOf('scripts/sync-docs.sh') < j.build.indexOf('npm run build'), 'docs synced before the build');
  assert.match(j.build, /name: degraded/);
  assert.match(j.report, /alert\.mjs degraded work\/degraded\/degraded\.json/);
  assert.match(j.snapshot, /git push origin data/);
});

test('build.yml D-J44 incremental build: the Astro cache dir lives under ALIRE_CACHE_ROOT, is restored before the build; ci.yml builds clean', () => {
  const j = jobs(read('build.yml'));
  // the key and the restore prefix carry the cache format version (v1: marker + manifest), so an older format is never restored
  assert.match(j.build, /path: \$\{\{ env\.ALIRE_CACHE_ROOT \}\}\/astro\n          key: astro-v2-\$\{\{ github\.run_id \}\}\n          restore-keys: \|\n            astro-v2-\n/);
  assert.match(j.build, /- run: npm run build\n        env:\n(?:          .+\n)*          ALIRE_ASTRO_CACHE_DIR: \$\{\{ env\.ALIRE_CACHE_ROOT \}\}\/astro\n/);
  assert.ok(j.build.indexOf('key: astro-v2-') < j.build.indexOf('- run: npm run build'), 'cache restored before the build');
  // actions/cache rejects '.' and '..' path segments (e33d981): every cached path is under the absolute ALIRE_CACHE_ROOT
  for (const m of j.build.matchAll(/^\s+(?:path: )?(\$\{\{ env\.ALIRE_CACHE_ROOT \}\}\S*)$/gm)) assert.ok(!/(^|\/)\.\.?(\/|$)/.test(m[1].replace('${{ env.ALIRE_CACHE_ROOT }}', '')), m[1]);
  assert.ok(!/ALIRE_ASTRO_CACHE_DIR|actions\/cache@/.test(read('ci.yml')), 'ci.yml: no restored Astro cache, a clean full build');
});

test('F1: every job that runs node tools/, node scripts/ or npm run has `npm ci` in an EARLIER step (dependencies installed)', () => {
  let checked = 0;
  for (const f of all.filter((x) => x !== 'ci.yml')) {
    for (const [name, block] of Object.entries(jobs(read(f)))) {
      const lines = block.split('\n');
      const install = lines.findIndex((l) => /^\s+- run: npm ci\b/.test(l) || /^\s+run: npm ci\b/.test(l));
      lines.forEach((l, i) => {
        if (/\b(?:node\s+(?:tools|scripts)\/|npm run )/.test(l) && !/^\s*#/.test(l)) {
          checked++;
          assert.ok(install >= 0 && install < i, `${f}:${name}: "${l.trim()}" runs before any npm ci`);
        }
      });
    }
  }
  assert.ok(checked >= 15, `checked ${checked} node invocations`);
});

test('every job declares permissions (none inherits a default token)', () => {
  for (const f of all.filter((x) => x !== 'ci.yml')) for (const [name, block] of Object.entries(jobs(read(f)))) assert.notEqual(perms(block), null, `${f}:${name}`);
});

test('watchdog.yml: hourly cron and least-privilege permissions (doc 11:258-272)', () => {
  const t = read('watchdog.yml');
  assert.match(t, /^\s+- cron: "7 \* \* \* \*"$/m);
  const j = jobs(t);
  assert.deepEqual(Object.keys(j), ['watch']);
  assert.deepEqual(perms(j.watch), { issues: 'write', actions: 'write', contents: 'read' });
  assert.match(j.watch, /scripts\/ops\/watchdog\.mjs/);
});

test('deploy-incident.yml: manual only; publish needs pages perms only in the deploy job; restore is ACK-gated', () => {
  const t = read('deploy-incident.yml');
  assert.match(t, /^on:\n  workflow_dispatch:/m);
  assert.ok(!/^\s+(schedule|push|pull_request):/m.test(t));
  const j = jobs(t);
  assert.deepEqual(Object.keys(j), ['mark', 'assemble', 'deploy', 'restore']);
  assert.deepEqual(perms(j.mark), { contents: 'write' });
  assert.match(j.assemble, /needs: mark/);
  assert.deepEqual(perms(j.assemble), { contents: 'read' });
  assert.deepEqual(perms(j.deploy), { pages: 'write', 'id-token': 'write' });
  assert.deepEqual(perms(j.restore), { issues: 'read', actions: 'write', contents: 'write' });
  assert.match(j.assemble, /scripts\/ops\/build-incident\.mjs/);
  // R2-P1: one script reads the active flag, checks issue == flag.issue and the ACK, and clears by compare-and-swap;
  // the build is dispatched only after it. No unconditional flag write remains in the restore job.
  const at = (k: string) => j.restore.indexOf(k);
  assert.match(j.restore, /run: node scripts\/ops\/incident-restore\.mjs --issue "\$ISSUE" --actor "\$ACTOR"/);
  assert.ok(at('incident-restore.mjs') > 0 && at('incident-restore.mjs') < at('gh workflow run build.yml'));
  assert.ok(!/incident-flag\.mjs clear|commit-to-data\.sh|ack\.mjs/.test(j.restore), 'no restore path bypasses the active-flag check');
  assert.ok(!/persist-credentials:\s*false/.test(j.restore), 'restore pushes to data: checkout keeps credentials');
  assert.match(j.mark, /incident-flag\.mjs set/);
  assert.match(j.mark, /commit-to-data\.sh/);
  // user-controlled inputs reach shell only through env, never interpolated into `run:`
  for (const [name, block] of Object.entries(j)) for (const l of block.split('\n')) if (/^\s+run:/.test(l) || /^\s{10,}\S/.test(l)) assert.ok(!/\$\{\{\s*inputs\./.test(l) || /^\s+(SINCE|ISSUE|ACTOR|REPO):/.test(l), `${name}: ${l.trim()}`);
});

test('build: the generator gets the workflow GITHUB_TOKEN as GH_TOKEN (read-only job token, never a secret), and only on the build step', () => {
  const j = jobs(read('build.yml'));
  const step = /- run: npm run build\n        env:\n          GH_TOKEN: \$\{\{ github\.token \}\}\n/;
  assert.match(j.build, step, 'npm run build carries GH_TOKEN: ${{ github.token }}');
  assert.deepEqual(perms(j.build), { contents: 'read' }, 'the token stays read-only');
  for (const [name, block] of Object.entries(j)) if (name !== 'build') assert.ok(!/GH_TOKEN/.test(block), `${name}: GH_TOKEN is only for the generator`);
});

test('dette/012: every scripts/sync-index.sh call in the workflows passes <dir> <branch> only (the optional third argument is a clone URL, never a depth)', () => {
  let calls = 0;
  for (const f of all) {
    for (const l of read(f).split('\n')) {
      const m = /scripts\/sync-index\.sh\s+(.*)$/.exec(l);
      if (!m) continue;
      calls++;
      const args = m[1].trim().split(/\s+/);
      assert.ok(args.length === 2 || (args.length === 3 && /^(https:\/\/|\$\{?\w+\}?$)/.test(args[2])), `${f}: ${l.trim()}`);
    }
  }
  assert.ok(calls >= 1, 'build.yml calls sync-index.sh');
  assert.match(read('build.yml'), /scripts\/sync-index\.sh work\/index "\$branch"\s*$/m);
});
