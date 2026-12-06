// Hourly watchdog (doc 11:258-272). All effects go through injected dependencies so tests run without network:
//   client (GitHub, see github.mjs), fetchJson(url) -> {ok, data|error}, git(args) -> string (throws on failure).
//   L3  live meta.json older than 36 h -> issue `site-stale`; older than 7 d -> also label `red` + mention org owners
//   R21 index HEAD moved since the live index_commit -> scan new commits for deletions -> dispatch build.yml
//   R12 weekly RDAP: ada.dev expiry <= 60 d -> issue `domain-expiry`
//   L6  quarterly checklist issue (1st of Jan/Apr/Jul/Oct), needs comments from PO and BO with measured hours
// Alert lookups are by label AND bot author (upsertAlert); never by title (R22).
import { upsertAlert } from './alert.mjs';
import { createClient } from './github.mjs';
import { loadConfig } from './config.mjs';
import { evaluateStaleness, isRdapWindow, quarterlyId, rdapExpiry } from './decisions.mjs';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function checkStaleness({ client, cfg, fetchJson, now }) {
  const fetched = await fetchJson(cfg.upstream.live_meta_url);
  const s = evaluateStaleness({ fetched: fetched.ok ? { ok: true, meta: fetched.data } : fetched, now, amberHours: cfg.amberHours, redDays: cfg.redDays });
  if (s.state === 'ok') return { ...s, action: 'none' };
  const red = s.state === 'red';
  const mention = cfg.people.owners.map((o) => `@${o}`).join(' ');
  const body = `L3: the live site looks stale: ${s.reason}.${s.ageHours !== undefined ? ` Age: ${s.ageHours.toFixed(1)} h.` : ''}\nSee RUNBOOK.md, section "Site stale".${red ? `\n\nRED (> ${cfg.redDays} d)${mention ? `: ${mention}` : ''}` : ''}`;
  const r = await upsertAlert(client, { labels: ['site-stale'], extraLabels: red ? ['alert', 'red'] : ['alert'], title: 'Live site is stale', body, assignees: cfg.people.assignees, commentOnExisting: false });
  if (red) {
    // Escalate an issue that was opened when the site was merely stale: label once, comment once.
    const open = await client.listIssues({ labels: ['site-stale'], state: 'open' });
    const mine = open.find((i) => i.number === r.number);
    const has = (mine?.labels ?? []).map((l) => (typeof l === 'string' ? l : l.name));
    if (r.action === 'updated' && !has.includes('red')) {
      await client.addLabels(r.number, ['red']);
      await client.comment(r.number, body);
    }
  }
  return { ...s, action: r.action, number: r.number };
}

const BRANCH = /^[A-Za-z0-9][A-Za-z0-9._\/-]*$/;

/** R21. `liveIndexCommit` / `branch`: index_commit and index_branch of the LIVE meta.json, i.e. the branch actually served
 * (it differs from config/ops.toml after a criterion-12 branch transition). */
export async function deletionProbe({ client, cfg, git, liveIndexCommit, branch, dispatch = true }) {
  if (typeof branch !== 'string' || !BRANCH.test(branch)) throw new Error(`live meta.json index_branch is not a usable branch name: ${JSON.stringify(branch)}`);
  const head = git(['ls-remote', cfg.upstream.index_url, `refs/heads/${branch}`]).split(/\s+/)[0];
  if (!/^[0-9a-f]{40}$/.test(head)) throw new Error(`git ls-remote returned no HEAD for ${branch}: ${JSON.stringify(head)}`);
  if (head === liveIndexCommit) return { moved: false, deletions: [], dispatched: false };
  let deletions = [];
  let historyGap = false;
  git(['fetch', '--quiet', '--depth', '200', cfg.upstream.index_url, branch]);
  try {
    deletions = git(['log', '--diff-filter=D', '--name-only', '--format=', `${liveIndexCommit}..FETCH_HEAD`, '--', 'index/']).split('\n').map((l) => l.trim()).filter(Boolean);
  } catch (e) {
    // The deployed commit is not in the fetched history: cannot prove there was no deletion, so rebuild (harmless).
    historyGap = true;
    console.error(`watchdog: cannot diff ${liveIndexCommit}..FETCH_HEAD (${e.message}); rebuilding to be safe`);
  }
  const trigger = deletions.length > 0 || historyGap;
  if (trigger && dispatch) await client.dispatchWorkflow('build.yml', 'main');
  return { moved: true, deletions, historyGap, dispatched: trigger && dispatch };
}

