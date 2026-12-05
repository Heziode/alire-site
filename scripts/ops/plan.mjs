// Build plan (fetch job of build.yml): validate the index, follow an announced branch when safe, apply the S6
// degrade-don't-fail table to the upstream results, and write plan.json + degraded.json.
//   node scripts/ops/plan.mjs --state <state.json> --upstream <upstream.json> --index-dir <clone> --candidate-dir <path> --out <dir>
// Outputs in <out>: plan.json ({deploy, branch, followed, index_dir, alerts, degraded, nextState, incidentSuggested}),
// degraded.json ([{feature, reason, since}], the shape other lots use), state.json (= nextState, committed to `data`
// only after a successful deploy). Exit 0 = plan written (read `deploy` in plan.json / GITHUB_OUTPUT), exit 2 = operational error.
// `--print-branch --state <state.json>` prints the index branch to sync (state, else config) and exits.
// GITHUB_OUTPUT (when set) receives deploy/branch/index_dir.
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadConfig } from './config.mjs';
import { announcedBranch, planBuild } from './decisions.mjs';
import { probeIndex } from './index-probe.mjs';

function arg(argv, name) {
  const i = argv.indexOf(name);
  if (i < 0 || !argv[i + 1]) throw new Error(`missing ${name}`);
  return argv[i + 1];
}

export function readJson(path, fallback) {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch (e) {
    if (e.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw new Error(`cannot read ${path}: ${e.message}`);
  }
}

/** Probe the announced branch in a fresh shallow clone; null when it cannot be cloned or probed (-> alert, branch kept). */
export function probeCandidate({ cfg, branch, dir, clone = (b, d) => execFileSync('git', ['clone', '--quiet', '--depth', '1', '--branch', b, cfg.upstream.index_url, d], { stdio: 'pipe' }) }) {
  try {
    clone(branch, dir);
    const p = probeIndex(dir);
    return { parseOk: p.parseOk, crateCount: p.crateCount };
  } catch (e) {
    console.error(`plan: candidate branch ${branch} unusable: ${e.message}`);
    return null;
  }
}

export function main(argv, now = Date.now()) {
  const cfg = loadConfig();
  if (argv.includes('--print-branch')) {
    console.log(readJson(arg(argv, '--state'), {}).index_branch ?? cfg.upstream.index_branch);
    return 0;
  }
  const out = resolve(arg(argv, '--out'));
  const indexDir = resolve(arg(argv, '--index-dir'));
  const candidateDir = resolve(arg(argv, '--candidate-dir'));
  const state = readJson(arg(argv, '--state'), {});
  state.index_branch ??= cfg.upstream.index_branch;
  state.crate_count ??= null;
  state.upstream ??= {};
  const up = readJson(arg(argv, '--upstream'));

  let index;
  try { index = { probe: probeIndex(indexDir, { since: state.index_commit }) }; } catch (e) { index = { probe: null, error: e.message }; }

  const announced = announcedBranch(up.alr_release?.ok ? up.alr_release.data : null);
  const candidate = announced && announced !== state.index_branch ? probeCandidate({ cfg, branch: announced, dir: candidateDir }) : null;

  const plan = planBuild({ state, index, announced, candidate, upstream: up, now, cfg });
  plan.index_dir = plan.followed ? candidateDir : indexDir;
  if (plan.deploy) plan.nextState.index_commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: plan.index_dir, encoding: 'utf8' }).trim();
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'plan.json'), JSON.stringify(plan, null, 2) + '\n');
  writeFileSync(join(out, 'degraded.json'), JSON.stringify(plan.degraded, null, 2) + '\n');
  writeFileSync(join(out, 'state.json'), JSON.stringify(plan.nextState, null, 2) + '\n');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `deploy=${plan.deploy}\nbranch=${plan.branch}\nindex_dir=${plan.index_dir}\n`);
  console.log(JSON.stringify({ deploy: plan.deploy, branch: plan.branch, followed: plan.followed, alerts: plan.alerts.map((a) => a.kind), degraded: plan.degraded.map((d) => d.feature) }));
  return 0; // deploy=false is a normal planning result (workflow decides); only operational errors exit non-zero
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error(`plan: ${e.message}`); process.exitCode = 2; }
}
