// CDC G14 (RECOMMANDÉ, MAJ 2026-12-14): `llms.txt` at the root and a Markdown twin of every crate page, `crates/<name>.md`
// (name, description, install commands, key facts, README). Pure functions: the post-build step is scripts/write-llms.mjs.
// Same facts as the HTML page (src/components/crate/InstallCard.astro gives the install commands, the index gives the facts).
// Nothing here is a health, popularity or judged-recency signal: dates are the index's dates.
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import { visit } from 'unist-util-visit';
import { parseFragment } from 'parse5';
import { pinnedUrl } from '../../src/lib/markdown.ts';

/** B1b-4: index text as ONE line of inert Markdown. Line breaks and runs of blanks become single spaces; markup characters are escaped. */
export function mdText(s) {
  return String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\\`*_\[\]<>|~]/g, '\\$&')
    .replace(/&(?=[#a-z0-9]+;)/gi, '\\&')
    .replace(/^([#>+-])/, '\\$1')
    .replace(/^(\d{1,9})([.)])(?=\s|$)/, '$1\\$2'); // "1. item" is an ordered list: the marker is escaped (B1b-r2-2)
}

const list = (v) => (Array.isArray(v) ? v.map((x) => mdText(x)).join(', ') : typeof v === 'string' && v !== '' ? mdText(v) : '');

/** The install commands of the crate page (InstallCard.astro): a toolchain is selected, a system package has none (alr does not install
 * it), executables are installed, libraries are added to a project. */
export function installCommands(name, executables = [], variant = 'source') {
  if (variant === 'toolchain') return [`alr toolchain --select ${name}`];
  if (variant === 'system') return [];
  return executables.length > 0 ? [`alr install ${name}`, `alr get ${name}`] : [`alr with ${name}`, `alr get ${name}`];
}

// B1b-2: a README's relative links and images resolve against the source repository at the pinned revision, as on the HTML page
// (src/lib/markdown.ts: pinnedUrl under the pinned blob base; relative images under the forge's raw base). A destination that leaves the
// repository, or has a scheme other than http(s)/mailto, keeps only its text.
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const SAFE_ABSOLUTE = /^(https?:|mailto:)/i;
/**
 * Rewrites a README for the Markdown twin, the same way as the HTML page (src/lib/markdown.ts): the README is PARSED (remark-parse +
 * remark-gfm, the site's own parser; raw HTML through parse5), and only the destination of each link, image and definition is replaced,
 * by its source offset. Everything else (code spans, fenced code, text, titles, the rest of the document) is copied byte for byte.
 *   - a fragment-only link (#install) stays as written: it names a section of this document;
 *   - an absolute http(s) or mailto destination stays; any other scheme keeps only its label;
 *   - a relative link resolves under the pinned blob base (`pinned.base`); a relative image under the forge's raw base
 *     (`pinned.imageBase`), or, with no raw base, to the pinned file as a link; a destination that leaves the repository keeps its label;
 *   - a definition used by an image reference takes the image rule, otherwise the link rule.
 * Overlapping edits (a link dropped to its label that holds an image) keep the outer one.
 */
export function absolutizeReadme(md, pinned = null) {
  const base = pinned?.base ?? null;
  const imageBase = pinned?.imageBase ?? null;
  const tree = unified().use(remarkParse).use(remarkGfm).parse(md);
  const off = (n) => n.position.start.offset;
  const end = (n) => n.position.end.offset;
  const imageIds = new Set();
  visit(tree, 'imageReference', (n) => imageIds.add(n.identifier));
  const edits = []; // { start, end, text }
  const labelSource = (node) => {
    const kids = node.children ?? [];
    return kids.length === 0 ? '' : md.slice(off(kids[0]), end(kids[kids.length - 1]));
  };
  // The destination of a `](` or `]:` marker: the raw span (without <> brackets), bracketed or not, parentheses balanced.
  const destSpan = (from, marker) => {
    let i = md.indexOf(marker, from);
    if (i < 0) return null;
    i += marker.length;
    while (i < md.length && /[ \t\n]/.test(md[i])) i++;
    if (md[i] === '<') {
      const close = md.indexOf('>', i);
      return close < 0 ? null : { start: i + 1, end: close, bracketed: true };
    }
    let j = i;
    let depth = 0;
    while (j < md.length) {
      const c = md[j];
      if (c === '\\') { j += 2; continue; }
      if (c === '(') depth++;
      else if (c === ')') { if (depth === 0) break; depth--; }
      else if (/\s/.test(c)) break;
      j++;
    }
    return { start: i, end: j, bracketed: false };
  };
  const hrefText = (href) => (/[()\s]/.test(href) ? `<${href}>` : href);
  // The span's text becomes the href; a destination with parentheses or spaces is written in <>, unless the author's <> already wraps it.
  const destEdit = (span, href) => ({ start: span.start, end: span.end, text: span.bracketed ? href : hrefText(href) });
  // A relative reference under `b`, or null when it must not be linked.
  const under = (url, b) => (b ? pinnedUrl(url, b) : null);
  const drop = (node, text) => edits.push({ start: off(node), end: end(node), text });
  visit(tree, (node) => {
    if (node.type === 'link') {
      const url = node.url;
      if (url.startsWith('#') || SAFE_ABSOLUTE.test(url)) return;
      const href = SCHEME.test(url) ? null : under(url, base);
      if (!href) {
        drop(node, labelSource(node));
        return;
      }
      const kids = node.children ?? [];
      const span = destSpan(kids.length ? end(kids[kids.length - 1]) : off(node) + 1, '](');
      if (span && span.end <= end(node)) edits.push(destEdit(span, href));
    } else if (node.type === 'image') {
      const url = node.url;
      const alt = node.alt ?? '';
      if (SCHEME.test(url)) {
        if (!SAFE_ABSOLUTE.test(url)) drop(node, alt);
        return;
      }
      if (imageBase === null) {
        // no raw base for this forge: a link to the pinned file, not an image
        const href = under(url, base);
        drop(node, href ? `[${alt}](${hrefText(href)})` : alt);
        return;
      }
      const href = under(url, imageBase);
      const span = href ? destSpan(off(node), '](') : null;
      if (href && span && span.end <= end(node)) edits.push(destEdit(span, href));
      else drop(node, alt);
    } else if (node.type === 'definition') {
      const url = node.url;
      if (url.startsWith('#') || SAFE_ABSOLUTE.test(url)) return;
      const asImage = imageIds.has(node.identifier) && imageBase !== null;
      const href = SCHEME.test(url) ? null : under(url, asImage ? imageBase : base);
      if (!href) {
        drop(node, '');
        return;
      }
      const span = destSpan(off(node), ']:');
      if (span && span.end <= end(node)) edits.push(destEdit(span, href));
    } else if (node.type === 'html') {
      edits.push(...htmlEdits(node, md, off(node), imageBase));
    }
  });
  // Apply, outer edits first: an edit inside an already applied range is dropped.
  let out = '';
  let cursor = 0;
  for (const e of edits.sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (e.start < cursor) continue;
    out += md.slice(cursor, e.start) + e.text;
    cursor = e.end;
  }
  return out + md.slice(cursor);
}

/** Raw HTML of a README (<img src>): parsed with parse5, with source locations. An image whose src cannot be resolved is removed;
 * otherwise its src is replaced under the raw base (a relative path), or kept (an absolute http(s) URL). */
function htmlEdits(node, md, offset, imageBase) {
  const raw = md.slice(offset, node.position.end.offset);
  const edits = [];
  const walk = (n) => {
    for (const c of n.childNodes ?? []) {
      if (c.tagName === 'img' && c.sourceCodeLocation) {
        const src = c.attrs.find((a) => a.name === 'src')?.value ?? '';
        const loc = c.sourceCodeLocation;
        let url = null;
        if (SCHEME.test(src)) url = SAFE_ABSOLUTE.test(src) ? src : null;
        else if (imageBase) url = pinnedUrl(src, imageBase);
        if (url === null) edits.push({ start: offset + loc.startTag.startOffset, end: offset + loc.startTag.endOffset, text: '' });
        else if (url !== src && loc.attrs?.src) {
          const a = loc.attrs.src;
          edits.push({ start: offset + a.startOffset, end: offset + a.endOffset, text: `src="${url}"` });
        }
      }
      walk(c);
    }
  };
  walk(parseFragment(raw, { sourceCodeLocationInfo: true }));
  return edits;
}

/** Markdown twin of a crate: one H1, the facts as a list, the install commands, then the README (its raw copy, when published, with its
 * relative references made absolute against `pinned`, the release's pinned bases: pinnedBases of scripts/lib/readme.mts, or null). */
export function crateMarkdown(c, { readme = null, asOf = null, pinned = null } = {}) {
  const latest = c.versions?.[0] ?? null;
  const commands = installCommands(c.name, c.executables ?? [], c.variant ?? 'source');
  const facts = [
    `- Version: ${c.version}`,
    latest?.added_on ? `- Released: ${latest.added_on.slice(0, 10)}` : null,
    list(c.licenses) ? `- Licence: ${list(c.licenses)}` : null,
    c.tags?.length ? `- Tags: ${c.tags.map((t) => `#${mdText(t)}`).join(' ')}` : null,
    c.os_available?.length ? `- Platforms: ${list(c.os_available)}` : null,
    c.source_link ? `- Source: ${c.source_link}` : null,
    asOf ? `- Index data as of: ${asOf}` : null,
    `- Web page: ${c.name}.html`,
  ].filter(Boolean);
  return [
    `# ${c.name}`,
    '',
    mdText(c.description),
    '',
    ...facts,
    '',
    '## Install',
    '',
    ...(commands.length > 0 ? ['```sh', ...commands, '```'] : ['This is a system package: alr does not install it, see the distribution packages on the crate page.']),
    '',
    '## README',
    '',
    readme === null ? 'No README copy is published for this release.' : absolutizeReadme(readme, pinned),
    '',
  ].join('\n');
}

/** llms.txt (https://llmstxt.org): a title, a summary, then one line per crate of this build (the ones with a Markdown twin). */
export function llmsTxt(crates, { asOf = null } = {}) {
  return [
    '# Alire',
    '',
    '> The package manager and crate registry for Ada and SPARK. Each crate below has a Markdown page with its description, install commands and README.',
    '',
    `Index data as of ${asOf ?? 'the build date'}. Install with \`alr with <crate>\` or \`alr get <crate>\`.`,
    '',
    '## Crates',
    '',
    ...crates.map((c) => `- [${c.name}](crates/${c.name}.md): ${mdText(c.description) || 'no description'}`),
    '',
  ].join('\n');
}
