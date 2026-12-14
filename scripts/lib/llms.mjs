// CDC G14 (RECOMMANDÉ, MAJ 2026-12-14): `llms.txt` at the root and a Markdown twin of every crate page, `crates/<name>.md`
// (name, description, install commands, key facts, README). Pure functions: the post-build step is scripts/write-llms.mjs.
// Same facts as the HTML page (src/components/crate/InstallCard.astro gives the install commands, the index gives the facts).
// Nothing here is a health, popularity or judged-recency signal: dates are the index's dates.

const list = (v) => (Array.isArray(v) ? v.join(', ') : typeof v === 'string' && v !== '' ? v : '');

/** The install commands of the crate page (InstallCard.astro): a toolchain is selected, a system package has none (alr does not install
 * it), executables are installed, libraries are added to a project. */
export function installCommands(name, executables = [], variant = 'source') {
  if (variant === 'toolchain') return [`alr toolchain --select ${name}`];
  if (variant === 'system') return [];
  return executables.length > 0 ? [`alr install ${name}`, `alr get ${name}`] : [`alr with ${name}`, `alr get ${name}`];
}

/** Markdown twin of a crate: one H1, the facts as a list, the install commands, then the README (its raw copy, when published). */
export function crateMarkdown(c, { readme = null, asOf = null } = {}) {
  const latest = c.versions?.[0] ?? null;
  const commands = installCommands(c.name, c.executables ?? [], c.variant ?? 'source');
  const facts = [
    `- Version: ${c.version}`,
    latest?.added_on ? `- Released: ${latest.added_on.slice(0, 10)}` : null,
    list(c.licenses) ? `- Licence: ${list(c.licenses)}` : null,
    c.tags?.length ? `- Tags: ${c.tags.map((t) => `#${t}`).join(' ')}` : null,
    c.os_available?.length ? `- Platforms: ${list(c.os_available)}` : null,
    c.source_link ? `- Source: ${c.source_link}` : null,
    asOf ? `- Index data as of: ${asOf}` : null,
    `- Web page: ${c.name}.html`,
  ].filter(Boolean);
  return [
    `# ${c.name}`,
    '',
    c.description ?? '',
    '',
    ...facts,
    '',
    '## Install',
    '',
    ...(commands.length > 0 ? ['```sh', ...commands, '```'] : ['This is a system package: alr does not install it, see the distribution packages on the crate page.']),
    '',
    '## README',
    '',
    readme ?? 'No README copy is published for this release.',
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
    ...crates.map((c) => `- [${c.name}](crates/${c.name}.md): ${c.description ?? 'no description'}`),
    '',
  ].join('\n');
}