export async function checkDomain({ client, cfg, fetchJson, now }) {
  const fetched = await fetchJson(cfg.upstream.rdap_url);
  if (!fetched.ok) throw new Error(`RDAP query failed: ${fetched.error}`);
  const e = rdapExpiry(fetched.data, now, cfg.domain.warnDays);
  if (e.state === 'unknown') throw new Error(e.reason);
  if (e.state === 'ok') return { ...e, action: 'none' };
  const r = await upsertAlert(client, {
    labels: ['domain-expiry'], extraLabels: ['alert'], title: 'ada.dev domain expires soon',
    body: `R12: ada.dev expires ${e.expiresAt} (${e.daysLeft} days left). Renew it (RUNBOOK.md, "Domain").`,
    assignees: cfg.people.assignees, commentOnExisting: false,
  });
  return { ...e, action: r.action, number: r.number };
}

export async function quarterlyChecklist({ client, cfg, now }) {
  const q = quarterlyId(now);
  if (!q) return { action: 'none' };
  const r = await upsertAlert(client, {
    labels: ['quarterly-checklist', `quarter-${q}`], title: `Quarterly operations checklist ${q}`,
    body: `L6: ${q}. Both the product owner${cfg.people.po ? ` (@${cfg.people.po})` : ''} and the build owner${cfg.people.bo ? ` (@${cfg.people.bo})` : ''} must comment with the measured hours spent on site operations this quarter, then confirm the RUNBOOK.md quarterly items (re-enable-workflows drill, token/ruleset review, index branch check). Close when both have commented.`,
    assignees: cfg.people.assignees, commentOnExisting: false, state: 'all',
  });
  return { ...r, quarter: q };
}

export async function runWatchdog({ client, cfg, fetchJson, git, now }) {
  const report = {};
  const live = await fetchJson(cfg.upstream.live_meta_url);
  report.stale = await checkStaleness({ client, cfg, fetchJson: async () => live, now });
  report.deletion = live.ok && live.data?.index_commit && live.data?.index_branch
    ? await deletionProbe({ client, cfg, git, liveIndexCommit: live.data.index_commit, branch: live.data.index_branch })
    : { skipped: 'live meta.json has no index_commit/index_branch' };
  report.domain = isRdapWindow(now) ? await checkDomain({ client, cfg, fetchJson, now }) : { skipped: 'outside the weekly window' };
  report.quarterly = await quarterlyChecklist({ client, cfg, now });
  return report;
}

const realFetchJson = async (url) => {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { accept: 'application/json' } });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    return { ok: true, data: await res.json() };
  } catch (e) {
    return { ok: false, error: e.message };
  }
};

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  const scratch = mkdtempSync(join(tmpdir(), 'watchdog-'));
  const git = (args) => {
    execFileSync('git', ['init', '--quiet', scratch], { stdio: 'ignore' });
    return execFileSync('git', args, { cwd: scratch, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  };
  try {
    const cfg = loadConfig();
    if (cfg.placeholders.length) console.error(`watchdog: WARNING TODO-human placeholders in config/ops.toml: ${cfg.placeholders.join(', ')}`);
    const client = createClient({ token: process.env.GITHUB_TOKEN, repo: process.env.GITHUB_REPOSITORY });
    console.log(JSON.stringify(await runWatchdog({ client, cfg, fetchJson: realFetchJson, git, now: Date.now() })));
  } catch (e) {
    console.error(`watchdog: ${e.message}`);
    process.exitCode = 2;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
