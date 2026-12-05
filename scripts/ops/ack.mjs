// Gate for restoring the normal site after an incident (criterion 22): the incident issue needs an `ACK` comment from
// the OTHER operator (PO or BO, not the actor triggering the restore). Exit 0 = acknowledged, 1 = not yet, 2 = error.
//   node scripts/ops/ack.mjs <incident-issue-number> <actor-login>      Env: GITHUB_TOKEN, GITHUB_REPOSITORY
import { createClient } from './github.mjs';
import { loadConfig } from './config.mjs';
import { incidentAcknowledged } from './decisions.mjs';

export async function checkAck({ client, cfg, issue, actor, publisher }) {
  const comments = await client.listComments(issue);
  return incidentAcknowledged({ comments, actor, publisher, operators: cfg.people.assignees });
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  try {
    const [issue, actor] = process.argv.slice(2);
    if (!/^\d+$/.test(issue ?? '') || !actor) throw new Error('usage: ack.mjs <issue-number> <actor-login>');
    const ok = await checkAck({ client: createClient({ token: process.env.GITHUB_TOKEN, repo: process.env.GITHUB_REPOSITORY }), cfg: loadConfig(), issue: Number(issue), actor });
    if (!ok) console.error(`ack: issue #${issue} has no unedited ACK comment from an operator other than ${actor} (edited comments never count)`);
    process.exitCode = ok ? 0 : 1;
  } catch (e) {
    console.error(`ack: ${e.message}`);
    process.exitCode = 2;
  }
}
