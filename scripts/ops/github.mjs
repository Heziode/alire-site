// Minimal GitHub REST client for the ops scripts. Only the workflow GITHUB_TOKEN is ever used (no other credential).
// Every method rejects on a non-2xx answer: nothing is swallowed. Tests inject a mock object with the same methods
// (listIssues, createIssue, comment, addLabels, listComments, commentEditStates, dispatchWorkflow) or inject `fetch` here.
// One GraphQL read (commentEditStates): the edit markers of issue comments exist only there; `issues: read` is enough.
export const BOT = 'github-actions[bot]';

export function createClient({ token, repo, fetch: f = globalThis.fetch, api = 'https://api.github.com' }) {
  if (!token) throw new Error('GITHUB_TOKEN is not set');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? '')) throw new Error(`GITHUB_REPOSITORY is not owner/name: ${JSON.stringify(repo)}`);
  const call = async (method, path, body) => {
    const res = await f(`${api}/repos/${repo}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`GitHub ${method} ${path} -> ${res.status}: ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  };
  const paged = async (path) => {
    const all = [];
    for (let page = 1; ; page++) {
      const chunk = await call('GET', `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
      all.push(...chunk);
      if (chunk.length < 100) return all;
    }
  };
  // GraphQL answers 200 with an `errors` member on failure: that, and any answer without the expected data, rejects.
  const EDIT_STATE = 'query($ids:[ID!]!){nodes(ids:$ids){__typename ... on IssueComment{id fullDatabaseId lastEditedAt includesCreatedEdit author{login}}}}';
  const graphql = async (query, variables) => {
    const res = await f(`${api}/graphql`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'content-type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`GitHub GraphQL -> ${res.status}: ${text.slice(0, 300)}`);
    let json;
    try { json = JSON.parse(text); } catch { throw new Error(`GitHub GraphQL answer is not JSON: ${text.slice(0, 300)}`); }
    if (json === null || typeof json !== 'object' || 'errors' in json) throw new Error(`GitHub GraphQL errors: ${JSON.stringify(json?.errors ?? json).slice(0, 300)}`);
    if (json.data === null || typeof json.data !== 'object') throw new Error('GitHub GraphQL answer has no data');
    return json.data;
  };
  return {
    // The issues endpoint also returns pull requests; they are not alerts.
    async listIssues({ labels, state = 'open' }) {
      const rows = await paged(`/issues?state=${state}&labels=${encodeURIComponent(labels.join(','))}`);
      return rows.filter((r) => !r.pull_request);
    },
    createIssue: ({ title, body, labels, assignees }) => call('POST', '/issues', { title, body, labels, assignees }),
    comment: (number, body) => call('POST', `/issues/${number}/comments`, { body }),
    addLabels: (number, labels) => call('POST', `/issues/${number}/labels`, { labels }),
    listComments: (number) => paged(`/issues/${number}/comments`),
    /** Edit markers of issue comments, by REST `node_id`, in the order asked. Rejects unless every id got an answer slot. */
    async commentEditStates(nodeIds) {
      const out = [];
      for (let i = 0; i < nodeIds.length; i += 100) {
        const ids = nodeIds.slice(i, i + 100);
        const data = await graphql(EDIT_STATE, { ids });
        if (!Array.isArray(data.nodes) || data.nodes.length !== ids.length) throw new Error(`GitHub GraphQL answered ${Array.isArray(data.nodes) ? data.nodes.length : 'no'} node(s) for ${ids.length} id(s)`);
        out.push(...data.nodes);
      }
      return out;
    },
    dispatchWorkflow: (workflow, ref, inputs = {}) => call('POST', `/actions/workflows/${workflow}/dispatches`, { ref, inputs }),
  };
}
