// Alert logic (doc 11:238-272, R22). One function opens or updates alert issues; workflows only call the CLI below.
//
// Selection rule (R22, criterion 10): an existing alert is an issue that carries ALL lookup labels AND was authored by
// github-actions[bot]. Titles are never used. A look-alike issue (same labels, other author) is ignored, so a human
// cannot suppress, or be mistaken for, an alert.
//
//   node scripts/ops/alert.mjs build-failing --run-url <url>      L2: issue `site-build-failing`
//   node scripts/ops/alert.mjs degraded <degraded.json>           one `degraded` issue per feature ({feature,reason,since}[])
//   node scripts/ops/alert.mjs plan <plan.json>                   index alerts produced by plan.mjs
// Env: GITHUB_TOKEN, GITHUB_REPOSITORY.
import { readFileSync } from 'node:fs';
import { BOT, createClient } from './github.mjs';
import { loadConfig } from './config.mjs';

const isBot = (issue) => issue?.user?.login === BOT;
const labelNames = (issue) => (issue.labels ?? []).map((l) => (typeof l === 'string' ? l : l.name));

/**
 * Open the alert, or update the existing one. Returns { action: 'created'|'updated', number, duplicates }.
 * `duplicates` lists further matching issues (never closed or touched here: a human decides).
 */
export async function upsertAlert(client, { labels, extraLabels = [], title, body, assignees = [], commentOnExisting = true, state = 'open' }) {
  const rows = await client.listIssues({ labels, state });
  const matching = rows
    .filter((i) => isBot(i) && labels.every((l) => labelNames(i).includes(l)))
    .sort((a, b) => a.number - b.number);
  if (matching.length === 0) {
    const created = await client.createIssue({ title, body, labels: [...new Set([...labels, ...extraLabels])], assignees });
    return { action: 'created', number: created.number, duplicates: [] };
  }
  const [first, ...rest] = matching;
  if (commentOnExisting) await client.comment(first.number, body);
  return { action: 'updated', number: first.number, duplicates: rest.map((i) => i.number) };
}

/** L2: a build failed. Exactly one open `site-build-failing` issue (labels alert + site-build-failing, PO+BO assigned). */
export function raiseBuildFailing(client, cfg, { runUrl, reason = 'The scheduled/manual build failed.' }) {
  return upsertAlert(client, {
    labels: ['alert', 'site-build-failing'],
    title: 'Site build is failing',
    body: `${reason}\n\nRun: ${runUrl}\n\nThe site keeps serving the last good deployment (banner turns amber at 36 h, red at 7 d). Follow RUNBOOK.md, section "Build failing".`,
    assignees: cfg.people.assignees,
  });
}

/** S6: one `degraded` issue per feature, found by labels degraded + degraded:<feature>. Not a build failure. */
export async function raiseDegraded(client, cfg, degraded) {
  const results = [];
  for (const d of degraded) {
    if (!d || typeof d.feature !== 'string' || !/^[a-z0-9_-]+$/.test(d.feature) || typeof d.reason !== 'string' || typeof d.since !== 'string') {
      throw new Error(`degraded entry must be {feature: [a-z0-9_-]+, reason, since}: ${JSON.stringify(d)}`);
    }
    results.push({ feature: d.feature, ...(await upsertAlert(client, {
      labels: ['degraded', `degraded:${d.feature}`],
      title: `Degraded: ${d.feature}`,
      body: `Feature \`${d.feature}\` is degraded since ${d.since}: ${d.reason}\n\nThe build continues with the last good dated value. See RUNBOOK.md, section "Degraded features".`,
      assignees: cfg.people.assignees,
      commentOnExisting: false,
    })) });
  }
  return results;
}

/** The generator's src/generated/degraded.json: {"degraded": [{feature, reason, since}]} (build-data writes it,
 * build-docs appends to it, status.astro reads it). An absent file means nothing to report. */
export function readDegraded(path) {
  let text;
  try { text = readFileSync(path, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
  const v = JSON.parse(text);
  if (v === null || typeof v !== 'object' || !Array.isArray(v.degraded)) throw new Error(`${path}: expected {"degraded": [...]}`);
  return v.degraded;
}

/** Alerts planned by plan.mjs: [{ kind, labels, extraLabels?, title, body }]. */
export async function raisePlanned(client, cfg, plan) {
  const out = [];
  for (const a of plan.alerts ?? []) {
    out.push({ kind: a.kind, ...(await upsertAlert(client, { labels: a.labels, extraLabels: a.extraLabels, title: a.title, body: a.body, assignees: cfg.people.assignees })) });
  }
  return out;
}

async function main(argv) {
  const [cmd, arg, ...rest] = argv;
  const cfg = loadConfig();
  if (cfg.placeholders.length) console.error(`alert: WARNING config/ops.toml still has TODO-human placeholders: ${cfg.placeholders.join(', ')}`);
  const client = createClient({ token: process.env.GITHUB_TOKEN, repo: process.env.GITHUB_REPOSITORY });
  let result;
  if (cmd === 'build-failing') {
    const i = argv.indexOf('--run-url');
    if (i < 0 || !argv[i + 1]) throw new Error('usage: alert.mjs build-failing --run-url <url>');
    result = await raiseBuildFailing(client, cfg, { runUrl: argv[i + 1] });
  } else if (cmd === 'degraded') {
    if (!arg) throw new Error('usage: alert.mjs degraded <degraded.json>');
    result = await raiseDegraded(client, cfg, readDegraded(arg));
  } else if (cmd === 'plan') {
    if (!arg) throw new Error('usage: alert.mjs plan <plan.json>');
    result = await raisePlanned(client, cfg, JSON.parse(readFileSync(arg, 'utf8')));
  } else {
    throw new Error(`unknown command ${JSON.stringify(cmd)} ${rest.join(' ')}`);
  }
  console.log(JSON.stringify(result));
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  main(process.argv.slice(2)).catch((e) => { console.error(`alert: ${e.message}`); process.exit(2); });
}
