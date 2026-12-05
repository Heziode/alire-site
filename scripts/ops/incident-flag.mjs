// Writes the incident flag file that deploy-incident.yml commits to the `data` branch as incident.json.
//   node scripts/ops/incident-flag.mjs set   --issue <n> --since <RFC3339 UTC> --actor <login> --out <file>
//   node scripts/ops/incident-flag.mjs clear --issue <n> --actor <login> --out <file>
// `clear` keeps an audit record ({active:false, cleared_by, ...}) instead of deleting the file. The restore workflow does
// NOT use the CLI `clear`: incident-restore.mjs builds the record with flagContent('clear') and writes it by
// compare-and-swap, only after checking that the issue is the active one and carries the other operator's ACK.
import { writeFileSync } from 'node:fs';

const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

export function flagContent(mode, { issue, since, actor }) {
  if (!/^\d+$/.test(String(issue ?? ''))) throw new Error(`--issue must be a number, got ${JSON.stringify(issue)}`);
  if (!/^[\w-]+(\[bot\])?$/.test(actor ?? '')) throw new Error(`--actor must be a GitHub login, got ${JSON.stringify(actor)}`);
  if (mode === 'set') {
    if (!RFC3339.test(since ?? '')) throw new Error(`--since must be RFC 3339 UTC seconds, got ${JSON.stringify(since)}`);
    return { active: true, issue: Number(issue), since, published_by: actor };
  }
  if (mode === 'clear') return { active: false, issue: Number(issue), cleared_by: actor };
  throw new Error(`mode must be set or clear, got ${JSON.stringify(mode)}`);
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  try {
    const [mode, ...a] = process.argv.slice(2);
    const get = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
    const out = get('--out');
    if (!out) throw new Error('missing --out');
    writeFileSync(out, JSON.stringify(flagContent(mode, { issue: get('--issue'), since: get('--since'), actor: get('--actor') }), null, 2) + '\n');
  } catch (e) {
    console.error(`incident-flag: ${e.message}`);
    process.exitCode = 2;
  }
}
