// CDC G14 (RECOMMANDÉ, MAJ 2026-12-14): `llms.txt` at the root and a Markdown twin of every crate page, `crates/<name>.md`
// (name, description, install commands, key facts, README). Pure functions: the post-build step is scripts/write-llms.mjs.
// Same facts as the HTML page (src/components/crate/InstallCard.astro gives the install commands, the index gives the facts).
// Nothing here is a health, popularity or judged-recency signal: dates are the index's dates.
import { pinnedUrl } from '../../src/lib/markdown.ts';

/** B1b-4: index text as ONE line of inert Markdown. Line breaks and runs of blanks become single spaces; markup characters are escaped. */
export function mdText(s) {
  return String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\\`*_\[\]<>|~]/g, '\\$&')
    .replace(/&(?=[#a-z0-9]+;)/gi, '\\&')
    .replace(/^([#>+-])/, '\\$1');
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
/** The absolute URL of a README reference, or null when it must not be linked (unsafe, or it leaves the repository). */
function resolveRef(dest, base) {
  if (SCHEME.test(dest)) return SAFE_ABSOLUTE.test(dest) ? dest : null;
  return base ? pinnedUrl(dest, base) : null;
}

/** Rewrites a README's inline links and images, reference definitions and <img src> to absolute pinned URLs. Regex based: a link inside a
 * code block is rewritten too (the twin is a reading copy, not a renderer). */
export function absolutizeReadme(md, pinned = null) {
  const base = pinned?.base ?? null;
  const imageBase = pinned?.imageBase ?? null;
  const image = (label, dest) => {
    if (SCHEME.test(dest)) return SAFE_ABSOLUTE.test(dest) ? `![${label}](${dest})` : label;
    if (imageBase) {
      const url = pinnedUrl(dest, imageBase);
      return url ? `![${label}](${url})` : label;
    }
    const url = resolveRef(dest, base); // no raw base for this forge: a link to the pinned file, not an image
    return url ? `[${label}](${url})` : label;
  };
  const link = (label, dest) => {
    const url = resolveRef(dest, base);
    return url ? `[${label}](${url})` : label;
  };
  return md
    .replace(/(!?)\[([^\]]*)\]\(\s*<?([^)\s>]*)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g, (m, bang, label, dest) =>
      dest === '' ? m : bang ? image(label, dest) : link(label, dest))
    .replace(/^(\s*)\[([^\]]+)\]:\s*(\S+).*$/gm, (m, indent, id, dest) => {
      const url = resolveRef(dest, base);
      return url ? `${indent}[${id}]: ${url}` : '';
    })
    .replace(/<img\b[^>]*?\bsrc="([^"]*)"[^>]*>/gi, (m, src) => {
      const url = SCHEME.test(src) ? (SAFE_ABSOLUTE.test(src) ? src : null) : imageBase ? pinnedUrl(src, imageBase) : null;
      return url ? m.replace(`src="${src}"`, `src="${url}"`) : '';
    });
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
