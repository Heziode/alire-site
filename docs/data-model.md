# Data model and emitted files

Pipeline: `scripts/build-data.mts` (Node 24 native type stripping, no flag needed) reads the alire-index
clone (`ALIRE_INDEX_DIR`, default `../.cache/alire-index` relative to `site/`), writes
`src/generated/{index,stats,crates}.json`, `public/api/v1/**` and `public/badges/**`. Astro pages import only
`src/generated/*.json`. All JSON is minified, ends with `\n`, keys in the order listed below. Generated
output is git-ignored and rebuilt every time (stale files are deleted first).

## Source layout
`index/<pp>/<crate>/<crate>-<version>.toml` (releases) and `<crate>-external.toml` (externals, no version).
Parsing: `scripts/lib/manifest.mts` (smol-toml). Any invalid manifest aborts the build with an error that
starts with the file path (name/dir mismatch, version/file-name mismatch, invalid TOML). The manifest `version`
may differ from the file name only when semantically equal (`20240224` vs `20240224.0.0`); the file name is canonical.

## Crate record (`/api/v1/crates/<name>.json`)
`schema_version` ("1.0"), then in order: `name`, `version` (latest or null for external-only), `versions[]`
(semver descending, prereleases below their release; each `{version, prerelease, available, origin, extra}`),
`description`, `long_description` (raw string, never transformed), `licenses` (raw, SPDX expression unsplit),
`tags`, `maintainers`, `maintainers_logins`, `authors`, `website`, `dependencies`, `dependents`, `external`,
`externals` (raw `[[external]]` tables), `provides` (raw), `forbids` (raw), `last_modified`, `freshness`,
`docs_url`, `source_link`.

* Metadata (description, tags, maintainers, ...) comes from the LATEST release only; external-only crates use the external manifest.
* `maintainers` and `authors` are `{name: string|null, email_obf: string|null}[]`. No plaintext e-mail is emitted
  anywhere (enforced by a test over all outputs). `email_obf` = rot18(base64(UTF-8(reverse(address)))), see `scripts/lib/obfuscate.mts`.
* `versions[].available` is false only for a literal `available = false`.
* `versions[].origin`: `{kind, url, repository, commit, hashes[], subdir, archive_name, binary, source_link}`;
  kind is `git|hg|svn` (url had `vcs+` prefix), `archive`, `platform-specific` (case() inside `[origin]`, adds `raw`) or `unknown`.
  `source_link` = `<repo>/tree/<commit>` for git origins on github.com / gitlab.com, otherwise the raw url.
* `versions[].extra`: every manifest key not modelled (build-switches, gpr-externals, actions, unknown keys...), raw.
* `dependencies` (latest release): `{name, version, condition?}`; `version` is the raw constraint string; `condition` is an
  AND-chain `[{on:"os", is:"macos"}, ...]` from `case()` blocks (branch keys kept verbatim, e.g. `homebrew|macports`, `...`).
  Non-string constraints give `version: null` plus `raw`.
* `dependents`: sorted names of crates whose latest release depends on this crate (conditional dependencies included).
* `last_modified` / `freshness`: `git log -1 --format="%H %cI" -- index/<pp>/<crate>`. If that commit is a shallow-clone
  boundary commit the answer is `null` + `"outside-window"`; no commit at all gives `null` + `"untracked"`; otherwise `"in-window"`.
* `docs_url` = `https://docs.ada.dev/<crate>/` (ASSUMPTION, see below).

## Other endpoints
* `/api/v1/index.json`: `schema_version, generated_at` (index HEAD commit date, not wall clock), `index_commit`, `index_branch`,
  `crate_count`, `crates[] {name, version, description, tags, logins}` sorted by name.
* `/api/v1/tags.json`: `{tag: count}` (count of crates whose latest release has the tag), code-point order (JS places integer-like keys first).
* `/api/v1/stats.json`: `schema_version, crates, releases, maintainers` (distinct logins, latest releases), `tags` (distinct).
* `/api/v1/search-index.json`: `{schema_version, docs[] {id (=name), name, description, tags, logins, version}}`.
* `/badges/<crate>.json`: captured byte format of https://alire.ada.dev/badges/<crate>.json: 4-space indent, keys
  `schemaVersion:1, label, message, logoSvg, color:"9cf"`, trailing newline. `message` = latest version, `""` for external-only crates
  (as live). `logoSvg` is `scripts/lib/badge-logo.svg`, extracted from the live response. Fixtures: `tests/fixtures/badges/`.

## Assumptions (UNSPECIFIED in docs)
* Field names/shape of crate JSON, index.json, tags.json, stats.json, search-index.json (docs 02/03 are absent).
* `meta.json` and `tombstones.json` (doc 11) are NOT emitted by this lot.
* docs URL pattern (digest has none; ecosystem profile shows the POC at alire-project.github.io/docs.ada.dev/c/<crate>).
* Deleted-crate badge ("removed") is not producible from a single index snapshot; not implemented.
* Dependency `condition` representation and `extra` raw preservation.
