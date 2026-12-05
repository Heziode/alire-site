// "Copy as Markdown": URL of the raw README copy that scripts/build-data.mts publishes next to the pages
// (public/readme-md/<crate>/<commit>.md, addresses masked), or null when none exists for this release.
// `index` is src/generated/readme-md.json (crate -> commits that have a copy). Subpath-safe: `root` is rootPrefix().
export function rawReadmeHref(root: string, index: Record<string, string[]>, crate: string, commit: string | null | undefined): string | null {
  if (!commit || !Object.hasOwn(index, crate) || !index[crate]!.includes(commit)) return null;
  return `${root}readme-md/${encodeURIComponent(crate)}/${commit}.md`;
}
