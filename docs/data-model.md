# Data model and emitted files

Pipeline: `scripts/build-data.mts` (Node 24 native type stripping, no flag needed) reads the alire-index
clone (`ALIRE_INDEX_DIR`, default `../.cache/alire-index` relative to `site/`), writes
`src/generated/{index,stats,crates,tombstones,dependents,build}.json`, `public/api/v1/**` and `public/badges/**`. Astro pages import only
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
`docs_url`, `source_link`, then (additive, schema 1.0) `variant`, `executables`, `maintainer_count`,
`system_packages`, `toolchain`, `provided_to`, `indexed_since` (see "Variants" below), `os_available` (additive, T5: see "Search" below), `provided` (additive, lot F6: see "Dependents via provides" below). `versions[]` also carries `added_on`.
* `tags` are normalized once when the manifests are loaded (`normalizeTags` in `scripts/lib/model.mts`, dette/008): trimmed, lowercased, empty ones dropped, duplicates merged (first occurrence kept). `facets.json`, `tags.json`, the tag pages, the crate-page chips and `tagSlug()` therefore share one key per tag. Before T5 a tag spelled `Ada` or ` ada ` was published as written.

* Metadata (description, tags, maintainers, ...) comes from the LATEST release only; external-only crates use the external manifest.
* `maintainers` and `authors` are `{name: string|null, email_obf: string|null}[]`. No plaintext e-mail is emitted
  anywhere (enforced by a test over all outputs). `email_obf` = rot18(base64(UTF-8(reverse(address)))), see `scripts/lib/obfuscate.mts`.
* `versions[].available` is false only for a literal `available = false`.
* `versions[].origin`: `{kind, url, repository, commit, hashes[], subdir, archive_name, binary, source_link, repository_href, source_href, readme_href}`;
  kind is `git|hg|svn` (url had `vcs+` prefix), `archive`, `platform-specific` (case() inside `[origin]`, adds `raw`) or `unknown`.
  `source_link` = `<repo>/tree/<commit>` for git origins on github.com / gitlab.com, otherwise the raw url.
* `versions[].extra`: every manifest key not modelled (build-switches, gpr-externals, actions, unknown keys...), raw.
* `dependencies` (latest release): `{name, version, condition?}`; `version` is the raw constraint string; `condition` is an
  AND-chain `[{on:"os", is:"macos"}, ...]` from `case()` blocks (branch keys kept verbatim, e.g. `homebrew|macports`, `...`).
  Non-string constraints give `version: null` plus `raw`.
* `dependents`: sorted names of crates whose latest release depends on this crate (conditional dependencies included).
* `/api/v1/dependents.json` ("Used by", `scripts/lib/dependents.mts`): `{schema_version, method, crates, via_provides_method, via_provides}` (the last two: lot F6, below). `method` is the plain-words sentence shown
  on every crate page (`data-method="dependents"`); `crates` maps EVERY live crate name (code-point order) to `{direct, transitive}`, two sorted name lists.
  Definition: only the latest release of each crate is read; a crate X is a direct dependent of Y when that release declares Y, whatever the version
  constraint and in any case() branch (conditional dependencies count); `transitive` is the closure of that relation (any chain), so it contains `direct`;
  a crate is never listed under itself (self-dependency, cycles); names not in the index (removed crates, virtual crates such as `gnat`) have no entry and
  link nothing, so a crate that depends on a removed crate is listed under no removed crate. The per-crate `dependents` field above is the older direct list
  (same as `direct` except that it keeps a crate that depends on itself); legacy crate JSON is unchanged. The crate page reads `src/generated/dependents.json`
  (same content) and shows both counts, the direct list and the indirect-only list; a list longer than 40 shows the first 40 and the rest in a `<details>`
  (no JS, the full count is always in the heading and the summary). Output is deterministic (tested byte-for-byte).
  Observation, not a test (index a690a2d, 2026-12-05; direct/transitive): gnatcoll 31/59, hal 30/61, xmlada 13/63, aaa 10/11, ada_caser 0/0. Obtained with
  `buildDependents(buildCrates(readIndex(<clone>/index)))`. `tests/unit/dependents.test.mts` checks invariants only, because the live index moves.
