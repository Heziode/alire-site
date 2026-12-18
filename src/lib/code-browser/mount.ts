// Lot F2: the client of the Code page (/crates/<name>/code.html). Loaded ONLY by that route (src/pages/crates/[name]/code.astro, a module
// <script>), never by the README page. It finds the kit's CodeBrowser markup ([data-code-browser], src/lib/components/ui/code-browser), reads
// the release (`?version=`, else the latest), fetches the tree and the files from the forge (forges.ts) and renders them with textContent
// and DOM nodes only (no HTML parsing of any kind: the remote text is data; tools/lint-sinks.mjs checks this file). The file path is in the hash (`#path=src/a.adb`): shareable, and Back
// returns to the previous file. Every failure is shown in the page with the fallback links (view on the forge, download the archive).
import { adapterFor, ForgeError, MAX_FILE_BYTES, retryText, type FileResult, type ForgeAdapter, type TreeResult } from './forges';
import { FORGE_LABEL, describeSource, fileWebUrl, fromCompact, treeWebUrl, type CodeSource, type CompactOrigin } from './source';
import { languageOf, MAX_HIGHLIGHT_BYTES, MAX_HIGHLIGHT_LINES } from './languages';
import { buildTree, findNode, hashPath, makeCache, pathHash, type KV, type TreeNode } from './tree';

type Attrs = Record<string, string | undefined>;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: (Node | string | null | false)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined) e.setAttribute(k, v);
  for (const c of kids) if (c !== null && c !== false) e.append(c);
  return e;
}

