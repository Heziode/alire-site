// Alire user documentation -> HTML (the /docs/ section). Pure functions; scripts/build-docs.mts does the I/O.
// Legacy contract (Jekyll + kramdown): /docs/ is ONE page that concatenates INDEX_ORDER with a TOC; heading ids are
// kramdown's auto ids. We keep that page and add one page per doc/**/*.md (/docs/<name>.html) for the files the
// legacy index never included. Rendering reuses the sanitized remark/rehype pipeline of src/lib/markdown.ts.
import { posix } from 'node:path';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import { visit } from 'unist-util-visit';
import { rawHtmlAsText } from '../../src/lib/markdown.ts';
import { highlightCode, sortedCounts } from '../../src/lib/highlight.ts';
import { encodeEmail } from './obfuscate.mts';
import { INLINE_TAGS, decodeAll, emailHits, maskEmails, scanEmails } from './emails.mts';

/** Sections of the legacy /docs/ page, in order (alire.ada.dev docs/index.md `include_relative` list). */
export const INDEX_ORDER = ['introduction', 'getting-started', 'toolchains', 'publishing', 'catalog-format-spec', 'settings', 'policies', 'user-changes'];

export interface Heading { depth: number; id: string; text: string }
export interface RenderResult {
  html: string;
  headings: (Heading & { slug: string })[];
  warnings: string[];
  imagesReplaced: number;
  /** doc-relative paths of non-md files the rendered output references */
  assetsUsed: string[];
  /** internal links with a fragment: [page-relative target slug or '' for the index, fragment] */
  fragmentLinks: { from: string; target: string; hash: string }[];
}

