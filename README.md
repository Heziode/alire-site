# Alire site

Static site for [Alire](https://alire.ada.dev), the package manager for Ada and SPARK. It is a rewrite of the legacy
alire.ada.dev site and keeps its public URLs stable.

**Status: community preview. This is not the official Alire site.** Nothing here has replaced alire.ada.dev yet.

Data comes from three upstream repositories, read at build time:

- crate index: [alire-project/alire-index](https://github.com/alire-project/alire-index)
- crate CI results: [alire-project/alire-crates-ci](https://github.com/alire-project/alire-crates-ci) (`results` branch)
- user documentation: [alire-project/alire](https://github.com/alire-project/alire)

## Features

- Crate pages with the crate README, or the long description when there is no README. The HTML is sanitized, images are
  only referenced from the forge (never copied), code is highlighted with shiki, licenses are parsed as SPDX expressions,
  dates are shown relative, and shields.io badges are shown when `SITE_URL` is set.
- Search with autocomplete (MiniSearch). It is a Svelte island loaded on demand, so crate pages ship no framework JS.
- Tags, a status page (index and crate-CI freshness, degraded features), an install page, a pending-crates page
  and the Alire documentation under `/docs/`.
- Legacy URL compatibility: `/crates/<name>.html`, `/crates.html` and `/badges/<crate>.json` (byte-compatible with the old site).
- JSON API under `/api/v1/` (`index.json`, `meta.json`, `tags.json`, `stats.json`, `crates/<name>.json`, ...).
  The layout is described in [docs/data-model.md](docs/data-model.md).

## Stack

| Part | Version |
| --- | --- |
| Node.js | 24 or later (`engines`, CI uses 24) |
| Astro (static output) | 7.4.14 |
| Svelte | 5.60.2 |
| Tailwind CSS | 4.3.5 |
| MiniSearch | 7.2.0 |
| shiki | 4.6.0 |
| TypeScript | 6.0.3 |
| Playwright (tests) | 1.65.2 |

## Quick start

Prerequisites: Node.js 24+, npm and git. The data scripts are bash scripts.

The build reads its inputs from `../.cache` (the directory next to this checkout). Fill it first:

```sh
npm ci
mkdir -p ../.cache
scripts/sync-index.sh ../.cache/alire-index stable-1.4.0   # full-history clone of the index branch
scripts/sync-docs.sh ../.cache/alire-docs                  # alire docs, branch DOC_BRANCH (default release/2.1)
scripts/sync-crates-ci.sh ../.cache/alire-crates-ci        # optional: crate-CI results (shallow, sparse)
npm run build                                              # data, astro build (cache checked and sealed), stubs, CSP <meta> -> dist/
npm run preview                                            # serves dist/ (astro preview)
```

`npm run build` runs `npm run data` first (`scripts/build-data.mts`, then `scripts/build-docs.mts`).
READMEs and other external inputs are fetched from the network during that step and cached in `../.cache/external`.
`astro build` is incremental (D-J44): a crate, release, tag, list or docs page whose inputs did not change is restored from the
Astro cache (`node_modules/.astro`, or `ALIRE_ASTRO_CACHE_DIR`) instead of rendered; the log marks it `(restored)`. For a full render,
delete that directory before `npm run build` (or run `npx astro build --force`, then the post-build steps of the `build` script).
The cache is checked against a sha256 manifest before every build (`scripts/astro-cache.mjs`); a cache that does not match it is
discarded (full render, `[astro-cache] WARNING` in the log).

Environment variables:

| Variable | Effect |
| --- | --- |
| `SITE_URL` | Public URL of the site (https, with a trailing slash). Enables the badge images and snippets on crate pages, and makes the URLs of `404.html` root-absolute under its path (so the page is styled at any depth of a missing URL). Unset: plain links only, `404.html` page-relative. An invalid value fails the build. See RUNBOOK 7b. |
| `CRATE_CI_SYNC` | Outcome of the crate-CI sync (`success`, `failure`, ...). Only `success` makes the build read `../.cache/alire-crates-ci`; unset means last good cached copy, or no CI data. CI sets it from the sync step. |
| `README_FETCH_MAX` | Maximum number of READMEs fetched per build (default 300). `README_FETCH_DELAY_MS` sets the delay between requests (default 1000). |
| `GH_TOKEN` | Optional. Sent to api.github.com to raise the rate limit for the pending-PR snapshot. The build works without it. |
| `ALIRE_INDEX_DIR`, `ALIRE_DOCS_DIR`, `ALIRE_CRATES_CI_DIR`, `ALIRE_CACHE_DIR` | Override the `../.cache/...` locations. |
| `ALIRE_ASTRO_CACHE_DIR` | Astro incremental build cache (default `node_modules/.astro`). `build.yml` keeps it across runs under `../.cache/astro`. Must be a new or empty directory (or one this build already marked with `.alire-astro-cache`). |
| `ALIRE_THEME`, `ALIRE_DEMO`, `ALIRE_DEMO_CURRENT_URL` | Theme of the build (default `00-base`, the production look) and the demo mode of the theme vote sub-sites. See [docs/themes.md](docs/themes.md). |
| `DOC_BRANCH`, `DOC_REPO_URL`, `ALR_BIN` | Read by `scripts/sync-docs.sh`. Without `alr` installed the settings built-ins are skipped and recorded (a `docs` degradation). `build.yml` installs a pinned, checksum-verified `alr` with `scripts/install-alr.sh` (Linux x86_64) and passes it as `ALR_BIN`. |

## Tests and gates

| Command | What it proves |
| --- | --- |
| `npm run test:unit` | Unit tests (`tests/unit`): parsers, renderers, sanitizer, ops scripts with mocked network. Some read the data step's output: `pretest:unit` (`scripts/ensure-data.mjs`) runs `npm run data` when it is absent, and leaves an existing one alone (refresh it with `npm run data`). |
| `npm run test:legacy` | The legacy URL contract: every URL in `tests/legacy-urls.txt` still resolves (needs a build). |
| `npm run lint:dist` | Linters on `dist`, `public` and `src`: dates, wording claims, third-party requests, unsafe sinks. Run after a build. |
| `npm run test:e2e` | Playwright end-to-end tests on the built site (first runs `scripts/build-fixture.mjs`). |
| `npm run test:determinism` | Two builds of the same commit are byte-identical, except the build and index sync clocks (`BUILT_AT`, `INDEX_SYNCED_AT`) in `api/v1/meta.json` and `status.html`, the only page that shows them (D-J45). Needs a clean working tree. |
| `npm run test:incremental` | An incremental build (pages restored from the Astro cache) equals a clean build: no change, per-run inputs only, one crate changed, crates added and removed, per-crate CI / README / tombstone / docs degradation, a template changed, SITE_URL, a corrupted cache entry. Fixture mode, 15 builds. Needs a clean working tree. |
| `npm run audit:lighthouse` | Opt-in Lighthouse accessibility audit (score of 90 or more, light and dark). Not part of `test:gates`. |
| `npm run test:gates` | `test:unit`, `test:legacy`, `lint:dist`, `test:determinism`, `test:incremental` and `test:e2e` in a row. This is what `ci.yml` runs. |

Browser tests for first-time setup need `npx playwright install chromium`. Lighthouse needs `npm run audit:lighthouse:install` once.

The e2e tests use synthetic fixture crates (`tests/fixtures`, `.fixture-build/`) and never the real network:
`tests/e2e/base.ts` aborts and fails any non-local browser request, and `tests/e2e-guard` proves the guard cannot be bypassed.
Specs must import `test` from `tests/e2e/base.ts`, not from `@playwright/test`.

The e2e servers listen on ports 4321 to 4324. `E2E_PORT=<base>` (1024–65532) moves the block of four, so that worktrees can run
targeted specs in parallel (one block of four ports per worktree); an invalid value fails at start-up. The machine lock still applies to full builds, full e2e validation, screenshots and the closing
runner (`docs/themes.md`, « E2E : port et verrou »).

## Deployment

The site is hosted on GitHub Pages, and only there: the CSP is a `<meta>` tag in every page (Pages sends no custom headers)
and `dist/` must stay under the 1 GB published-site limit (`size_budget_mb` in `config/thresholds.toml`). GitHub Actions in `.github/workflows/`:

- `ci.yml`: on every push and pull request, builds against a pinned index (`stable-1.4.0`) and runs `npm run test:gates`.
- `build.yml`: every 3 hours, on manual dispatch and on push to `main`. Jobs: `fetch` (sync the index, decide whether to deploy),
  `build` (pinned `alr`, docs and crate-CI sync, `npm run build`, unit tests, `lint:dist`, size budget), `deploy` (GitHub Pages;
  a deployment times out after 10 minutes), `snapshot` (commit `meta.json` and state to the `data` branch), `report`
  (degraded-feature issues) and `alert` (failure issue).
- `watchdog.yml`: hourly check of the live site (opt-in: repository variable `ALIRE_WATCHDOG=true`).
- `deploy-incident.yml`: manual incident page.

Operations are in [RUNBOOK.md](RUNBOOK.md): incident procedure (section 5), cut-over checklist (section 6) and the SITE_URL
setting (7b). GitHub Pages hosting (repository setup, limits, security headers) is RUNBOOK section 7c.

## Repository layout

| Path | Content |
| --- | --- |
| `src/` | Astro pages, layouts, components, Svelte islands, `lib/` helpers, integrations |
| `scripts/` | Data generation (`build-data.mts`, `build-docs.mts`), sync scripts, post-build steps, `ops/` workflow helpers |
| `config/` | `ops.toml`, `thresholds.toml` (README switches, limits), `tombstones.toml` |
| `data/` | `collections.toml`: curated home page collections, editable by pull request |
| `public/` | Static assets; `api/`, `badges/`, `feeds/` and others are generated by the build |
| `tools/` | Linters behind `npm run lint:dist` |
| `tests/` | `unit`, `legacy`, `e2e`, `e2e-guard`, `fixtures`, `support` |
| `docs/` | `data-model.md`: records and endpoints |
| `incident/` | Sources of the static incident page |
| `.github/workflows/` | Pipelines described above |

## Contributing

Questions, bug reports and suggestions are welcome as issues on this repository. Pull requests should keep
`npm run test:gates` green.

## License

To be decided. No license file is present, so no license is granted yet.