/** 1.2 KB, 3.4 MB: the size of a file in the panel. */
export function sizeText(n: number | null): string {
  if (n === null) return 'size unknown';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

const QUOTA: Record<CodeSource['forge'], string> = {
  github: 'GitHub lets a browser without an account list 60 file trees per hour',
  gitlab: 'GitLab lets a browser without an account make 500 requests per minute',
  codeberg: 'Codeberg limits the requests of a browser without an account',
};

function storage(): KV | null {
  try { return window.sessionStorage; } catch { return null; }
}

export function mount(root: HTMLElement): void {
  const q = <T extends Element>(sel: string) => root.querySelector<T>(sel);
  const crate = root.dataset.crate ?? '';
  const latest = root.dataset.version ?? '';
  const base = root.dataset.base ?? '';
  const status = q<HTMLElement>('[data-code-status]')!;
  const content = q<HTMLElement>('[data-code-content]')!;
  const treeBox = q<HTMLElement>('[data-code-tree]')!;
  const crumbs = q<HTMLElement>('[data-code-crumbs]')!;
  const forgeLink = q<HTMLAnchorElement>('[data-code-forge]')!;
  const downloadLink = q<HTMLAnchorElement>('[data-code-download]')!;
  const cache = makeCache(storage());

  const say = (text: string) => { status.textContent = text; };
  const crateHref = `${base}crates/${encodeURIComponent(crate)}`;

  /** A message in the file panel (and in the tree panel when the tree itself failed), with the fallback links. */
  function showError(src: CodeSource | null, title: string, text: string, opts: { retry?: () => void; path?: string; inTree?: boolean } = {}): HTMLElement {
    const links = el('p', { class: 'code-error-links' });
    if (src) {
      const label = FORGE_LABEL[src.forge];
      links.append(el('a', { href: opts.path ? fileWebUrl(src, opts.path) : src.webUrl }, `View ${opts.path ? 'this file' : 'the code'} on ${label}`));
      links.append(el('a', { href: src.downloadUrl }, 'Download the archive'));
    }
    if (opts.retry) {
      const again = el('button', { type: 'button', 'data-code-retry': '' }, 'Try again');
      again.addEventListener('click', opts.retry);
      links.append(again);
    }
    const box = el('div', { role: 'alert', 'data-code-error': '' }, el('p', { class: 'code-error-title' }, title), el('p', {}, text), links);
    say(title);
    content.removeAttribute('aria-busy');
    content.replaceChildren(box);
    if (opts.inTree) treeBox.replaceChildren(el('p', { class: 'code-muted' }, 'No file list.'));
    return links;
  }

  function forgeErrorText(src: CodeSource, e: unknown, what: 'tree' | 'file'): { title: string; text: string; retry: boolean } {
    const label = FORGE_LABEL[src.forge];
    if (!(e instanceof ForgeError)) return { title: 'The code could not be shown', text: String(e instanceof Error ? e.message : e), retry: true };
    switch (e.kind) {
      case 'rate-limit':
        return { title: `${label} rate limit reached, ${retryText(e.retryAt)}`, text: `${QUOTA[src.forge]}. Meanwhile, read the code on ${label} or download the archive.`, retry: true };
      case 'not-found':
        return what === 'tree'
          ? { title: `${label} cannot find this source`, text: `The ${src.sourceKind === 'git' ? `commit ${src.ref.slice(0, 12)}` : `ref ${src.ref}`} of ${src.projectPath} is not on ${label}: it may have been removed, or the repository made private, renamed or deleted. (${e.message})`, retry: false }
          : { title: 'This file is not on the forge', text: `${e.message} The file list and the files disagree; read it on ${label}.`, retry: true };
      case 'offline':
        return { title: 'You are offline', text: `${e.message} The code is read from ${label} when you open it: reconnect, then try again.`, retry: true };
      case 'network':
        return { title: `${label} could not be reached`, text: `${e.message} A browser extension or the network may block it.`, retry: true };
      default:
        return { title: `${label} did not send the ${what === 'tree' ? 'file list' : 'file'}`, text: e.message, retry: true };
    }
  }

  // ---- which release ----
  let origins: CompactOrigin[] = [];
  try { origins = JSON.parse(root.dataset.origins ?? '[]'); } catch {
    showError(null, 'The releases of this page are unreadable', `The page data of ${crate} is damaged (data-origins is not JSON); rebuild the site.`, { inTree: true });
    return;
  }
  const asked = new URLSearchParams(location.search).get('version');
  const version = asked ?? latest;
  const entry = origins.map(fromCompact).find((o) => o.version === version);
  if (!entry) {
    showError(null, `No release ${version} of ${crate}`, `${crate} has no release ${version} in the index this site was built from.`, { inTree: true })
      .append(el('a', { href: `${crateHref}/code.html` }, `Code of the latest release (${latest})`), el('a', { href: `${crateHref}/versions.html` }, `Releases of ${crate}`));
    return;
  }
  if (!entry.source) {
    showError(null, `The source of ${crate} ${version} cannot be read here`, 'Its origin is not a git commit or a snapshot archive on GitHub, GitLab or Codeberg; the release page links to it.', { inTree: true })
      .append(el('a', { href: `${crateHref}/${encodeURIComponent(version)}.html` }, `Release page of ${crate} ${version}`), el('a', { href: `${crateHref}/code.html` }, `Code of the latest release (${latest})`));
    return;
  }
  const src: CodeSource = entry.source;
  const label = FORGE_LABEL[src.forge];
  if (version !== latest) {
    // another release: the provenance sentence, its note and the fallback links follow it
    const d = describeSource(src, crate, version);
    const line = q<HTMLElement>('[data-code-source]');
    if (line) line.textContent = d.line;
    let note = q<HTMLElement>('[data-code-note]');
    if (d.note) {
      if (!note && line) { note = el('p', { 'data-code-note': '' }); line.after(note); }
      if (note) note.textContent = d.note;
    } else note?.remove();
    root.setAttribute('data-code-version', version);
  }
  forgeLink.href = src.webUrl;
  forgeLink.textContent = `View on ${label}`;
  downloadLink.href = src.downloadUrl;

  const adapter: ForgeAdapter = adapterFor(src, (u, i) => fetch(u, i));
  const key = `${src.forge}:${src.projectPath}:${src.ref}`;
  let tree: TreeNode | null = null;
  const dirEls = new Map<string, HTMLDetailsElement>();
  const fileEls = new Map<string, HTMLAnchorElement>();
  let current: HTMLAnchorElement | null = null;
  let seq = 0; // the latest file request wins

  function cacheSet(k: string, v: unknown) {
    if (!cache.set(k, v)) root.setAttribute('data-code-cache', 'unavailable');
  }

  // ---- the tree (lazy: a folder's list is built when it is first opened) ----
  function list(nodes: TreeNode[], depth: number): HTMLUListElement {
    // the level of the list as an attribute (0 to 8, deeper stays 8): the kit's rules on ul[data-depth] set the indent inside each row,
    // so the hover fill and the focus ring cover the whole width of the tree. No style attribute anywhere (review F2 r1).
    const ul = el('ul', { role: 'list', 'data-depth': String(Math.min(depth, 8)) });
    for (const n of nodes) {
      if (n.type === 'dir') {
        const d = el('details', { 'data-path': n.path }, el('summary', {}, n.name));
        d.addEventListener('toggle', () => { if (d.open) fill(d, n, depth + 1); });
        dirEls.set(n.path, d);
        ul.append(el('li', {}, d));
      } else if (n.type === 'file') {
        const a = el('a', { href: pathHash(n.path), 'data-path': n.path }, n.name);
        fileEls.set(n.path, a);
        ul.append(el('li', {}, a));
      } else {
        ul.append(el('li', {}, el('span', { class: 'code-muted', 'data-path': n.path }, `${n.name} (submodule)`)));
      }
    }
    return ul;
  }
  function fill(d: HTMLDetailsElement, n: TreeNode, depth: number) {
    if (d.dataset.filled) return;
    d.dataset.filled = '1';
    d.append(n.children!.length ? list(n.children!, depth) : el('p', { class: 'code-muted code-empty' }, 'Empty folder'));
  }
  function reveal(path: string, isDir: boolean) {
    const parts = path.split('/').filter(Boolean);
    let acc = '';
    (isDir ? parts : parts.slice(0, -1)).forEach((p, i) => {
      acc = acc ? `${acc}/${p}` : p;
      const d = dirEls.get(acc);
      const n = tree && findNode(tree, acc);
      if (d && n) { fill(d, n, i + 1); d.open = true; }
    });
  }

  // ---- the path bar ----
  function crumbsFor(path: string, isDir: boolean) {
    const ol = el('ol');
    const parts = path.split('/').filter(Boolean);
    ol.append(el('li', {}, parts.length === 0 ? el('span', { 'aria-current': 'page' }, crate) : el('a', { href: '#' }, crate)));
    let acc = '';
    parts.forEach((p, i) => {
      acc = acc ? `${acc}/${p}` : p;
      const last = i === parts.length - 1;
      ol.append(el('li', {}, last ? el('span', { 'aria-current': 'page' }, isDir ? `${p}/` : p) : el('a', { href: pathHash(`${acc}/`) }, p)));
    });
    crumbs.replaceChildren(ol);
  }

  function markCurrent(path: string | null) {
    current?.removeAttribute('aria-current');
    current = path ? fileEls.get(path) ?? null : null;
    if (current) {
      current.setAttribute('aria-current', 'page');
      // bring it into view inside the tree's own scroll box only: the page itself never moves
      const r = current.getBoundingClientRect();
      const b = treeBox.getBoundingClientRect();
      if (r.top < b.top) treeBox.scrollTop -= b.top - r.top;
      else if (r.bottom > b.bottom) treeBox.scrollTop += r.bottom - b.bottom;
    }
  }

  // ---- the panel ----
  function showDir(node: TreeNode) {
    crumbsFor(node.path, true);
    markCurrent(null);
    // the folder's entries are in the tree (opened by reveal()): the panel does not list them again (no data shown twice)
    const n = node.children!.length;
    content.removeAttribute('aria-busy');
    content.replaceChildren(
      el('div', { class: 'code-file-head' }, el('span', { class: 'code-muted' }, `${n} ${n === 1 ? 'entry' : 'entries'}`),
        el('a', { href: treeWebUrl(src.forge, src.projectPath, src.ref, node.repoPath) }, `View folder on ${label}`)),
      el('p', { class: 'code-muted code-pad', 'data-code-folder': node.path }, n ? 'Choose a file in the list of files.' : 'Empty folder'),
    );
    say(`Folder ${node.path ? `${node.path}/` : `${crate}/`}: ${n} ${n === 1 ? 'entry' : 'entries'}.`);
  }

  async function showFile(node: TreeNode) {
    const mine = ++seq;
    crumbsFor(node.path, false);
    markCurrent(node.path);
    say(`Loading ${node.path}…`);
    // the previous file stays in place, dimmed, until this one arrives (no jump); an empty panel or an error shows a loading line
    if (!content.querySelector('.code-lines')) content.replaceChildren(el('p', { class: 'code-muted code-pad' }, `Loading ${node.name}…`));
    content.setAttribute('aria-busy', 'true');
    const fkey = `file:${key}:${node.repoPath}`;
    let res: FileResult | null = cache.get<FileResult>(fkey);
    if (!res) {
      try { res = await adapter.readFile(node.repoPath, node.size); } catch (e) {
        if (mine !== seq) return;
        const t = forgeErrorText(src, e, 'file');
        showError(src, t.title, t.text, { path: node.repoPath, retry: t.retry ? () => void showFile(node) : undefined });
        return;
      }
      if (res.kind === 'text' && res.text.length <= 200_000) cacheSet(fkey, res);
    }
    if (mine !== seq) return;
    content.removeAttribute('aria-busy');
    const lines = res.kind === 'text' ? res.text.split('\n') : [];
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
    const head = el('div', { class: 'code-file-head' },
      el('span', { class: 'code-muted' }, res.kind === 'text' ? `${lines.length} ${lines.length === 1 ? 'line' : 'lines'} · ${sizeText(res.size)}` : sizeText(res.size)),
      el('a', { href: fileWebUrl(src, node.repoPath) }, `View file on ${label}`),
      el('a', { href: adapter.rawUrl(node.repoPath) }, 'Raw file'));
    if (res.kind !== 'text') {
      const why = res.kind === 'binary'
        ? `${node.name} is a binary file (${sizeText(res.size)}): it is not shown here.`
        : `${node.name} is larger than ${sizeText(MAX_FILE_BYTES)} (${sizeText(res.size)}): it is not shown here.`;
      content.replaceChildren(head, el('p', { class: 'code-pad', 'data-code-skipped': res.kind }, `${why} Open the raw file or read it on ${label}.`));
      say(why);
      return;
    }
    const gutter = el('pre', { 'aria-hidden': 'true', class: 'code-gutter' });
    gutter.textContent = lines.map((_, i) => String(i + 1)).join('\n');
    const codeEl = el('code', {}, lines.join('\n'));
    const code = el('pre', { tabindex: '0', 'aria-label': `${node.path}, ${lines.length} lines, scrollable`, class: 'code-text', 'data-code-text': '' }, codeEl);
    // G2a: a file of a known language is coloured (colour() below); a file too large to colour says so and stays plain text
    const lang = languageOf(node.repoPath);
    const tooBig = res.size > MAX_HIGHLIGHT_BYTES || lines.length > MAX_HIGHLIGHT_LINES;
    const skipped = lang && tooBig ? el('p', { class: 'code-note', 'data-code-syntax': 'skipped' }, `${lang.label}: not coloured, the file is larger than ${sizeText(MAX_HIGHLIGHT_BYTES)} or ${MAX_HIGHLIGHT_LINES} lines. It is shown as plain text.`) : null;
    content.replaceChildren(head, ...(skipped ? [skipped] : []), el('div', { class: 'code-lines' }, gutter, code));
    say(`Showing ${node.path}: ${lines.length} ${lines.length === 1 ? 'line' : 'lines'}.`);
    if (lang && !tooBig) void colour(codeEl, res.text, lang.key, lang.label, mine);
  }

  /** G2a: the file shown, coloured: the tokens of syntax.ts as spans of the kit's classes (textContent-free DOM nodes, no HTML parsing). The
   * plain text stays until the colours are ready; a failure keeps it and says so; a late answer for a file no longer shown is dropped. */
  async function colour(codeEl: HTMLElement, text: string, key: string, label: string, mine: number) {
    try {
      const { highlight } = await import('./syntax');
      const runs = await highlight(text, key);
      if (mine !== seq) return;
      codeEl.replaceChildren(...runs.map((r) => (r.classes.length ? el('span', { class: r.classes.join(' ') }, r.text) : document.createTextNode(r.text))));
      codeEl.setAttribute('data-code-coloured', label);
    } catch (e) {
      if (mine !== seq) return;
      const why = e instanceof Error ? e.message : String(e);
      content.querySelector('.code-lines')?.before(el('p', { class: 'code-note', 'data-code-syntax': 'failed' }, `${label}: the colours could not be applied (${why}). It is shown as plain text.`));
    }
  }

  function route() {
    if (!tree) return;
    seq++; // every route change invalidates a file still loading: its late answer must not replace this view (review F1 r1)
    const path = hashPath(location.hash);
    const node = findNode(tree, path);
    if (!node) {
      crumbsFor(path, path.endsWith('/'));
      markCurrent(null);
      showError(src, `No ${path} in this source`, `${crate} ${version} has no file or folder ${path}. The link may come from another release.`)
        .prepend(el('a', { href: '#' }, `Files of ${crate}`));
      return;
    }
    reveal(node.path, node.type === 'dir');
    if (node.type === 'dir') showDir(node);
    else if (node.type === 'file') void showFile(node);
    else showError(src, `${node.path} is a submodule`, 'A submodule is another repository: its files are not part of this source.', { path: node.repoPath });
  }

  async function load() {
    say(`Loading the file list from ${label}…`);
    content.setAttribute('aria-busy', 'true');
    treeBox.replaceChildren(el('p', { class: 'code-muted' }, 'Loading the file list…'));
    let res = cache.get<TreeResult>(`tree:${key}`);
    if (!res) {
      try { res = await adapter.listTree(); } catch (e) {
        const t = forgeErrorText(src, e, 'tree');
        showError(src, t.title, t.text, { inTree: true, retry: t.retry ? () => void load() : undefined });
        return;
      }
      cacheSet(`tree:${key}`, res);
    }
    const built = buildTree(res.entries, src.subdir);
    if (!built) {
      showError(src, `No folder ${src.subdir} at this ref`, `The manifest of ${crate} ${version} puts the crate in the folder ${src.subdir} of ${src.projectPath}, which ${label} does not list${res.truncated ? ' (its file list is partial)' : ''}.`, { inTree: true });
      return;
    }
    tree = built.root;
    treeBox.replaceChildren(list(tree.children!, 0));
    if (res.truncated) {
      treeBox.prepend(el('p', { class: 'code-note', 'data-code-truncated': '' }, `${label} sent a partial file list (the repository is very large): some files are missing here. `,
        el('a', { href: src.webUrl }, `Full tree on ${label}`)));
    }
    root.setAttribute('data-code-ready', String(built.files));
    route();
  }

  window.addEventListener('hashchange', route);
  void load();
}

export function mountAll(): void {
  document.querySelectorAll<HTMLElement>('[data-code-browser]').forEach(mount);
}
