// Deploy gate (criterion 22, F2): refuses (exit 1) while an incident is published, i.e. data/incident.json says
// `active`. Run in the deploy job of build.yml right before actions/deploy-pages, and mirrored by plan.mjs --incident at
// plan time. Exit 0 = no incident, 1 = blocked, 2 = operational error (git failed, malformed file): never "allowed".
//   node scripts/ops/incident-gate.mjs        (cwd: a checkout whose `origin` is this repository)
import { execFileSync } from 'node:child_process';
import { incidentBlocksDeploy } from './decisions.mjs';

const realGit = (args) => {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    const err = new Error(`git ${args.join(' ')} failed: ${String(e.stderr ?? e.message).trim()}`);
    err.status = e.status;
    throw err;
  }
};

/** Reads data/incident.json through `git`; returns incidentBlocksDeploy()'s verdict. */
export function checkGate(git = realGit) {
  try {
    git(['ls-remote', '--exit-code', '--heads', 'origin', 'data']);
  } catch (e) {
    if (e.status === 2) return { blocked: false, note: 'no data branch yet' };
    throw e;
  }
  git(['fetch', '--quiet', '--depth', '1', 'origin', 'data']);
  if (git(['ls-tree', '--name-only', 'FETCH_HEAD', 'incident.json']).trim() === '') return { blocked: false, note: 'no incident.json' };
  return incidentBlocksDeploy(JSON.parse(git(['show', 'FETCH_HEAD:incident.json'])));
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  try {
    const v = checkGate();
    if (v.blocked) console.error(`incident-gate: refusing to deploy: ${v.reason}`);
    else console.log(`incident-gate: ok${v.note ? ` (${v.note})` : ''}`);
    process.exitCode = v.blocked ? 1 : 0;
  } catch (e) {
    console.error(`incident-gate: ${e.message}`);
    process.exitCode = 2;
  }
}