/** kramdown (2.x) basic_generate_id + dedupe: strip leading non-letters, keep [a-zA-Z0-9 -], spaces -> '-', lowercase. */
export function kramdownId(text: string, used: Map<string, number>): string {
  // kramdown's typographic pass turns -- / --- / ... into non-ASCII symbols before the id is cut: they vanish from the id
  // (not inside a closed code span, where kramdown leaves the text alone)
  const typo = text.split(/(`[^`]*`)/).map((seg, i) => (i % 2 ? seg : seg.replace(/-{2,3}|\.\.\./g, ''))).join('');
  let id = typo.replace(/^[^a-zA-Z]+/, '').replace(/[^a-zA-Z0-9 -]/g, '').replace(/ /g, '-').toLowerCase();
  if (id === '') id = 'section';
  const seen = used.get(id);
  if (seen === undefined) { used.set(id, 0); return id; }
  used.set(id, seen + 1);
  return `${id}-${seen + 1}`;
}

function nodeText(n: any): string {
  if (typeof n.value === 'string') return n.value;
  return (n.children ?? []).map(nodeText).join('');
}

/** Same mechanism as the crate pages (rot18 + reverse + base64, revealed by public/assets/site.js on click). */
function emailButton(addr: string) {
  return {
    type: 'element', tagName: 'button',
    properties: { type: 'button', hidden: true, dataEmailObf: encodeEmail(addr), className: ['rounded', 'border', 'border-border', 'px-1.5', 'py-0.5', 'text-xs', 'hover:border-primary'] },
    children: [{ type: 'text', value: 'Show email' }],
  };
}
const isButton = (n: any) => n.type === 'element' && n.tagName === 'button' && n.properties?.dataEmailObf !== undefined;
/** one button per address (several addresses of one encoded token are separated by a space) */
const buttons = (addrs: string[]): any[] => addrs.flatMap((a, i) => (i ? [{ type: 'text', value: ' ' }, emailButton(a)] : [emailButton(a)]));

/** Neutral stand-in for an address in heading-derived strings (page titles, TOC) and in non-URL attribute values. */
export const EMAIL_PLACEHOLDER = '[email]';
/** hast names of the attributes holding a URL: an address in one of them (other than a mailto: link) drops the attribute. */
const URL_ATTRS = new Set(['href', 'src', 'srcSet', 'cite', 'action', 'formAction', 'poster', 'longDesc', 'background', 'ping', 'itemId', 'codeBase', 'data']);

/** Text of a hast node as the per-block gate reads it: inline elements are transparent, any other element is a break. */
function flatText(n: any): string {
  if (n.type === 'text') return n.value;
  if (n.type === 'element' && !INLINE_TAGS.has(n.tagName)) return '\n';
  return (n.children ?? []).map(flatText).join('');
}

/**
 * Split-node addresses (`alice**@**example.org`): the concatenated text of each run of inline content of a block is
 * scanned with the shared detector; the children a match spans are replaced by plain text (before / after the address)
 * + the button. Formatting of those children is lost (accepted). Single-node addresses were replaced by the text pass.
 */
function obfuscateRuns(node: any) {
  if (!Array.isArray(node.children)) return;
  const out: any[] = [];
  let run: any[] = [];
  const flush = () => { out.push(...fixRun(run)); run = []; };
  for (const c of node.children) {
    if (c.type === 'text' || (c.type === 'element' && INLINE_TAGS.has(c.tagName))) run.push(c);
    else { flush(); obfuscateRuns(c); out.push(c); }
  }
  flush();
  node.children = out;
}
function fixRun(run: any[]): any[] {
  for (const s of scanEmails(run.map(flatText).join('')).reverse()) {
    const texts = run.map(flatText);
    const offs: number[] = [];
    let o = 0;
    for (const t of texts) { offs.push(o); o += t.length; }
    const i = offs.findLastIndex((x, k) => x <= s.start && texts[k]!.length > 0), j = offs.findLastIndex((x) => x < s.end);
    const before = texts[i]!.slice(0, s.start - offs[i]!), after = texts[j]!.slice(s.end - offs[j]!);
    run.splice(i, j - i + 1, ...(before ? [{ type: 'text', value: before }] : []), ...buttons(s.addrs), ...(after ? [{ type: 'text', value: after }] : []));
  }
  return run;
}

/**
 * rehype plugin. Every e-mail address -- any form the shared detector (scripts/lib/emails.mts) knows: plain, Unicode/IDN,
 * entity- or percent-encoded, split across inline nodes -- in text (also inside code) and every mailto: link becomes a
 * click-to-reveal button. An address in any other attribute is removed: URL attributes are dropped (the link text
 * stays), other attributes (title, alt...) get EMAIL_PLACEHOLDER; each case is reported through `warn`.
 * Reserved example domains (RFC 2606/6761) are left alone.
 */
export function obfuscateEmails(opts: { warn?: (msg: string) => void } = {}) {
  const warn = opts.warn ?? (() => {});
  const attrs = (el: any) => {
    for (const [k, v] of Object.entries(el.properties ?? {})) {
      if (k === 'dataEmailObf' || typeof v === 'boolean' || typeof v === 'number' || v === null || v === undefined) continue;
      const val = Array.isArray(v) ? v.join(' ') : String(v);
      if (scanEmails(val).length === 0) continue;
      if (URL_ATTRS.has(k)) { delete el.properties[k]; warn(`<${el.tagName}> ${k} holds an e-mail address: attribute dropped`); }
      else { el.properties[k] = maskEmails(val, EMAIL_PLACEHOLDER); warn(`<${el.tagName}> ${k} holds an e-mail address: replaced by ${EMAIL_PLACEHOLDER}`); }
    }
  };
  // GFM email autolinks (<a@b.org>, bare a@b.org) are cut by GFM's narrower local-part rule (o'brien@x -> o' + link to
  // brien@x): unwrap every mailto: link whose text is its own address back into text, merged with its neighbours, so
  // the shared detector sees the whole address.
  const unwrapAutolinks = (parent: any) => {
    if (!Array.isArray(parent.children)) return;
    const out: any[] = [];
    for (const c of parent.children) {
      const href = c.type === 'element' && c.tagName === 'a' && typeof c.properties?.href === 'string' ? c.properties.href : '';
      const auto = /^mailto:/i.test(href) && c.children.length === 1 && c.children[0].type === 'text' && decodeAll(href.slice(7)) === c.children[0].value;
      const node = auto ? { type: 'text', value: c.children[0].value } : c;
      if (!auto) unwrapAutolinks(c);
      const prev = out[out.length - 1];
      if (node.type === 'text' && prev?.type === 'text') out[out.length - 1] = { type: 'text', value: prev.value + node.value };
      else out.push(node);
    }
    parent.children = out;
  };
  return (tree: any) => {
    unwrapAutolinks(tree);
    const walk = (parent: any) => {
      const out: any[] = [];
      for (const child of parent.children ?? []) {
        if (child.type === 'element' && child.tagName === 'a' && typeof child.properties?.href === 'string' && /^mailto:/i.test(child.properties.href)) {
          const addrs = scanEmails(child.properties.href.slice(7)).flatMap((x) => x.addrs);
          walk(child);
          if (addrs.length === 0) { attrs(child); out.push(child); continue; } // reserved example address: an ordinary link
          const autolink = child.children.length > 0 && child.children.every(isButton); // <a@b.c>: the text WAS the address
          out.push(...(autolink ? [] : [...child.children, { type: 'text', value: ' ' }]), ...buttons(addrs));
        } else if (child.type === 'text') {
          let last = 0;
          for (const s of scanEmails(child.value)) {
            if (s.start > last) out.push({ type: 'text', value: child.value.slice(last, s.start) });
            out.push(...buttons(s.addrs));
            last = s.end;
          }
          if (last === 0) out.push(child);
          else if (last < child.value.length) out.push({ type: 'text', value: child.value.slice(last) });
        } else {
          if (child.type === 'element') attrs(child);
          walk(child);
          out.push(child);
        }
      }
      parent.children = out;
    };
    walk(tree);
    obfuscateRuns(tree);
  };
}

/** Replaces each address of a raw text file (any form) by a pointer to the rendered page (raw copies must not expose emails). */
export const hideEmailsInRaw = (text: string, page: string) => maskEmails(text, `[email hidden — see ${page}]`);

const schema = { ...defaultSchema, clobber: [], clobberPrefix: '' } as typeof defaultSchema; // keep kramdown ids verbatim

export interface Section { slug: string; source: string }
export interface Ctx {
  /** every page slug ('AEPs/aep-0001') */
  pages: Set<string>;
  /** non-md files under doc/ (relative paths), copied verbatim to /docs/ */
  assets: Set<string>;
}

/**
 * Render one or several sections as one document. `index` = the legacy single page (sections concatenated, ids deduped
 * across all of them, headings demoted one level under the page's own <h1>, links between sections become fragments).
 */
export function renderDocument(sections: Section[], ctx: Ctx, opts: { index: boolean; demote?: boolean; firstIds?: Map<string, string> }): RenderResult {
  const sep = '\n\n';
  const source = sections.map((s) => s.source).join(sep);
  const starts: { slug: string; at: number }[] = [];
  let off = 0;
  for (const s of sections) { starts.push({ slug: s.slug, at: off }); off += s.source.length + sep.length; }
  const sectionOf = (offset: number) => { let cur = starts[0]!.slug; for (const s of starts) if (s.at <= offset) cur = s.slug; return cur; };
  const inDoc = new Set(sections.map((s) => s.slug));

  const warnings: string[] = [];
  const headings: (Heading & { slug: string })[] = [];
  const fragmentLinks: RenderResult['fragmentLinks'] = [];
  let imagesReplaced = 0;
  const assetsUsed = new Set<string>();
  const used = new Map<string, number>();

  const rewrite = (url: string, from: string): string => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('/') || url.startsWith('#') || url === '') return url;
    const m = /^([^#?]*)(\?[^#]*)?(#.*)?$/.exec(url)!;
    const path = m[1]!, query = m[2] ?? '', hash = m[3] ?? '';
    const joined = posix.normalize(posix.join(posix.dirname(from), path));
    const rel = (t: string) => posix.relative(opts.index ? '.' : posix.dirname(from), t) || '.';
    if (ctx.assets.has(joined)) { assetsUsed.add(joined); return rel(joined) + query + hash; }
    const slug = joined.replace(/\.md$/, '');
    if (!ctx.pages.has(slug)) { warnings.push(`${from}: link to unknown page '${maskEmails(url, EMAIL_PLACEHOLDER)}'`); return url; }
    if (hash) fragmentLinks.push({ from, target: slug, hash: hash.slice(1) });
    if (opts.index && inDoc.has(slug)) {
      const frag = hash ? hash : opts.firstIds?.get(slug) ? `#${opts.firstIds.get(slug)}` : '';
      return frag || './';
    }
    return `${rel(slug)}.html${query}${hash}`;
  };

  const remarkDocs = () => (tree: any) => {
    visit(tree, 'heading', (node: any) => {
      const kids = node.children ?? [];
      const a = kids[0]?.position?.start?.offset, b = kids[kids.length - 1]?.position?.end?.offset;
      const raw = a !== undefined && b !== undefined ? source.slice(a, b) : nodeText(node);
      // heading-derived strings (id, TOC, page title) never carry an address: '[email]' stands in (a heading without
      // an address is untouched, so its kramdown anchor is unchanged); the heading body itself gets the button
      const id = kramdownId(maskEmails(raw, EMAIL_PLACEHOLDER), used);
      node.data = { ...(node.data ?? {}), hProperties: { id } };
      headings.push({ depth: node.depth, id, text: maskEmails(nodeText(node).trim(), EMAIL_PLACEHOLDER), slug: sectionOf(node.position.start.offset) });
    });
    visit(tree, ['link', 'definition'], (node: any) => {
      if (typeof node.url === 'string') node.url = rewrite(node.url, sectionOf(node.position?.start?.offset ?? 0));
    });
    // Off-origin images (shields.io badges) are not loaded: no third-party requests. Replaced by their alt text.
    // Reference-style images (![alt][ref] / ![ref]) are resolved against their definition first, then handled alike.
    const defs = new Map<string, string>();
    visit(tree, 'definition', (d: any) => { if (!defs.has(d.identifier)) defs.set(d.identifier, d.url); });
    const offOrigin = (u: string) => /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(u);
    visit(tree, ['image', 'imageReference'], (node: any, i: number | undefined, parent: any) => {
      if (i === undefined || !parent) return;
      const url = node.type === 'image' ? node.url : defs.get(node.identifier);
      const alt = node.alt || 'image';
      if (url === undefined) return; // mdast only builds imageReference nodes for defined references
      if (offOrigin(url)) {
        imagesReplaced++;
        const label = { type: 'text', value: alt };
        parent.children[i] = parent.type === 'link' || parent.type === 'linkReference' ? label : { type: 'link', url, children: [label] };
      } else {
        parent.children[i] = { type: 'image', url: node.type === 'image' ? rewrite(url, sectionOf(node.position?.start?.offset ?? 0)) : url, alt: node.alt, title: node.title };
      }
    });
  };

  const demote = () => (tree: any) => {
    if (!(opts.demote ?? opts.index)) return;
    visit(tree, 'element', (n: any) => {
      const m = /^h([1-6])$/.exec(n.tagName);
      if (m) n.tagName = `h${Math.min(6, Number(m[1]) + 1)}`;
    });
  };

  // scrollable code blocks must be keyboard-reachable (WCAG 2.1.1; axe scrollable-region-focusable)
  const focusablePre = () => (tree: any) => {
    visit(tree, 'element', (n: any) => { if (n.tagName === 'pre') n.properties = { ...n.properties, tabIndex: 0 }; });
  };

  const unknownLanguages = new Map<string, number>();
  const parser = unified().use(remarkParse).use(remarkGfm);
  const tree = parser.parse(source);
  const proc = unified()
    .use(remarkGfm)
    .use(rawHtmlAsText)
    .use(remarkDocs)
    .use(remarkRehype)
    .use(rehypeSanitize, schema)
    .use(highlightCode, { unknown: unknownLanguages })
    .use(demote)
    .use(focusablePre)
    .use(obfuscateEmails, { warn: (m: string) => warnings.push(`${sections.length === 1 ? sections[0]!.slug : '/docs/'}: ${m}`) })
    .use(rehypeStringify);
  const out = proc.stringify(proc.runSync(tree) as any);
  for (const [id, n] of Object.entries(sortedCounts(unknownLanguages))) warnings.push(`${sections.length === 1 ? sections[0]!.slug : '/docs/'}: code language "${id}" has no grammar: ${n} block(s) left plain`);
  const html = String(out);
  // backstop: the gate's own check (scripts/lib/emails.mts) on the output; the address itself is not printed (CI logs)
  const left = emailHits(html).length;
  if (left) throw new Error(`docs: ${left} plaintext e-mail address(es) survived rendering`);
  return { html, headings, warnings, imagesReplaced, assetsUsed: [...assetsUsed].sort(), fragmentLinks };
}

/** First heading id per section (for index links that carry no fragment): from a first render of the index. */
export function firstIdsOf(headings: { id: string; slug: string }[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const h of headings) if (!m.has(h.slug)) m.set(h.slug, h.id);
  return m;
}

/** "AEP 1: Sample ..." from the `AEP:` and `Title:` lines of an AEP header block; null when absent. */
export function aepTitle(source: string): string | null {
  const n = /^\s*AEP:\s*(\d+)\s*$/m.exec(source)?.[1];
  const t = /^\s*Title:\s*(.+?)\s*$/m.exec(source)?.[1];
  return n && t ? maskEmails(`AEP ${n}: ${t}`, EMAIL_PLACEHOLDER) : null;
}

/** Raw doc files that keep a published URL: the `/docs/<path>.md` lines of the legacy inventory (stable-URL invariant). */
export function rawDocsInInventory(inventory: string): string[] {
  return inventory.split('\n').map((l) => l.trim()).filter((l) => /^\/docs\/.+\.md$/.test(l)).map((l) => l.slice('/docs/'.length)).sort();
}