* **Dependents via provides** (lot F6, CDC C42; `scripts/lib/dependents.mts` `buildViaProvides`, tests `tests/unit/via-provides.test.mts`). Two keys are
  ADDED after `crates` in `dependents.json`: `via_provides_method` (the plain-words rule shown above the section, `data-method="via-provides"`) and
  `via_provides`, which maps each live crate that provides a name (17 at index a690a2d) to `{groups: [{name, versions, dependents, unchecked, unmet}], total}`.
  `crates` is unchanged: every existing count (Used by, `sort:dependents`, Most used) stays the DIRECT count.
  - Provided names = crate record field `provided` (`[{name, versions}]`, sorted by name): the names of the latest release's `provides` plus, for a
    toolchain, what its externals provide (the rule of `src/lib/providers.ts` `providersOf`, used by the Dependencies tab); `versions` = every version a
    release of the crate declares for that name (`name=version` in ANY release's `provides`, newest first); `[]` when none is declared (`gnat_external`:
    the compiler's version is detected on the user's system).
  - For a crate P and a name N it provides (N != P): the crates X != P whose LATEST release declares N (the release rule of direct dependents), in any
    case() branch, and that are not direct dependents of P (a crate is listed once, under Direct). X's constraint is met when a version in `versions`
    satisfies it (`scripts/lib/semver.mts` `satisfies`: `* any = /= > >= < <= ^ ~`, a bare version = exactly it, `&` and `|` with parentheses; `^` = not lower, same
    major, `~` = not lower, same major.minor, with no special case for 0.x: the catalog-format-spec says "`^0.2` will still mean any release
    below `1.0`"). With several declarations of N in X (case() branches), one met declaration is enough. Met -> `dependents`; unparsable constraint, or no
    declared version -> `dependents` AND `unchecked`; no declared version meets any declaration -> `unmet` (`{name, constraint}`, listed apart, NOT
    counted). `total` = distinct names over the groups' `dependents`. A name nobody depends on keeps a group with empty lists.
  - Index a690a2d: gnat_native 115 via gnat (18 versions; `asis` gnat =2019 unmet), gnat_external 116 (all unchecked), gnat_arm_elf 115, ppag 0
    (`gnoga_ppag`, no consumer), the a0b_* platform crates 0 to 2. No crate of that index is both a direct dependent and a consumer of a provided name.
  - `provided_to` (toolchains) is DERIVED from this data (one source of truth, orchestrator decision B, 2026-12-17): direct + via provides
    (met or unchecked) + unmet, three disjoint lists (gnat_native 117 = 1 + 115 + 1; gnat_arm_elf 154 = 38 + 115 + 1). Its set is the one the
    older rule gave (every consumer of the crate or of what it provides). The crate page prints no count from it: the Toolchain section links
    to the Dependents page, where the crates are counted (`tests/unit/variants.test.mts`).
* `last_modified` / `freshness`: `git log -1 --format="%H %cI" -- index/<pp>/<crate>`. If that commit is a shallow-clone
  boundary commit the answer is `null` + `"outside-window"`; no commit at all gives `null` + `"untracked"`; otherwise `"in-window"`.
* `versions[].added_on`: RFC 3339 date of the commit that FIRST added the release manifest (`git log --name-status`, one pass over
  the whole clone, `scripts/lib/history.mts`; re-adds ignored). `null` when the manifest predates the clone window (shallow-boundary
  commits list every file as added and are skipped, never reported as a date). Rendering (`src/lib/dates.ts`): `null` -> "date unknown
  (before indexed history)"; date < 2020-09-01 (the 2019/2020 mass imports) -> "before Sep 2020 (index migration)"; else the UTC day.
  `available = false` releases are flagged "⊘ withdrawn" and stay listed.
* `indexed_since`: earliest `added_on`, but ONLY when every release of the crate has a date (otherwise an older, undated release
  would make "since X" false) -> `null` (rendered "date unknown (before indexed history)"). With the depth-50 clone this is `null` for most crates.
* `docs_url` = `https://docs.ada.dev/<crate>/` (ASSUMPTION, see below).

## Variants (crate page)
`variant` = `toolchain` | `system` (no release, externals only) | `source`; tombstones are separate records (below).
* **Toolchain rule** (the index has no explicit field): the latest release or an external `provides` the virtual crate `gnat`
  (gnat_native, gnat_*_elf, gnat_external) OR the crate is `gprbuild`. 9 crates today. Doc 11 says "~16 toolchains": that figure also counts
  the other prebuilt-binary tools (gnatprove, gnatcov, *_bin, gprconfig_kb, lithophane), which are ordinary source crates here (they are added
  with `alr with`, not selected with `alr toolchain`). `toolchain` = `{provides[], targets[], hosts[]}`; `targets` only from the `gnat_<target>`
  naming convention (`arm-elf`, `x86_64-elf`, `native (host)`), `hosts` = `case(os)` keys of the latest origin. `provided_to` = sorted crates whose
  LATEST release depends on the toolchain or on a virtual crate it provides (`gnat`), never itself; `[]` for non-toolchains.
* **System packages**: `system_packages[]` = `{on, branch, packages[]}` from `[[external]] kind = "system"` (`on` = case() selector, `branch` = the
  verbatim key such as `debian|ubuntu`, `...` = any other). Other external kinds (version-output, hint) contribute no rows. A crate with releases
  AND externals (gprbuild, ncursesada) keeps both; the page labels the external part "System package (external)".
* **Install flavour**: `executables` = `executables` of the latest release; non-empty -> `alr install` + `alr get`, empty -> `alr with` + `alr get`;
  system and toolchain pages never show `alr with/get` (toolchains: `alr toolchain --select <name>`).
* **SPARK**: manifests have NO declarative SPARK field. SPARK is just the `spark` tag (case-folded) of the latest release: there is no separate flag, field or chip; everything links to and filters on `#spark`
  (the crate page shows it as its ordinary `#spark` tag chip; the legacy `is:spark` / `is:spark-declared` query terms are read as `#spark`): a maintainer declaration, never proof.
* `maintainer_count` = max(#maintainers, #maintainers-logins) of the latest release. Emails are never printed.
* `origin.readme_href` = `<repository>/tree/<commit>` for git origins on github.com / gitlab.com, via `safeUrl()`; the page links it ("README at pinned
  commit"). Kept on every page, whatever follows: the README rendering below is an addition, never a replacement of this link.

## README at the pinned commit (increment 4)
What the crate and release pages show for the README, and how it gets there. Code: `scripts/lib/readme*.mts`, `src/lib/markdown.ts`
(`renderReadme*`), `src/components/crate/Readme.astro`.

* **Which releases**: the latest release of every source crate whose origin is `git` with a 40-hex `commit` on a trusted host (`github.com`,
  `gitlab.com`; the host is matched EXACTLY on the parsed URL: `https://github.com@evil.tld/..` and `github.com.evil.tld` are refused). Archive
  origins have no commit and stay link-only; so do other hosts (`untrusted_host`). Older releases show their README only when the cache still
  holds the entry fetched while they were the latest (the cache keeps an entry for as long as the release exists in the index).
* **Fetch** (data step, no separate job yet, no token, no secret): the URL is built from parsed components (`owner/repo` `^[A-Za-z0-9_.-]+$`,
  commit `^[0-9a-f]{40}$`, file name from the allow-list `README.md, README.markdown, README.rst, README.txt, README`) on the forge's raw host
  (`raw.githubusercontent.com`, or `gitlab.com/<o>/<r>/-/raw/`). Same-host https redirects only, at most 2. gzip or identity only. The body is
  capped at 512 KB of DECODED bytes while it streams (a gzip bomb is cut when it passes the cap). A body under 256 bytes that is just a path
  (a symlink served as text) is `not_found`. A live build fetches only what the cache lacks, at most `README_FETCH_MAX` crates per build
  (default 300), one request per `README_FETCH_DELAY_MS` (default 1000); after 5 consecutive transport failures the fetch stops for that build.
  Fixture builds (`ALIRE_FETCH_FIXTURE`) never touch the network.
* **Cache** `../.cache/external/readme/<crate>/<commit>/{meta.json,raw}`: the RAW bytes + `sha256` + a status (`ok`, `not_found`, `too_large`,
  `fetch_failed`), never HTML. A damaged entry (bytes not matching their sha256) is deleted and fetched again. `not_found` / `too_large` are
  final (a commit is immutable), `fetch_failed` is retried after 24 h. Entries of a release or crate that is gone, and of a link-only crate,
  are deleted by the build.
* **Render** (every build, from the cached bytes, in a worker thread with a 5 s timeout; D-J28): `.md`/`.markdown` as GFM; the HTML inside it is
  parsed by a real parser (`rehype-raw`, parse5; no regex touches markup) and sanitized by an explicit allow-list (`readmeSchema` in
  `src/lib/markdown.ts`). Tags kept: `p a img strong em code pre ul ol li h1-h6 table thead tbody tr th td blockquote br hr span div sup sub
  figure figcaption`. Any other tag is REMOVED, never escaped: `script style iframe svg math object embed noscript template textarea` with
  their content, the rest (`b`, `details`, `center`...) keeping their text. Attributes: `a` href (+ `rel` forced to `nofollow ugc noopener
  noreferrer`), `img` src alt width height (`loading`, `decoding`, `referrerpolicy` are written by the renderer), `class` only on `code` and only
  `language-[a-z0-9+#-]+` (kept for syntax highlighting), `id` on `a`, `li` and headings (prefixed, first occurrence wins: in-page links and
  footnotes need it); nothing else (no `on*`, `style`, `align`...). Links: `https`/`http`/`mailto`/relative after entity decoding; relative
  links resolve under `<repo>/blob/<commit>/` and may not leave it. Every `id` and in-page `#fragment` carries `user-content-`, headings are
  demoted (h1 -> h3). Task-list checkboxes become `[x]` / `[ ]` text. Anything else than Markdown is escaped preformatted text. Addresses go
  through `obfuscateEmails`.
* **Images** (D-J28, supersedes D-J23/D-J24: nothing is copied, fetched or published by the build). Rules in `readmeImages`
  (`src/lib/markdown.ts`), hosts in `src/lib/readme-forges.ts` (also read by the CSP and by `tools/check-third-party.mjs`):
  absolute `https` image on `github.com`, `gitlab.com`, `codeberg.org`, `sourceforge.net`, `sourceforge.io` or a subdomain of
  `sourceforge.io` -> `<img src loading="lazy" decoding="async" referrerpolicy="no-referrer">`; absolute on any other host (or `http`,
  credentials, a port) -> a link to it (text inside an already linked image; an empty alt reads "image"); relative -> the forge RAW url at the
  pinned commit (`github.com/<o>/<r>/raw/<sha>/<path>`, `gitlab.com/<o>/<r>/-/raw/<sha>/<path>`, `codeberg.org/<o>/<r>/raw/commit/<sha>/<path>`),
  or, where no raw url is built (SourceForge), a link to the pinned file; `data:` and `javascript:` sources are removed. A relative path is checked AS
  WRITTEN (`hidesTraversal`): a segment decoding to `.`/`..` (`%2e%2e`), to `/` or `\`, a backslash, malformed percent-encoding, or any
  `..` that leaves the repository drops the image to its alt text. CSP `img-src 'self' data: https://github.com https://gitlab.com
  https://codeberg.org https://sourceforge.net https://sourceforge.io` plus two additions the owner list cannot do without: `https://*.sourceforge.io`
  (a CSP host-source without a wildcard does not match `azip.sourceforge.io`) and `https://raw.githubusercontent.com` (`github.com/.../raw/...`
  answers 302 to it and a CSP applies to every redirect hop; an author's own absolute raw.githubusercontent.com image is still only a link).
  The policy is delivered as a `<meta http-equiv="Content-Security-Policy">` in every page (`scripts/write-headers.mjs`), the only form GitHub
  Pages (the host) allows: it sends no custom response header, so no `_headers` file is written. Visitors' browsers do contact the forge for
  these images (the accepted cost of D-J28). No image bytes are published by this site (`lint:dist` refuses a `dist/readme-assets/`).
  Kill switch / override: `readme_render = false` or a crate in `readme_link_only` emit no image (no README is rendered).
* **Status per crate** (`src/generated/readme-status.json`, no wall clock): `rendered`, `not_found`, `too_large`, `sanitizer_rejected` (parser
  error, timeout, NUL byte, output over 2 MB), `fetch_failed`, `pending` (not fetched yet: over the cap), `untrusted_host`, `no_git_origin`,
  `link_only` (override), `disabled` (kill switch). One README never fails the build: each problem is a status and a warning.
* **Switches** (`config/thresholds.toml`): `readme_render` (global kill switch; false = link-only pages from the next build, no fetch, no render)
  and `readme_link_only` (crate names; takedown override). See RUNBOOK section 7a.
* **Page**: fallback chain (D-J36) long description ("About") > rendered README (only when the manifest has no long description) > the "README at pinned commit" link, which is always shown. The release page (`/crates/<name>/<version>.html`) has no long description and shows the README of its commit. The README
  sits in a frame: "README from <repository>@<12 hex>, written by the author, not checked by Alire."

## Tombstones
Crates removed from the index. Sources: (1) `git log --no-renames --name-status` over `index/` in the clone window (a crate is tombstoned when a
manifest of it was deleted AND no manifest of it exists now; a deleted release of a live crate is not a crate tombstone), (2) `config/tombstones.toml`
(`[[tombstone]] name, removed_on, reason?, incident_url?`) for deletions outside the window; the override wins on date/reason/incident and the
git source still supplies `removed_commit`/`removed_versions`. An override naming a LIVE crate fails the build. Outputs:
* `/api/v1/tombstones.json`: `{schema_version, incidents_url, tombstones[] {name, removed_on, removed_commit, removed_versions[], source: "git"|"config", reason, incident_url}}`
  sorted by name; `incidents_url` = INCIDENTS.md of the built index branch.
* `/crates/<name>.html`: HTTP 200, `<meta name="robots" content="noindex">`, "Removed by index maintainers on <date>", incident links, no install, no badge copy.
* `/badges/<name>.json`: same bytes as a live badge, `message` = `removed` (`scripts/lib/badge.mts`).
* Absent from crates/, index.json, search-index.json, tags, stats and every `dependents` list (they are not in `crates` at all).
Degradation: no deletion history in a shallow window -> no git tombstones (never a guess); the override file covers the rest.

## Other endpoints
* `/api/v1/meta.json` = doc 11 BuildMeta (11:228-232), fields in that order, timestamps RFC 3339 UTC seconds:
  * `schema_version` "1.0"; `index_branch`; `index_commit` (index HEAD sha).
  * `index_synced_at`: when the index clone was last synced with its remote, NOT the index commit date. Evidence only (D15), see
    "Index sync time" below; `null` when there is none (`methods.index_synced_at` = `marker` | `fetch-head-mtime` | `unknown`).
    Env `INDEX_SYNCED_AT` pins it (method `marker`) in fixture builds only (`ALIRE_FETCH_FIXTURE`); set without a fixture it fails the build.
  * `alr_release`, `alr_release_at`, `docs_coverage_at`, `pr_list_at`: always `null` in 1a (alr releases API, docs list and pending-PR list are not
    wired, D14). `null` = "source not wired", never an invented value.
  * `built_at`: build time (env `BUILT_AT` pins it for reproducible runs/tests). `generator_commit`: HEAD of this repository (`null` if not a git checkout).
  * `counts`: `{crates, releases, tombstones}` (live crates, their releases, tombstones). `degraded`: `[]` in 1a (no upstream fetch exists, so
    none can fail; S6 entries arrive with the fetchers). `methods`: `{index_synced_at, release_dates: "index-first-add", dependents: "latest-release-direct"}`.
  * `served_revision`: the index commit the site serves. `last_matching_check_at`: last crate-CI check matching it; always `null` in 1a (no CI
    evidence). `expires_at` = `last_matching_check_at` + 48 h (11:231), hence `null` when there is no check: it is NEVER derived from `built_at`.
    `eligibility` (11:232): `unverified` when there is no matching check, else `current` while `built_at` < `expires_at`, else `expired`
    (`snapshotEligibility` in `scripts/lib/emit.mts`). 1a always emits `null, null, "unverified"`.
  * Wall-clock values (`built_at`, `index_synced_at`) live in meta.json and, in HTML, only in the `<time data-volatile>` elements of
    `/status.html` (D15, D-J45: every other page is byte-identical across builds of the same inputs; the footer only links to the status
    page). Two builds of the same index revision are byte-identical in all of `dist/` except `api/v1/meta.json` and those elements:
    `npm run test:determinism` (`scripts/check-determinism.mjs`) clones HEAD into the marked scratch directory
    `${TMPDIR:-/tmp}/alire-site-determinism/site` (same absolute path for both builds: Astro island uids hash it), builds twice with two
    `BUILT_AT`s and two `INDEX_SYNCED_AT`s (each distinct between A and B) and compares every byte; only meta.json `built_at` and
    `index_synced_at` and status.html's `<time datetime="ISO" data-volatile="synced|built">ISO</time>` may differ, so a leak of either
    clock fails the check (the legacy string scan is only a fast secondary check on real builds). The working checkout is never written; a dirty tree is
    refused unless `--allow-dirty` (replays tracked diffs and untracked non-ignored files). `tests/support/volatile.mjs` is strict: exactly
    one `built` and one `synced` (or a `data-sync-unknown` element), only inside the single `<section data-freshness>` of status.html,
    exact attributes, ISO-8601 UTC text equal to `datetime`; a marker on any other page, or anything else, fails. `tests/unit/freshness.test.mts` checks the data step, `tests/unit/volatile.test.mts` the normalizer.
  * Incremental build (D-J44): `experimental.incrementalBuild`; every `getStaticPaths` route returns a `cacheKey` (`src/lib/page-key.ts`) that
    covers all the generated data the page reads, since `src/integrations/incremental-data.mjs` keeps `src/generated/*.json` out of Astro's
    route dependency hash (code, templates and CSS stay in it). The cache keeps the pages as rendered, before the `astro:build:done` hooks and
    the post-build scripts, which therefore run once on every page of every build. `npm run test:incremental` (`scripts/check-incremental.mjs`,
    fixture mode, scratch clone like the determinism check) proves an incremental build equals a clean one after a data, a global and a
    template change, per-crate external inputs (CI, README, tombstone, docs degradation), SITE_URL and a corrupted cache entry. Cache:
    `ALIRE_ASTRO_CACHE_DIR`, else `node_modules/.astro`; delete it (or `npx astro build --force`) for a full render. Astro copies a cached
    page without checking it: `scripts/astro-cache.mjs` seals the cache after `astro build` (sha256 manifest inside it) and verifies it
    before the next one; any doubt discards its entries (full render, one warning line; dist/, incremental-build.json and the manifest only).
* **Declared-license graph** (lot F3, `scripts/lib/license-tree.mts` `buildLicenseGraph`, `src/generated/license-graph.json`, page data only,
  not in `public/api/v1`): `{releases: {"<crate>@<version>": {licenses: string[], deps: [{name, constraint, condition[], target}]}}, externals: string[]}`.
  Every dependency of every release (withdrawn ones included) is resolved ONCE, on its own: the newest release of the index whose version
  satisfies the constraint (`^`, `~`, relationals, `&`, `|`, `*`; no special 0.x case), pre-releases included as alr does, withdrawn releases
  (`available = false`) never, crate names case-insensitive. `target` = `release` (crate, version) · `external` (an `[[external]]`
  definition) · `virtual` (no release of that name satisfies, crates `provide` it: every provider, external ones included, sorted) ·
  `unresolved` (`bad-constraint`, `no-match`, `unknown-crate`, `removed`). `case()` dependencies are all kept with their condition. Not alr's
  joint solution (`tools/alr-oracle.mts` compares the two). The pages expand a release's tree from it (`licenseTree`, `src/lib/licenses.ts`);
  each page that prints a tree (Licenses tab, release page) or its summary (README tab, through `crateKeyInputs`) puts it in its `cacheKey`,
  since it reads other releases' manifests. About 10 ms in the data step for the 2 417 releases of the frozen index (770 KB of JSON).
* **Index sync time** (`index_synced_at`, `scripts/lib/git.mts` `readIndexSync`), first that applies:
  1. `<index clone>/.alire-synced-at`: one RFC 3339 UTC timestamp written by `scripts/sync-index.sh <dir> <branch> [url]` after a
     successful clone or fetch (atomic rename; a failed sync leaves the previous marker; excluded from the clone's `git status`) -> `marker`.
     A malformed marker fails the build. CI (`.github/workflows/ci.yml`) syncs the index with this script.
  2. mtime of the clone's `FETCH_HEAD` (any `git fetch`/`pull`, even an empty one) -> `fetch-head-mtime`.
  3. otherwise `null` -> `unknown`; `/status.html` then shows "unknown". The reflog and the build clock are NOT used: neither
     proves a sync happened.
* `/api/v1/index.json`: `schema_version, generated_at` (index HEAD commit date, not wall clock), `index_commit`, `index_branch`,
  `crate_count`, `crates[] {name, version, description, tags, logins}` sorted by name.
* `/api/v1/tags.json`: `{tag: count}` (count of crates whose latest release has the tag), code-point order (JS places integer-like keys first).
* `/api/v1/stats.json`: `schema_version, crates, releases, maintainers` (distinct logins, latest releases), `tags` (distinct).
* `/api/v1/search-index.json`: `{schema_version, docs[] {id (=name), name, description, tags, logins, version}}`.
* `/api/v1/search-minisearch.json`: the prebuilt MiniSearch index (`JSON.stringify(index)`; load with `MiniSearch.loadJSON(text, INDEX_OPTIONS)` from `src/lib/search/grammar.ts`). Its stored fields are the extended docs (see "Search"), so the page needs only this file.
* `/api/v1/facets.json`: `{schema_version, total, tags[], is[], target[], state[], os[]}` (`os` added in T5, after the existing fields), each `{value, count}` over all live crates, most frequent first, ties A-Z (the same `computeFacets` the page runs over the current result set).
* `/badges/<crate>.json`: captured byte format of https://alire.ada.dev/badges/<crate>.json: 4-space indent, keys
  `schemaVersion:1, label, message, logoSvg, color:"9cf"`, trailing newline. `message` = latest version, `""` for external-only crates
  (as live). `logoSvg` is `scripts/lib/badge-logo.svg`, extracted from the live response. Fixtures: `tests/fixtures/badges/`.
* `/badges/<crate>/state.json` (new URL; `/badges/<crate>.json` keeps meaning "latest version"): same shields endpoint layout and logo
  (`scripts/lib/badge.mts` `stateBadgeJson`), `label` = crate, `message` = `active` (live crate, colour `brightgreen`) or `removed`
  (tombstone, colour `lightgrey`). No SVG endpoint and no version-specific badge yet.
* `/api/v1/releases.json` (`scripts/lib/releases.mts`): `{schema_version, count, releases[] {crate, version, date, cacheKey, url}}`, every
  release of every live crate (the externals manifest is not a release), newest first by INSTANT of `date` (git writes committer offsets),
  undated last, ties by crate ascending then version descending. `date` = first add of the manifest in the index history (same value as
  `versions[].added_on`), `null` when it predates the history window (never the build time). `cacheKey` = sha256 hex of the canonical JSON
  (sorted keys) of the manifest table: changes iff the manifest content changes. `url` is relative to the file
  (`../../crates/<crate>/<version>.html`), so it resolves under any site prefix.
* `/feeds/releases.xml`: Atom 1.0, hand-written (`scripts/lib/atom.mts`, every text/attribute escaped; characters XML 1.0 forbids become U+FFFD).
  The 100 (`FEED_LIMIT`) newest DATED releases; undated ones are left out (the build warns with their number). `updated` = date of the newest
  entry, never the build time. Entry ids are `tag:alire.ada.dev,2020-09-01:release/<crate>/<version>` (absolute, stable across builds and hosts),
  feed id `tag:alire.ada.dev,2020-09-01:feeds/releases`; links are relative to the feed URL (RFC 4287 resolves them against it).
  The sitemap's `/feeds/updates.atom` and the per-crate/per-tag feeds are not built.
* **Release pages** `/crates/<crate>/<version>.html` (`src/pages/crates/[name]/[version].astro`, data `src/generated/releases.json` = one record per
  release). The URL is permanent (never reused); the page is NOT byte-immutable and gets the same cache policy as every other HTML page (no
  per-path rule: GitHub Pages applies its own cache policy to every page). It shows manifest facts, pinned source, dependencies, and, relative to the releases of the crate present in the index
  AT BUILD TIME: the previous and next release links, a "Not the latest version" banner (`role="note"`, text, with the link to the latest) on every
  release but the newest, and the diff vs the previous version in version order (`scripts/lib/manifest-diff.mts`: added/removed/changed manifest
  keys, dependencies added/removed/changed keyed by (name, condition); non-string constraints are kept and shown as canonical JSON; `version` and
  `depends-on` are not reported as key changes). The first release says so. Non-island: the same scripts as crate pages (shared `assets/site.js` +
  inline theme init from Base.astro), no framework JS. Every text of the diff (and the release description, dependency constraints) goes through the
  shared e-mail detector (`scripts/lib/emails.mts`) in `scripts/lib/diff-view.mts`: addresses become click-to-reveal buttons, in the generated JSON
  too; maintainers/authors changes show names + buttons. A version named `index` is refused at build time (it would be the stub). `cacheKey` in
  releases.json lets consumers detect a changed manifest.

## Crate-CI results (`results` branch of alire-project/alire-crates-ci)
Source of the GNAT x OS x distro matrix on crate and release pages (increment 3). Read-only, no token. Everything below that is not marked
"observed" is the site's own rule; the code is `scripts/lib/crate-ci.mts` (parser, loader, outputs), `src/lib/ci.ts` (status vocabulary, staleness,
matrix model), `src/components/crate/CiMatrix.astro` / `CiSummary.astro`, `scripts/sync-crates-ci.sh`.

**Observed format** (shallow clone of the branch, 2026-12-05; a dated observation, not an invariant: no test depends on any figure here):
* One file per (crate, release, OS, distro, GNAT): `status/<first 2 letters of the crate>/<crate>/<version>/<platform>/<distro>/gnat=<gnat>/<crate>-<version>.yaml`
  (7 path segments under `status/`), next to a raw log `<same name>.yaml.log`. The branch also carries the crate-CI scaffolding (Jekyll site sources, python scripts) and is
  about 1.9 GB checked out, half of it logs; the site never reads the logs. 56 999 `.yaml` files, head `fe7871a6` committed 2026-12-05T13:04:08Z.
* Encoding of the three axes, all in the path AND repeated in the file: GNAT = the `gnat=<version>` directory (`14.2.1`, `15.1.2`, ...); OS = `platform` (`linux`, `macos`, `windows`);
  distro = `distro` (`ubuntu-24.04`, `fedora-40`, `darwin-25.4.0`, `mingw64_nt-10.0-26100`, rolling `arch-20250824.0.410029`, ...). So a row of the matrix is an (OS, distro) pair.
* File = flat YAML, top-level keys (alphabetical): `badge`, `badge_color` (optional), `crate`, `creation_timestamp` (epoch float), `distro`, `duration` (seconds), `gnat`,
  `last_attempt`, `log` (a long list of strings: the captured `alr` output, can hold maintainer addresses), `platform`, `status`, `version`.
* `status` values observed: `success`, `failing`, `missing-dependencies`, `unavailable`, `untested`, `alr-error`, `internal-ci-error`.
* Date field: `last_attempt` = when the test ran, `YYYY-MM-DD HH:MM:SS.ffffff+00:00` (always UTC in the data), or the literal `never` for every `untested` file. `creation_timestamp` is the
  creation of the record, not a test date, and is not used. There is no per-file commit date: the date of the DATA (snapshot) is the committer date of the branch head.

**Parser rules** (`parseEntry`). The path is the key; the file must agree with it (`crate`, `version`, `platform`, `distro`, `gnat`), else the entry is skipped. Only top-level `key: value` lines are
read (log lines are indented list items; the `.yaml.log` files are never opened). Skipped, each with a build warning naming the path and the reason (the first 20 are printed, the rest counted):
unexpected path depth, a directory that is not `gnat=<v>`, a file name other than `<crate>-<version>.yaml`, a field that disagrees with the path or is missing, an unknown `status`, a tested entry whose
`last_attempt` is missing, impossible (`2026-02-30`, checked with `isIsoSeconds`), not UTC, or after the snapshot, and any other file under `status/`. An `untested` entry needs no date (its `last_attempt` is ignored).
A tree where entries exist but none parses is treated as unusable (a format change must not look like "no results").

**Snapshot date and staleness.** `scripts/sync-crates-ci.sh <dir>` (shallow, `--filter=blob:none`, sparse `status/**/*.yaml`; about 1 GB on disk, 20-30 s) removes `<dir>/.alire-ci-snapshot-at` before syncing and writes it
LAST, after fetch and checkout succeeded: line 1 = the committer date of the fetched head (RFC 3339 UTC seconds), line 2 = the head's commit id. The marker only DATES the tree: a failed sync usually leaves
none, but not always (a marker that cannot be removed, e.g. a checkout directory that is readable but not writable, survives next to its old, matching tree).
**Whether the sync succeeded is passed explicitly**: `build.yml` runs the sync step with `continue-on-error` and gives its `outcome` to the build step as `CRATE_CI_SYNC`
(`success` | `failure` | `cancelled` | `skipped`). The loader (`loadCrateCi`, `syncOutcomeProblem`) checks it FIRST and reads the tree only when it is exactly `success`; anything else, or unset, means
the last good copy, else none, whatever the tree and its marker hold, and the last good copy is not rewritten. A build with no sync step (a local `npm run build`, `ci.yml`) has `CRATE_CI_SYNC` unset, so it shows
the last good copy if one exists in `../.cache/external/crate-ci.json`, else "no CI data", and `/status.html` says this build has no successful sync; to build locally from a tree you have just synced, run
`scripts/sync-crates-ci.sh ../.cache/alire-crates-ci && CRATE_CI_SYNC=success npm run build`. The fixture build (`test:e2e`) and `test:determinism` set `CRATE_CI_SYNC=success` themselves (they read a
given tree and never read or write the last good copy). With `success`, the marker is still checked: missing or invalid date = unusable, and a commit id that is not the tree's `HEAD` is refused (`treeMismatch`).
A marker without line 2 (written by the first version of the script, and by the synthetic fixture tree) is still accepted on `success`: the outcome, not the marker, is what proves the sync of this build, and
every successful run of the current script writes line 2. A cell is **stale** ("No recent data") when its `last_attempt` is more than `STALE_AFTER_DAYS` = 90 days before the snapshot date;
exactly 90 days is still recent. Ages are differences between two data dates, never the build clock, so the pages are deterministic (`test:determinism` reads the same tree in both builds).

**Degradation** (same policy as install / pending): synced tree -> else the last good copy `../.cache/external/crate-ci.json` (compact rows, dated by its own `snapshot_at`; restored by the
`build.yml` cache) -> else none. Pages then say "No recent CI data for <crate> <version>." and keep their other chips; `/status.html` has a "Crate CI results" row (snapshot date, age when fetched) and
`degraded.json` / `meta.json` get a `crate-ci` entry when the source is not the synced tree. The sync step of `build.yml` is non-fatal (`continue-on-error`; its outcome is `CRATE_CI_SYNC`).

**Endpoints** (written by the data step, before HTML):
* `/api/v1/ci.json`: `{schema_version, source ("sync" | "cache" | "none"), snapshot_at (null when none), stale_after_days (90), notice, crates_with_results, releases_with_results, results}`.
  `notice` = the "unsigned, published by crate-CI" mention and the false-positive caveat shown on the pages.
* `/api/v1/ci/<crate>.json` (only crates that have at least one result for a release of the index): `{schema_version, crate, snapshot_at, stale_after_days, notice, releases[] {version, results[]
  {gnat, os, distro, status, tested_at (null for untested), stale}}}`, releases in index order (newest first), results ordered by OS, distro, GNAT. Results of releases that are not in the index are not
  published (counted in a build warning). `/api/v1/crates/<crate>.json` and `/badges/**` are unchanged.
* `src/generated/ci.json` (pages' input: crate -> version -> `[gnat, os, distro, status, at]`) and `src/generated/ci-meta.json` (`{snapshot_at, source}`, read by /status.html) are not published.

**Pages.** Release page: "Crate-CI results" section with the matrix (columns GNAT ascending, rows OS then distro; every cell shows a status word + decorative glyph and its date; stale cells read "No recent data"
with the old result and date; absent combinations are an explicit empty cell), the unsigned/false-positive mention and the snapshot date. Crate page: the latest release's summary and a link to its release
page. No JS; the scrollable matrix is a focusable `role="region"`.

## Assumptions (UNSPECIFIED in docs)
* Field names/shape of crate JSON, index.json, tags.json, stats.json, search-index.json (docs 02/03 are absent).
* `meta.json`: doc 11 names the fields but not the keys of `counts`/`methods`, the meaning of `served_revision` (taken = index commit) or the
  `eligibility` evaluation instant (taken = `built_at`; clients re-check `expires_at` against their clock).
* `tombstones.json` field names are ours (doc 11 gives none).
* docs URL pattern (digest has none; ecosystem profile shows the POC at alire-project.github.io/docs.ada.dev/c/<crate>).
* Tombstones need history; see "Tombstones" (clone window + override file).
* Dependency `condition` representation and `extra` raw preservation.

## Freshness, legacy URLs, pagination, history (site behaviour)
* **Footer/banner** (doc 11:235, D15, D-J45): every footer reads "Data freshness and build information: Site status", a relative link to
  `/status.html`, and carries no clock. `/status.html` (unkeyed, rendered on every build from `src/generated/freshness.json`) shows, under
  "This build", ABSOLUTE times in `<time datetime data-volatile="built|synced">`; without sync evidence, "unknown". That is the no-JS
  text. `public/assets/site.js` rewrites each valid time to relative text (absolute kept in `title`) and shows the status page's
  `#freshness-banner` (amber >= 36 h, red >= 7 d; no other page has one) measured from that page's built time (doc 11:347,
  criterion 5: "Setting built_at back 40 h ... shows the amber banner"); no fetch. `config/thresholds.toml` holds the contract keys; the two
  banner constants in site.js are mirrored from it and a unit test fails if they diverge. A built time that is not RFC 3339 UTC seconds: text
  left as is, no banner, no console error (`tests/e2e/freshness.spec.ts`).
* **`/search/`** (and `/search/index.html`): hand-written `public/search/index.html`. An external script `assets/search-redirect.js` does
  `location.replace('../crates.html' + location.search + location.hash)` (keeps `q`, legacy `s`, `sort`); `<noscript><meta http-equiv=refresh content="0; url=../crates.html"></noscript>`
  covers no-JS (the query cannot survive without JS); a visible link always exists. A plain meta refresh would race the script and drop the query,
  hence the noscript wrapper. `/tags/` is a similar stub to `../tags.html`.
* **Extension-less `/crates/<name>`**: GitHub Pages (the host) already serves `crates/<name>.html` there (the live site links `/crates/<name>`).
  For the form with a trailing slash, `/crates/<name>/`, `scripts/write-stubs.mjs` writes `dist/crates/<name>/index.html`, a relative meta refresh
  to `../<name>.html` with a canonical link (without it that URL is a 404: the directory exists anyway for the release pages). It never overwrites
  an existing path: a collision is reported and fails the build.
* **ONE crates page** (`/crates.html`, U2b): it is the list AND the search. No query: every crate, A-Z. `?q=` filters with the grammar below,
  `?sort=` sorts, facets (a closed disclosure under md, a side column from md up) edit the query. There is NO pagination (an old `?page=N` is ignored)
  and NO suggestion dropdown (the box is a plain `searchbox`; the results are right below). The full A-Z list is in the HTML as full rows (the no-JS page,
  `StaticList.astro`); the island (`CrateSearch.svelte`, page variant) renders no list: once the index is loaded it adopts those rows and filters/sorts them in
  place (detaching and moving the existing nodes), so focus and scroll survive the index load. Rows use `content-visibility: auto` (cost: docs/crates-page/README.md). An empty result is not a dead end: removable term buttons, "Clear search", a link to the tags.
  The home box and the header search (reading pages) keep their dropdown; their forms and "Enter" go to `crates.html?q=`.
  `/search.html` (`public/search.html` + `assets/search-page-redirect.js`) and `/search/` (`assets/search-redirect.js`) are static redirects to `crates.html` that keep the
  query and hash (external script; without JS a noscript meta refresh and a visible link, the query cannot be kept). The former static pages
  `crates/page-N.html` are meta-refresh stubs to `../crates.html` (`write-stubs.mjs`), written for N = 2..`OLD_PAGE_STUBS_MAX` (40), a fixed bound
  independent of the current crate count (the registry can shrink across a page boundary; a previously published page must never 404). The "-" is deliberate:
  crate names are `[a-z0-9_]+`, so no crate page or stub can ever collide with it.
* **History** (`CrateSearch.svelte`): committed changes (Enter, leaving the input, sort) use `pushState`; keystroke debounce (250 ms) uses
  `replaceState` while the current entry was created by typing, and the first change after a committed state is a `pushState` (otherwise Back could
  never reach the committed query). `popstate` re-reads `q`/`sort` from the URL, cancels the pending debounce and writes nothing back.
* **Legacy inventory**: `tests/legacy-urls.txt` (regenerate with `node scripts/crawl-legacy-urls.mjs`; the header says live-crawled or not) and
  `tests/legacy-known-gaps.txt` (URLs that do not resolve yet: `/docs/`, `/install.html`, `/publish/pending.html`; the gate prints them and
  fails on any unlisted gap, stale entry, or entry outside this D14 allow-list). Any other legacy shape without a page gets a meta-refresh stub
  (doc 11:226) from `scripts/write-stubs.mjs` `LEGACY_STUBS`: `/network` (live "Network Graph") -> `network.html`, relative refresh + canonical +
  visible link to `./crates.html`.

## /docs/ (src/generated/docs.json, public/docs/)

Source: `scripts/sync-docs.sh` keeps `../.cache/alire-docs/{doc/,status.json,degraded.json}` (branch `DOC_BRANCH`, default `release/2.1`; `alr settings --builtins-doc` appended to `settings.md` when `alr` is installed). `scripts/build-docs.mts` (run by `npm run data` after build-data) renders it to `src/generated/docs.json` and copies `doc/` verbatim to `public/docs/`.
`docs.json`: `source {branch, commit, synced_at, builtins}`, `degraded [{feature: "docs", reason, since}]` (dated; shown on every docs page; also appended to `src/generated/degraded.json`, the ops alert list of build-data, same shape), `warnings` (dangling internal links), `index {html, headings}`, `pages [{slug, title, has_h1, in_index, html, headings}]`, `assets`.
`kind`: `docs-sync-failed-using-cache` (last sync failed, cached copy used) or `settings-builtins-not-appended` (`alr` absent). Email addresses in the docs are written with `&#64;` for `@` (same anti-harvesting friction as crate pages).


## Search (`/crates.html?q=`, `src/lib/search/`)
* `/crates.html` is the search page AND the crate list (island with facets; see "ONE crates page" above); `/search.html?q=` redirects to it. Every page's header search is a plain GET form to `crates.html`; reading pages carry no JS framework.
* Grammar, one string in `?q=` (terms separated by one space, qualifiers case-insensitive):
  `#tag` (all must match) | `-#tag` (excluded) | `@login` (any; substring) | `depends:<crate>` (direct dependency of the latest release; all must match) |
  `target:<t>` (all must match) | `os:<os>` (all must match; T5) | `is:<flag>` (all) | `state:<s>` (any) | `sort:<key>` (last valid wins; overrides the sort select) | anything else is ranked free text.
* `target:` values: tags `aarch64 arm avr freebsd linux macos nostd riscv windows` plus the arch of any `gnat_<arch>_elf` dependency (`TARGET_TAGS` in `derive.ts` is the mapping).
* `os:` values (T5, `availableOs` in `scripts/lib/variants.mts`, stored on the crate record as `os_available` and on the search doc as `os`): the operating systems the LATEST release's manifest DECLARES the crate available on. The site only interprets an `available` value that is exactly `{"case(os)": {...}}` (the form almost every manifest that restricts availability by OS uses): each key is one or more `|`-separated OS names (lowercased), `true` = available there, `false` = not; `"..." = true` (any other OS) expands over `OS_UNIVERSE` = `freebsd linux macos windows` minus the names the table lists; a nested expression (`case(host-arch)`) is not interpreted (that OS is reported as neither available nor excluded); `os-unknown` (alr's "OS not detected") is not an OS and is never reported. Anything else (no `available`, `true`, `false`, `case(distribution)`, a table mixing selectors, a non-boolean expression) gives no OS: "any / unknown", never guessed. A crate with no OS restriction is therefore NOT counted under any OS: the facet reports declarations, not portability. The facet group is labelled "OS (declared)". Unknown `os:` values match nothing (like `target:`), they are not degraded to free text.
* `is:` flags: (`spark` is NOT a flag: the legacy `is:spark` and `is:spark-declared` are parsed as the tag `#spark`, so old URLs keep working), `embedded` (rule unchanged since increment 3: the latest release carries the `embedded` tag; the `target:` facet separately covers `arm`/`riscv`/`avr`/`aarch64`/`nostd` tags and `gnat_<arch>_elf` toolchain dependencies), `library` (source crate without executables), `executable`, `binary` (latest release is a binary origin), `external`, `system` (system package, no release), `toolchain`.
* `state:` values: `stable` (latest release is not a pre-release), `prerelease`, `unreleased` (no release: system packages, toolchains), and the alias `active` (stable or prerelease). Removed crates (tombstones) are deliberately NOT in the index (see Tombstones), so there is no `state:removed`/`withdrawn`; the freshness states of doc 04 are not derivable (all crates are in-window).
* `sort:` keys: `relevance`, `name` (= `name-asc`), `name-desc`, `new` (= `updated`: latest release first, crates without a known date last). There is no `sort:popular`.
* Degradation: a qualifier with an empty value, an unknown qualifier (`foo:`, `platform:`, `depends*:`) or a value outside its vocabulary (`is:bogus`, `state:removed`, `sort:popular`) is NOT an error: the whole term is free text (and, free text being ANDed, usually finds nothing). Nothing in the parser throws.
* `combineWith` decision (the "decide combineWith" item): free-text terms are ANDed (`SEARCH_OPTIONS`), as before. Equal scores (to 9 decimals) are ordered A-Z so an index restored by `loadJSON` ranks exactly like one built by `addAll`. The community discussion is out of scope.
* Facets (`facets.ts`): counts over the current result set (all pages); clicking one toggles its grammar term in the query (`#tag`, `is:x`, `target:x`, `os:x`, `state:x`; a typed legacy `is:spark-declared` counts as `#spark`, so it shows the `#spark` facet pressed and toggling it removes that term) and commits a history entry, so the URL round-trips and Back/Forward restores it.
* Observation, NOT a test (2026-12-05, index `a690a2df`, 870 live crates): `#spark #embedded` 23; `-#embedded` 675; `depends:hal` 30; `target:arm` 46 (9 tagged + 38 via `gnat_arm_elf`, 1 both); `target:avr` 4, `riscv` 3, `aarch64` 3, `nostd` 34; `is:spark` 58, `library` 623, `executable` 150, `binary` 1 (`gprconfig_kb`), `external` 91, `system` 88, `toolchain` 9; `state:stable` 777, `prerelease` 4, `unreleased` 89. The unit and e2e tests compare with an oracle computed from the data and check invariants instead, so publishing a crate cannot fail them.

## Home page (`/`, `src/generated/home.json`, T5)
* `scripts/lib/home.mts` `homeFacts()` computes everything the home page prints, at build time, from ONE index commit; `build-data.mts` writes it to `src/generated/home.json` (not published under `/api/`). No clock, network or randomness: the file is a pure function of the index and `data/collections.toml`.
* Fields: `index_commit`, `as_of` (the commit's own date, `YYYY-MM-DD`), `crates`, `releases`, `spark` (crates carrying the `spark` tag; a declaration, never a proof), `spark_pct` (percent of `crates`, one decimal), `embedded` (the `is:embedded` count), `spark_embedded` (the `spark` tag and the `embedded` flag), `os[]` (the `facets.json` `os` facet), `recent[]` (`{name, version, date}`, at most 8: the latest release of each crate, by the date it was first added to the index, newest first, ties A-Z; releases without a date or dated before the 2020 migration cutoff are never "recent"), `collections[]`.
* Every figure on the page is printed with its date ("As of <as_of> (index commit <7 hex>)"); the SPARK figure reads "declare SPARK ... not a proof". There is no pillar/marketing copy block (deferred until a CO is named, roadmap increment 4) and no figure written by hand.
* Rendering: `src/components/home/HomeData.astro` renders the stats, facet chips, recent list and collections from a `HomeFacts` prop; `src/pages/index.astro` passes `home.json`. Tests render it with synthetic facts (populated and empty) through the Astro container API (`tests/support/render-astro.mts`, `tests/e2e/home-render.spec.ts`), so every state is covered whatever the live index holds.
* Collections: `data/collections.toml`, edited by pull request (no account, no network). `[[collection]]` tables with `id` (`[a-z0-9-]`, unique), `title` (<= 80 chars), optional `description` (<= 280 chars), `crates` (<= 12 names). The file's header comment says it is editable. `parseCollections()` never throws: an unknown crate name or a repeated one is skipped with a build warning (`build-data: collections: ...`), as is any entry beyond the limit; a collection with a bad id, a duplicate id, a bad title/description, text holding an e-mail address, or no valid crate left is dropped with a warning; an unparseable file shows no collection; a missing file shows no collection and warns. The home section is absent when no collection survives. `ALIRE_COLLECTIONS_FILE` overrides the path (tests).
