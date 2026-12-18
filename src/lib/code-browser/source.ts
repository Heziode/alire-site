// Lot F2 (Code tab): which pinned sources the browser can read, decided at BUILD time from the origin of a release. Pure module: the data
// API (src/lib/theme-data.ts) calls it for every release, and the client (src/lib/code-browser/mount.ts) rebuilds the source of another
// release from its compact form (`?version=`). Readable = the forge answers its tree and file APIs to a browser on another origin (CORS
// `*`, probed 2026-12-17): github.com (api.github.com + raw.githubusercontent.com), gitlab.com (REST v4), codeberg.org (Forgejo API v1).
//   (1) a git origin on one of those three hosts, pinned to a full commit;
//   (2) an ARCHIVE origin whose URL is a snapshot the forge builds from a ref of the repository (github.com/<o>/<r>/archive/<ref>.zip,
//       …/archive/refs/tags/<tag>.tar.gz, …/archive/<ref>/<name>.zip, gitlab.com/<p>/-/archive/<ref>/<name>.tar.gz,
//       codeberg.org/<o>/<r>/archive/<ref>.tar.gz): the tree is read from the forge at that ref. The index pins the ARCHIVE by its
//       hash; what the browser reads is the forge's tree at the same ref, not checked against that hash (the page says so).
// Everything else is not readable: release assets (…/releases/download/…), other hosts (sr.ht, SourceForge, Savannah, chiselapp…),
// bzip2 files, external and platform-specific origins. Those crates get no Code tab.

export type Forge = 'github' | 'gitlab' | 'codeberg';
export const FORGE_LABEL: Record<Forge, string> = { github: 'GitHub', gitlab: 'GitLab', codeberg: 'Codeberg' };

/** The hosts the Code page's script fetches from: its CSP connect-src (scripts/write-headers.mjs), nothing else. data.jsdelivr.com: the
 * GitHub file list is asked there when the GitHub API has failed (G2b, forges.ts). */
export const CODE_CONNECT_HOSTS: readonly string[] = ['https://api.github.com', 'https://raw.githubusercontent.com', 'https://gitlab.com', 'https://codeberg.org', 'https://data.jsdelivr.com'];

/** A readable pinned source: where the browser reads the tree and the files of one release. */
export interface CodeSource {
  forge: Forge;
  /** Owner (GitHub, Codeberg) or namespace, with its sub-groups (GitLab: `ada23/bindings`). */
  owner: string;
  repo: string;
  /** `<owner>/<repo>`: the GitLab project path, the GitHub and Codeberg full name. */
  projectPath: string;
  /** The commit (git origin) or the ref of the snapshot (archive origin: a tag or a branch name, as in its URL). */
  ref: string;
  /** Root of the crate inside the repository (`origin.subdir`, normalised: no `./`, no trailing `/`), '' for the root. */
  subdir: string;
  sourceKind: 'git' | 'archive-snapshot';
  /** The forge's own page of the tree at `ref` (and `subdir`). */
  webUrl: string;
  /** The archive of the index (archive origins only), else null. */
  archiveUrl: string | null;
  /** Its file name (the manifest's archive-name, else the last segment of the URL); null for a git origin. */
  archiveName: string | null;
  /** What "Download archive" links to: the index archive, or the forge's zip of the commit for a git origin. */
  downloadUrl: string;
}

const SEGMENT = /^[A-Za-z0-9._-]+$/;
const COMMIT = /^[0-9a-f]{40}$/;
/** A ref as it appears in a snapshot URL: tag and branch characters, no empty, `.` or `..` segment, no leading `-`. */
const REF = /^[A-Za-z0-9._+][A-Za-z0-9._+\-/]*$/;
const okSegment = (s: string) => SEGMENT.test(s) && s !== '.' && s !== '..';
const okRef = (s: string) => REF.test(s) && !s.split('/').some((p) => p === '' || p === '.' || p === '..');

/** `origin.subdir` as a path under the repository root: '' (root), `a/b`; null when it leaves the root or holds an odd character. */
export function normalizeSubdir(subdir: string | null | undefined): string | null {
  if (subdir == null) return '';
  const parts = subdir.trim().split('/').filter((p) => p !== '' && p !== '.');
  if (parts.some((p) => p === '..' || /[\\\0]/.test(p))) return null;
  return parts.join('/');
}

const HOSTS: Record<string, Forge> = { 'github.com': 'github', 'gitlab.com': 'gitlab', 'codeberg.org': 'codeberg' };

