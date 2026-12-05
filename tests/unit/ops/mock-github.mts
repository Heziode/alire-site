// In-memory GitHub client with the same surface as scripts/ops/github.mjs (listIssues, createIssue, comment,
// addLabels, listComments, commentEditStates, dispatchWorkflow). Records every call so tests can assert exact effects.
// Comments get the REST `id` / `node_id` on listing (as GitHub always sends them). commentEditStates answers the GraphQL
// node of each comment as NEVER EDITED unless the comment carries `gql` (fields merged over that node; `null` = no node)
// or `graphqlError` is set on the mock (the call rejects).
import { BOT } from '../../../scripts/ops/github.mjs';

export interface Issue { number: number; title: string; body: string; state: 'open' | 'closed'; user: { login: string }; labels: { name: string }[]; assignees: string[]; comments: Comment[] }
export interface Comment { id?: number; node_id?: string; user: { login: string }; body: string; created_at?: string; updated_at?: string; gql?: Record<string, unknown> | null }

export function mockGithub(seed: Partial<Issue>[] = []) {
  const issues: Issue[] = [];
  const calls: { op: string; args: unknown[] }[] = [];
  const dispatched: { workflow: string; ref: string }[] = [];
  let next = 1;
  let nextComment = 3_000_000_001; // real comment ids are beyond 2^31: the GraphQL Int `databaseId` cannot carry them
  const state: { graphqlError: Error | null } = { graphqlError: null };
  const add = (p: Partial<Issue>) => {
    const i: Issue = { number: next++, title: 't', body: '', state: 'open', user: { login: BOT }, labels: [], assignees: [], comments: [], ...p };
    i.labels = (p.labels as unknown as string[] | undefined)?.map?.((n) => (typeof n === 'string' ? { name: n } : n)) ?? [];
    issues.push(i);
    return i;
  };
  seed.forEach(add);
  const client = {
    async listIssues({ labels, state = 'open' }: { labels: string[]; state?: string }) {
      calls.push({ op: 'listIssues', args: [labels, state] });
      // like the real endpoint: filtered by labels (AND) and state; author NOT filtered
      return issues.filter((i) => (state === 'all' || i.state === state) && labels.every((l) => i.labels.some((x) => x.name === l)));
    },
    async createIssue({ title, body, labels, assignees }: { title: string; body: string; labels: string[]; assignees: string[] }) {
      calls.push({ op: 'createIssue', args: [title] });
      return add({ title, body, labels: labels as never, assignees });
    },
    async comment(number: number, body: string) {
      calls.push({ op: 'comment', args: [number, body] });
      issues.find((i) => i.number === number)!.comments.push({ user: { login: BOT }, body });
    },
    async addLabels(number: number, labels: string[]) {
      calls.push({ op: 'addLabels', args: [number, labels] });
      issues.find((i) => i.number === number)!.labels.push(...labels.map((name) => ({ name })));
    },
    async listComments(number: number) {
      const comments = issues.find((i) => i.number === number)!.comments;
      for (const c of comments) if (c.id === undefined) { c.id = nextComment++; c.node_id = `IC_mock${c.id}`; }
      return comments.map(({ gql: _gql, ...rest }) => rest);
    },
    async commentEditStates(nodeIds: string[]) {
      calls.push({ op: 'commentEditStates', args: [nodeIds] });
      if (state.graphqlError) throw state.graphqlError;
      return nodeIds.map((id) => {
        const c = issues.flatMap((i) => i.comments).find((x) => x.node_id === id);
        if (!c || c.gql === null) return null;
        return { __typename: 'IssueComment', id, fullDatabaseId: String(c.id), lastEditedAt: null, includesCreatedEdit: false, author: { login: c.user.login }, ...c.gql };
      });
    },
    async dispatchWorkflow(workflow: string, ref: string) {
      calls.push({ op: 'dispatchWorkflow', args: [workflow, ref] });
      dispatched.push({ workflow, ref });
    },
  };
  return { client, issues, calls, dispatched, add, state };
}

export const cfg = {
  people: { po: 'po-login', bo: 'bo-login', owners: ['owner-one', 'owner-two'], assignees: ['po-login', 'bo-login'] },
  upstream: {
    index_url: 'https://example.invalid/alire-index.git', index_branch: 'stable-1.4.0', alr_releases_url: 'https://example.invalid/releases',
    live_meta_url: 'https://example.invalid/meta.json', rdap_url: 'https://example.invalid/rdap',
  },
  domain: { warnDays: 60 },
  amberHours: 36, redDays: 7, tolerance: 0.1, placeholders: [] as string[],
};
