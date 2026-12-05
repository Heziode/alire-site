// Restore after an incident (criterion 22), bound to the ACTIVE incident:
//  1. read data/incident.json from the `data` branch (commit S); it must be an object with active:true, an integer
//     `issue` and a `published_by` login, otherwise refuse (missing/malformed flag = nothing safe to clear);
//  2. the supplied issue must equal flag.issue (an ACK on an older incident cannot clear the current one);
//  3. that issue needs a NEVER-EDITED `ACK` comment from an operator who is neither the actor nor the publisher (ack.mjs
//     rules: REST timestamps equal AND GitHub's GraphQL edit markers say never edited; unreadable edit state = exit 2);
//  4. clear with a compare-and-swap: a commit on top of S writing {active:false, ...} is pushed with
//     --force-with-lease=refs/heads/data:S, so it lands only if `data` still points at S (the flag read in step 1).
// Exit 0 = cleared, 1 = refused (no/other incident, wrong issue, no ACK, data branch moved = lease rejected),
// 2 = operational error (git/GitHub failure incl. a GraphQL error or unreadable comment edit state, and push auth/permission/hook/transport errors; git's message, redacted).
//   node scripts/ops/incident-restore.mjs --issue <n> --actor <login>
//   Env: GITHUB_TOKEN, GITHUB_REPOSITORY. cwd: a checkout with push credentials whose `origin` is this repository.
import { execFileSync } from 'node:child_process';
import { createClient } from './github.mjs';
import { loadConfig } from './config.mjs';
import { checkAck } from './ack.mjs';
import { flagContent } from './incident-flag.mjs';

export class Refusal extends Error {}

export const gitIn = (cwd) => (args, input) => {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (e) {
    const err = new Error(`git ${args.join(' ')} failed: ${String(e.stderr ?? e.message).trim()}`);
    err.status = e.status;
    throw err;
  }
};

const BOT_ID = ['-c', 'commit.gpgsign=false', '-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com'];

/** Reads the flag at the tip of `data`. Returns { sha, flag } with a validated ACTIVE flag, or throws a Refusal. */
export function readActiveFlag(git) {
  try {
    git(['ls-remote', '--exit-code', '--heads', 'origin', 'data']);
  } catch (e) {
    if (e.status === 2) throw new Refusal('no data branch: there is no incident flag to clear');
    throw e;
  }
  git(['fetch', '--quiet', '--depth', '1', 'origin', 'data']);
  const sha = git(['rev-parse', 'FETCH_HEAD']).trim();
  if (git(['ls-tree', '--name-only', sha, 'incident.json']).trim() === '') throw new Refusal(`data@${sha.slice(0, 12)} has no incident.json: no incident to clear`);
  let flag;
  try { flag = JSON.parse(git(['show', `${sha}:incident.json`])); } catch (e) {
    throw new Refusal(`incident.json on data@${sha.slice(0, 12)} is not valid JSON (${e.message}); fix it by hand, restore refuses to guess`);
  }
  if (flag === null || typeof flag !== 'object' || Array.isArray(flag)) throw new Refusal('incident.json is not a JSON object; fix it by hand, restore refuses to guess');
  if (flag.active !== true) throw new Refusal(`incident.json does not describe an active incident (active: ${JSON.stringify(flag.active)}); nothing to restore`);
  if (!Number.isInteger(flag.issue) || flag.issue <= 0) throw new Refusal(`active incident.json has no valid issue number (${JSON.stringify(flag.issue)}); fix it by hand`);
  if (typeof flag.published_by !== 'string' || !/^[\w-]+(\[bot\])?$/.test(flag.published_by)) throw new Refusal(`active incident.json has no valid published_by (${JSON.stringify(flag.published_by)}); fix it by hand`);
  return { sha, flag };
}

/** Writes `content` as incident.json in a commit whose parent is `sha` and pushes it only if `data` is still at `sha`. */
export function casWriteFlag(git, { sha, content, message }) {
  const blob = git(['hash-object', '-w', '--stdin'], content).trim();
  const entries = git(['ls-tree', sha]).split('\n').filter((l) => l && !/\tincident\.json$/.test(l));
  entries.push(`100644 blob ${blob}\tincident.json`);
  const tree = git(['mktree'], entries.join('\n') + '\n').trim();
  const commit = git([...BOT_ID, 'commit-tree', tree, '-p', sha, '-m', message]).trim();
  try {
    git(['push', `--force-with-lease=refs/heads/data:${sha}`, 'origin', `${commit}:refs/heads/data`]);
  } catch (e) {
    const detail = redact(e.message);
    // Only a lease / fast-forward rejection of OUR ref means "data moved" (refusal, exit 1). Anything else (auth,
    // permission, hook or protection rejection, transport) is an operational error (exit 2) with git's own message.
    if (LEASE_REJECTED.test(e.message)) {
      throw new Refusal(`the data branch moved since the flag was read at ${sha.slice(0, 12)} (compare-and-swap failed, nothing written); re-run restore after checking the current flag. ${detail}`);
    }
    throw new Error(`pushing the cleared flag failed (nothing written): ${detail}`);
  }
  return commit;
}

// git's verdict lines (stderr) for a lease or fast-forward failure: ` ! [rejected] <src> -> data (stale info|fetch first|
// non-fast-forward)`. `[remote rejected]` (hooks, branch protection, permissions) is NOT one.
export const LEASE_REJECTED = /(?<!remote )\[rejected\][^\n]*\((?:stale info|fetch first|non-fast-forward)\)/;
/** Never echo credentials that a remote URL may carry (scheme://user:token@host). */
export const redact = (s) => String(s).replace(/([a-z][\w+.-]*:\/\/)[^\s/@]+@/gi, '$1***@');

export async function restore({ git, client, cfg, issue, actor }) {
  if (!Number.isInteger(issue) || issue <= 0) throw new Error(`--issue must be a positive integer, got ${JSON.stringify(issue)}`);
  const { sha, flag } = readActiveFlag(git);
  if (flag.issue !== issue) throw new Refusal(`issue #${issue} is not the active incident: the flag names issue #${flag.issue}; restore that one (its ACK is what counts)`);
  const acked = await checkAck({ client, cfg, issue, actor, publisher: flag.published_by });
  if (!acked) throw new Refusal(`issue #${issue} has no unedited ACK comment from an operator other than ${actor} (restoring) and ${flag.published_by} (published); edited comments never count, post a fresh ACK`);
  const content = JSON.stringify({ ...flagContent('clear', { issue, actor }), published_by: flag.published_by, since: flag.since }, null, 2) + '\n';
  const commit = casWriteFlag(git, { sha, content, message: `incident: restored (issue #${issue})` });
  return { cleared: true, issue, commit, previous: sha };
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  const a = process.argv.slice(2);
  const get = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  try {
    if (!/^\d+$/.test(get('--issue') ?? '') || !get('--actor')) throw new Error('usage: incident-restore.mjs --issue <n> --actor <login>');
    const r = await restore({
      git: gitIn(process.cwd()), client: createClient({ token: process.env.GITHUB_TOKEN, repo: process.env.GITHUB_REPOSITORY }),
      cfg: loadConfig(), issue: Number(get('--issue')), actor: get('--actor'),
    });
    console.log(`incident-restore: flag cleared for issue #${r.issue} (data ${r.previous.slice(0, 12)} -> ${r.commit.slice(0, 12)})`);
  } catch (e) {
    console.error(`incident-restore: ${e instanceof Refusal ? 'refused: ' : ''}${e.message}`);
    process.exitCode = e instanceof Refusal ? 1 : 2;
  }
}