function httpsUrl(raw: string): URL | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || u.search || u.hash) return null;
  return u;
}

/** Forge, owner, repo of a repository URL (`git+https://github.com/o/r.git`, `https://gitlab.com/g/sub/p`), or null. */
export function parseRepoUrl(raw: string): { forge: Forge; owner: string; repo: string } | null {
  const u = httpsUrl(raw.replace(/^git\+/, ''));
  const forge = u ? HOSTS[u.hostname] : undefined;
  if (!u || !forge) return null;
  const parts = u.pathname.replace(/\/+$/, '').replace(/\.git$/, '').split('/').slice(1);
  if (parts.length < 2 || !parts.every(okSegment)) return null;
  if (forge !== 'gitlab' && parts.length !== 2) return null; // GitHub and Codeberg: exactly owner/repo
  if (parts.includes('-')) return null; // a GitLab route (/-/tree/…), not a project
  return { forge, owner: parts.slice(0, -1).join('/'), repo: parts[parts.length - 1] };
}

const SNAPSHOT_EXT = /\.(?:tar\.gz|zip)$/;

/** The forge, project and ref of a snapshot archive URL, or null (a release asset, another host, another format). */
export function parseSnapshotUrl(raw: string): { forge: Forge; owner: string; repo: string; ref: string } | null {
  const u = httpsUrl(raw);
  const forge = u ? HOSTS[u.hostname] : undefined;
  if (!u || !forge) return null;
  let path: string;
  try { path = decodeURIComponent(u.pathname); } catch { return null; }
  if (forge === 'gitlab') {
    // /<group>[/<sub>…]/<project>/-/archive/<ref>/<name>.<ext>: the ref is everything between archive/ and the file name
    const m = /^\/(.+)\/-\/archive\/(.+)\/([^/]+)$/.exec(path);
    if (!m || !/\.(?:tar\.gz|tar\.bz2|tar|zip)$/.test(m[3])) return null;
    const parts = m[1].split('/');
    if (parts.length < 2 || !parts.every(okSegment) || !okRef(m[2])) return null;
    return { forge, owner: parts.slice(0, -1).join('/'), repo: parts[parts.length - 1], ref: m[2] };
  }
  // GitHub, Codeberg: /<o>/<r>/archive/<rest>
  const m = /^\/([^/]+)\/([^/]+)\/archive\/(.+)$/.exec(path);
  if (!m || !okSegment(m[1]) || !okSegment(m[2])) return null;
  const rest = m[3];
  let ref: string;
  if (forge === 'github' && /^refs\/(?:tags|heads)\//.test(rest)) {
    // …/archive/refs/tags/<tag>.zip (GitHub answers it with the snapshot of that tag)
    if (!SNAPSHOT_EXT.test(rest)) return null;
    ref = rest.replace(/^refs\/(?:tags|heads)\//, '').replace(SNAPSHOT_EXT, '');
  } else if (forge === 'github' && rest.includes('/')) {
    // …/archive/<ref>/<name>.zip: GitHub redirects to the snapshot of <ref> (probed 2026-12-17: archive/v26.0.0/xdiff-26.0.0.zip →
    // codeload …/zip/refs/tags/v26.0.0); the file name only names the download
    const i = rest.indexOf('/');
    const file = rest.slice(i + 1);
    if (!SNAPSHOT_EXT.test(file) || file.includes('/')) return null;
    ref = rest.slice(0, i);
  } else {
    if (!SNAPSHOT_EXT.test(rest)) return null;
    ref = rest.replace(SNAPSHOT_EXT, '');
  }
  if (!okRef(ref)) return null;
  return { forge, owner: m[1], repo: m[2], ref };
}

const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');

/** True for a full commit id (the pinned ref of a git origin). */
export const isCommit = (ref: string): boolean => COMMIT.test(ref);

/** The forge's page of a directory (or of the root) at the source's ref; `path` from the repository root. Codeberg names the kind of
 * ref in the URL: a commit, else a tag (a snapshot ref is a tag in every archive origin of the index). */
export function treeWebUrl(forge: Forge, projectPath: string, ref: string, path: string): string {
  const tail = path ? `/${enc(path)}` : '';
  switch (forge) {
    case 'github': return `https://github.com/${projectPath}/tree/${enc(ref)}${tail}`;
    case 'gitlab': return `https://gitlab.com/${projectPath}/-/tree/${enc(ref)}${tail}`;
    case 'codeberg': return `https://codeberg.org/${projectPath}/src/${isCommit(ref) ? 'commit' : 'tag'}/${enc(ref)}${tail}`;
  }
}

/** The forge's page of one file (path from the repository root). */
export function fileWebUrl(src: CodeSource, path: string): string {
  switch (src.forge) {
    case 'github': return `https://github.com/${src.projectPath}/blob/${enc(src.ref)}/${enc(path)}`;
    case 'gitlab': return `https://gitlab.com/${src.projectPath}/-/blob/${enc(src.ref)}/${enc(path)}`;
    case 'codeberg': return `https://codeberg.org/${src.projectPath}/src/${isCommit(src.ref) ? 'commit' : 'tag'}/${enc(src.ref)}/${enc(path)}`;
  }
}

function zipOf(forge: Forge, projectPath: string, repo: string, commit: string): string {
  switch (forge) {
    case 'github': return `https://github.com/${projectPath}/archive/${commit}.zip`;
    case 'gitlab': return `https://gitlab.com/${projectPath}/-/archive/${commit}/${repo}-${commit}.zip`;
    case 'codeberg': return `https://codeberg.org/${projectPath}/archive/${commit}.zip`;
  }
}

/** The origin fields read here (scripts/lib/deps.mts Origin). */
export interface OriginLike { kind: string; url: string | null; commit: string | null; subdir: string | null; archive_name?: string | null }

/** The readable source of a release, or null when the Code tab cannot read it (see the header of this file). */
export function codeSourceOf(origin: OriginLike | null | undefined): CodeSource | null {
  if (!origin || !origin.url) return null;
  const subdir = normalizeSubdir(origin.subdir);
  if (subdir === null) return null;
  if (origin.kind === 'git') {
    const repo = parseRepoUrl(origin.url);
    if (!repo || !origin.commit || !COMMIT.test(origin.commit)) return null;
    const projectPath = `${repo.owner}/${repo.repo}`;
    return {
      ...repo, projectPath, ref: origin.commit, subdir, sourceKind: 'git',
      webUrl: treeWebUrl(repo.forge, projectPath, origin.commit, subdir),
      archiveUrl: null, archiveName: null, downloadUrl: zipOf(repo.forge, projectPath, repo.repo, origin.commit),
    };
  }
  if (origin.kind === 'archive') {
    const snap = parseSnapshotUrl(origin.url);
    if (!snap) return null;
    const projectPath = `${snap.owner}/${snap.repo}`;
    const last = new URL(origin.url).pathname.split('/').pop() ?? '';
    return {
      forge: snap.forge, owner: snap.owner, repo: snap.repo, projectPath, ref: snap.ref, subdir, sourceKind: 'archive-snapshot',
      webUrl: treeWebUrl(snap.forge, projectPath, snap.ref, subdir),
      archiveUrl: origin.url, archiveName: origin.archive_name || decodeURIComponent(last), downloadUrl: origin.url,
    };
  }
  return null;
}

/** The provenance sentence of the Code page (server-rendered for the latest release, rewritten by the client for `?version=`), and for
 * an archive snapshot the sober note that the files are not checked against the index's hash of the archive. */
export function describeSource(src: CodeSource, crate: string, version: string): { line: string; note: string | null } {
  const where = `${src.projectPath} on ${FORGE_LABEL[src.forge]}`;
  const folder = src.subdir ? `, folder ${src.subdir}` : '';
  if (src.sourceKind === 'git') {
    return { line: `${crate} ${version}: git commit ${src.ref.slice(0, 12)} of ${where}${folder}.`, note: null };
  }
  return {
    line: `${crate} ${version}: source archive ${src.archiveName}, read from ${where} at ${src.ref}${folder}.`,
    note: `The index pins the archive by its hash; these files are read from the repository at the same ref and are not checked against that hash.`,
  };
}

/** Compact form of a release's origin for the Code page (`?version=`): [version, kind, url, commit, subdir, archive_name]. The client
 * rebuilds the CodeSource with codeSourceOf (fromCompact): the rule is the same on both sides. */
export type CompactOrigin = [string, string, string, string | null, string | null, string | null];

export function compactOrigin(version: string, origin: OriginLike): CompactOrigin {
  return [version, origin.kind, origin.url ?? '', origin.commit ?? null, origin.subdir ?? null, origin.archive_name ?? null];
}

export function fromCompact(c: CompactOrigin): { version: string; source: CodeSource | null } {
  const [version, kind, url, commit, subdir, archive_name] = c;
  return { version, source: codeSourceOf({ kind, url, commit, subdir, archive_name }) };
}
