// Gate for restoring the normal site after an incident (criterion 22): the incident issue needs an `ACK` comment from
// the OTHER operator (PO or BO, not the actor triggering the restore). Exit 0 = acknowledged, 1 = not yet, 2 = error.
//   node scripts/ops/ack.mjs <incident-issue-number> <actor-login>      Env: GITHUB_TOKEN, GITHUB_REPOSITORY
import { createClient } from './github.mjs';
import { loadConfig } from './config.mjs';
import { ackCandidate, incidentAcknowledged } from './decisions.mjs';

/** A GraphQL answer we cannot read is an operational error (exit 2), never "not edited". */
function assertProofShape(node, id) {
  const bad = (why) => { throw new Error(`GitHub GraphQL edit state of comment ${id} is unusable (${why}); refusing to count any ACK`); };
  if (node === null || typeof node !== 'object' || Array.isArray(node)) bad('no IssueComment node returned');
  if (node.__typename !== 'IssueComment' || node.id !== id) bad('the node is not that issue comment');
  if (typeof node.fullDatabaseId !== 'string' || !/^\d+$/.test(node.fullDatabaseId)) bad('fullDatabaseId missing or not a decimal string');
  if (!Object.hasOwn(node, 'lastEditedAt') || (node.lastEditedAt !== null && typeof node.lastEditedAt !== 'string')) bad('lastEditedAt missing or neither null nor a string');
  if (typeof node.includesCreatedEdit !== 'boolean') bad('includesCreatedEdit missing or not a boolean');
  if (node.author === null || typeof node.author !== 'object' || Array.isArray(node.author)) bad('author missing or not an object');
  if (typeof node.author.login !== 'string' || node.author.login === '') bad('author.login missing or not a non-empty string');
}

/**
 * true only when the issue has an ACK comment by the other operator (decisions.mjs rules) that GitHub itself reports as
 * never edited. REST lists the comments; for every candidate the GraphQL node of that same comment (looked up by the
 * REST `node_id`) must prove it: lastEditedAt null, includesCreatedEdit false, ids and author matching.
 * Throws (operational error) when the edit state cannot be obtained or read; a candidate without a node_id never counts.
 */
export async function checkAck({ client, cfg, issue, actor, publisher }) {
  const who = { actor, publisher, operators: cfg.people.assignees };
  const candidates = (await client.listComments(issue)).filter((c) => ackCandidate(c, who) && typeof c.node_id === 'string' && c.node_id !== '');
  if (candidates.length === 0) return false;
  const ids = [...new Set(candidates.map((c) => c.node_id))];
  const nodes = await client.commentEditStates(ids);
  if (!Array.isArray(nodes) || nodes.length !== ids.length) throw new Error(`GitHub GraphQL returned ${Array.isArray(nodes) ? nodes.length : 'no'} node(s) for ${ids.length} comment(s); refusing to count any ACK`);
  ids.forEach((id, i) => assertProofShape(nodes[i], id));
  return incidentAcknowledged({ comments: candidates, ...who, proofs: new Map(ids.map((id, i) => [id, nodes[i]])) });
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
