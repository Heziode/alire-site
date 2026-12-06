// Page-side access to the README data written by scripts/build-data.mts (src/generated/readme/<crate>.json: commit -> entry).
export interface ReadmeEntry { repository: string; commit: string; file: string; kind: 'markdown' | 'text'; sha256: string; bytes: number; html: string }

/** What a crate page shows (D-J36): 'long' (the manifest long description) > 'readme' (rendered, only when there is no long description) > 'none' (the link under it only). */
export function readmeView(readme: ReadmeEntry | null, longDescription: string | null): 'readme' | 'long' | 'none' {
  return longDescription ? 'long' : readme ? 'readme' : 'none';
}

/**
 * The entry of `commit` for `crate`, or null. `files` is an `import.meta.glob(<dir>/*.json, { import: 'default' })` (src/lib/readme-files.ts)
 * (it is empty when README rendering is off), `dir` the same directory as written in the glob. A crate or commit without an
 * entry is the normal case, never an error.
 */
export async function pinnedReadme(files: Record<string, () => Promise<unknown>>, dir: string, crate: string, commit: string | null | undefined): Promise<ReadmeEntry | null> {
  const load = Object.hasOwn(files, `${dir}${crate}.json`) ? files[`${dir}${crate}.json`] : undefined;
  if (!load || !commit) return null;
  const entries = (await load()) as Record<string, ReadmeEntry>;
  return Object.hasOwn(entries, commit) ? entries[commit]! : null;
}
