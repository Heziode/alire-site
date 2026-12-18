// F2 (Code tab): a fake repository served as the forge APIs answer it (shapes probed 2026-12-17), for the e2e tests of the Code page
// (tests/e2e/code-browser.spec.ts and the contract). Used through stubForges() of tests/e2e/base.ts: nothing leaves the machine.
import { readFileSync } from 'node:fs';
import { stubForges, type ForgeAnswer } from './base';

const crates: any[] = JSON.parse(readFileSync(new URL('../../src/generated/crates.json', import.meta.url), 'utf8'));
export const crateRecord = (name: string) => crates.find((x) => x.name === name)!;
/** The origin of a release of the data (the latest by default). */
export const originOf = (name: string, version?: string) => {
  const c = crateRecord(name);
  return (version ? c.versions.find((v: any) => v.version === version) : c.versions[0]).origin;
};

/** files: path from the repository root → text, or a size in bytes for a file the page must not fetch. */
export type Repo = Record<string, string | { size: number }>;

const dirsOf = (paths: string[]) => [...new Set(paths.flatMap((p) => p.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/'))))];

/** The jsDelivr file list of `repo` (`?structure=tree`, nested directories): the same files as the GitHub tree (G2b). */
export function jsdelivrTree(repo: Repo): ForgeAnswer {
  type Entry = { name: string; type: 'file' | 'directory'; size?: number; files?: Entry[] };
  const root: Entry[] = [];
  for (const p of Object.keys(repo)) {
    const parts = p.split('/');
    let list = root;
    for (const dir of parts.slice(0, -1)) {
      let d = list.find((x) => x.type === 'directory' && x.name === dir);
      if (!d) { d = { name: dir, type: 'directory', files: [] }; list.push(d); }
      list = d.files!;
    }
    const f = repo[p];
    list.push({ name: parts[parts.length - 1], type: 'file', size: typeof f === 'string' ? Buffer.byteLength(f) : f.size });
  }
  return { body: JSON.stringify({ type: 'gh', name: 'repo', version: 'simulated', files: root }) };
}

/** Answers of GitHub for one repository at one ref: the trees API and raw.githubusercontent.com. `override` answers first (errors). */
export function stubGithub(projectPath: string, ref: string, repo: Repo, override?: (u: URL) => ForgeAnswer | null) {
  const paths = Object.keys(repo);
  stubForges((u) => {
    const o = override?.(u);
    if (o) return o;
    // the jsDelivr mirror (G2b) is refused unless a test answers it (jsdelivrTree): the GitHub-only tests keep their GitHub errors
    if (u.hostname === 'data.jsdelivr.com') return { status: 404, body: '{"message":"Not Found"}' };
    if (u.hostname === 'api.github.com' && u.pathname === `/repos/${projectPath}/git/trees/${encodeURIComponent(ref)}`) {
      const tree = [
        ...dirsOf(paths).map((p) => ({ path: p, mode: '040000', type: 'tree', sha: 'd' })),
        ...paths.map((p) => ({ path: p, mode: '100644', type: 'blob', sha: 'f', size: typeof repo[p] === 'string' ? Buffer.byteLength(repo[p] as string) : (repo[p] as { size: number }).size })),
      ];
      return { body: JSON.stringify({ sha: ref, tree, truncated: false }), headers: { 'x-ratelimit-remaining': '59' } };
    }
    const prefix = `/${projectPath}/${ref}/`;
    if (u.hostname === 'raw.githubusercontent.com' && u.pathname.startsWith(prefix)) {
      const path = u.pathname.slice(prefix.length).split('/').map(decodeURIComponent).join('/');
      const f = repo[path];
      if (typeof f === 'string') return { body: f, contentType: 'text/plain; charset=utf-8' };
      return { status: 404, body: '404: Not Found', contentType: 'text/plain' };
    }
    return null;
  });
}

/** Answers of GitLab (REST v4) for one project at one ref: the tree in pages of `perPage` (X-Next-Page), the raw files. */
export function stubGitlab(projectPath: string, ref: string, repo: Repo, perPage = 100) {
  const paths = Object.keys(repo);
  const all = [...dirsOf(paths).map((p) => ({ id: 'd', name: p.split('/').pop(), type: 'tree', path: p, mode: '040000' })),
    ...paths.map((p) => ({ id: 'f', name: p.split('/').pop(), type: 'blob', path: p, mode: '100644' }))];
  const api = `/api/v4/projects/${encodeURIComponent(projectPath)}/repository`;
  stubForges((u) => {
    if (u.hostname !== 'gitlab.com') return null;
    if (u.pathname === `${api}/tree` && u.searchParams.get('ref') === ref) {
      const page = Number(u.searchParams.get('page') ?? '1');
      const next = page * perPage < all.length ? String(page + 1) : '';
      return { body: JSON.stringify(all.slice((page - 1) * perPage, page * perPage)), headers: { 'x-next-page': next } };
    }
    const prefix = `${api}/files/`;
    if (u.pathname.startsWith(prefix) && u.pathname.endsWith('/raw') && u.searchParams.get('ref') === ref) {
      const f = repo[decodeURIComponent(u.pathname.slice(prefix.length, -'/raw'.length))];
      return typeof f === 'string' ? { body: f, contentType: 'text/plain; charset=utf-8' } : { status: 404, body: '{"message":"404 File Not Found"}' };
    }
    return null;
  });
}
