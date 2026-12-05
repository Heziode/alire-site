// Minimal GitHub REST client for the ops scripts. Only the workflow GITHUB_TOKEN is ever used (no other credential).
// Every method rejects on a non-2xx answer: nothing is swallowed. Tests inject a mock object with the same methods
// (listIssues, createIssue, comment, addLabels, listComments, dispatchWorkflow) or inject `fetch` here.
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
    dispatchWorkflow: (workflow, ref, inputs = {}) => call('POST', `/actions/workflows/${workflow}/dispatches`, { ref, inputs }),
  };
}
