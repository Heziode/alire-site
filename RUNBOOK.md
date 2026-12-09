# RUNBOOK

Operations of the Alire crate registry site. Roles: PO (product owner), BO (build owner); either can act alone in an
emergency, the incident restore needs both. Names and logins live in `config/ops.toml` (the values marked
`TODO-human` there must be replaced before anything below is enabled).

Nothing in this file has been executed against GitHub by the agent that wrote it. Rehearse it (section 2) before the
cut-over.

## 0. Before first enabling the workflows (one time, human)

1. Replace every `TODO-human` value in `config/ops.toml` (PO, BO, at least two org owners), or set the repository variables `ALIRE_PRODUCT_OWNER`, `ALIRE_BUILD_OWNER`, `ALIRE_ORG_OWNERS` (they win over the file; a `TODO-human` value counts as nobody).
2. Action pins were resolved from the upstream tags with `git ls-remote` (see the header of `build.yml`). When bumping
   an action, resolve the new tag the same way and keep every action pinned to a full commit SHA.
3. The docs list is a build-time input of the generator (docs lot: `scripts/sync-docs.sh`, `../.cache/alire-docs`); doc 11
   names no HTTP endpoint for it, so `config/ops.toml` has no docs URL.
4. The watchdog is opt-in: set the repository variable `ALIRE_WATCHDOG` to `true` (section 7c). It watches `<SITE_URL>api/v1/meta.json` (`upstream.live_meta_url` in
   `config/ops.toml` is only the fallback for local runs); at the cut-over `SITE_URL` is `https://alire.ada.dev/` (step 6).
5. Create the `data` branch protections described in `ops/ruleset.json` (reviewed PR only on `main`, only
   `github-actions[bot]` may push `data`, no force-push). The first `build` run creates `data`.

## 1. Re-enable workflows first

GitHub disables scheduled workflows after 60 days without repository activity. If the staleness banner of `/status.html` is amber or red and
nobody knows why, do this before anything else:

1. Repository, Actions tab: if a banner says scheduled workflows are disabled, press "Enable".
2. For each of `build`, `watchdog`: Actions, select the workflow, "Enable workflow" if it shows as disabled.
3. Run `build` with "Run workflow" (branch `main`). A green run proves the chain: fetch, build, deploy, snapshot.
4. The `snapshot` job commits to the `data` branch, which counts as activity and restarts the 60-day clock.

## 2. BO rehearsal (acceptance criterion 6: PENDING HUMAN)

The BO performs this alone, using only this file. The PO observes and may not help. Record start and end times.

| # | Step | Expected result |
|---|------|-----------------|
| 1 | Disable `build` (Actions, workflow menu, "Disable workflow"), then re-enable it using section 1 | `build` shows enabled again |
| 2 | Re-run the last deploy: Actions, last successful `build` run, "Re-run all jobs" | all jobs green, site unchanged |
| 3 | Emergency rebuild (GR-07): Actions, `build`, "Run workflow", branch `main` | a new run starts and goes green; `meta.json` `built_at` is new |
| 4 | Look at the alert path: open the issue list filtered by label `site-build-failing` | you know where L2 issues appear and who they are assigned to |
| 5 | Incident drill (section 5) on the fixture, publish and restore | status page served, then normal site back |

Criterion 6 is met only when the BO finished steps 1 to 3 without help. Write "done, BO, no PO help, <elapsed>" in the
decision log. The agent that wrote this file marks criterion 6 "pending human".

## 3. Alerts (who opens what)

All alerts are issues in this repository, opened by `github-actions[bot]`, found by label AND author (never by title).
An issue with the right labels written by anyone else is ignored by the automation.

| Label | Raised by | Meaning | What to do |
|-------|-----------|---------|------------|
| `site-build-failing` + `alert` | `build` alert job, plan step | The build failed or the index failed validation; the previous deployment stays live | Open the run linked in the issue. Index problem: fix upstream or wait; if the index has deletions and unparseable manifests see section 5. Otherwise fix and re-run `build`. Close the issue when green |
| `site-stale` (+ `red` after 7 days) | `watchdog` | Live `meta.json` older than 36 h (amber) or 7 d (red, org owners mentioned) | Check `build` runs; section 1 first |
| `degraded` + `degraded:<feature>` | `build` report job, from `src/generated/degraded.json` | An upstream (docs list, install facts, pending PR list, crate-CI results = `degraded:crate-ci`, from `scripts/sync-crates-ci.sh`) failed; the site shows the last good dated value kept by the generator in `../.cache/external` (crate-CI: `crate-ci.json`) / `../.cache/alire-docs` (persisted between runs with `actions/cache`; if GitHub evicts the cache the next run starts without last-good values) | Check the upstream. The site keeps building. Close when recovered |
| `index-branch` | `build` report job | A new index branch was announced but was not followed (parse failure or crate count outside +-10 %) | Inspect the branch; to adopt it deliberately, edit `index_branch` in `config/ops.toml` |
| `info` + `index-branch-followed` | `build` report job | A new index branch was followed automatically | Read and close |
| `domain-expiry` | `watchdog` weekly | `ada.dev` expires within 60 days | Ask the DNS custodian to renew |
| `quarterly-checklist` | `watchdog`, 1st of Jan/Apr/Jul/Oct | L6 | PO and BO each comment with the measured hours, tick the items, close |

Upstream outage rule: any upstream change that stops index data reaching the site for more than 36 hours is a design
defect: fix the generator, do not only add a line here.

## 4. Quarterly checklist (L6)

Both PO and BO comment on the issue with hours spent on operations in the quarter, then confirm: workflows enabled and
last 30 days green; `ops/ruleset.json` still matches the repository settings; alert issues acknowledged within 72 h;
`config/ops.toml` owners are still the right people; the section 2 rehearsal is repeated by whoever did not do it last.

## 5. Incident procedure (acceptance criterion 22; BO performs it from this file alone)

When to use it: the index holds deletions AND unparseable manifests (or any state where serving crate data would be
wrong) and the normal build refuses to deploy. The plan step says so in the L2 issue ("consider the incident site").
Use it only on a human decision.

Publish (record the start time):

1. Open (or use) the L2 issue and note its number, say `#N`.
2. Actions, `deploy-incident`, "Run workflow": mode `publish`, issue `N`, since = the UTC start of the incident,
   e.g. `2026-12-05T10:00:00Z`.
3. The first job commits `incident.json` (`active: true`) to the `data` branch. From then on `build` refuses to deploy: the
   plan step ends the run quietly (no alert) and the deploy job re-checks the flag right before `deploy-pages`, so a build
   already in flight cannot replace the incident site (it fails its deploy job and the L2 issue says so). If the later jobs
   fail, the flag stays set on purpose; fix and re-run `publish`, or restore.
4. The workflow takes the former crate names from `crates.txt` on the `data` branch, copies the hand-written
   `incident/status.html` to `/`, `/crates.html`, `/tags.html`, `/404.html` and, for every former crate,
   `/crates/<name>.html` and `/crates/<name>/index.html`, runs the date, claims and third-party linters, and deploys.
5. Verify: open one former crate URL. It must show the dated status page, with no crate list, no search, no install
   command and no badge text.
6. Write the incident elapsed time (start to verified) in the decision log.

Restore (after the cause is fixed and a normal build would pass):

1. The OTHER operator comments on the incident issue with a line starting with `ACK` (capital letters), for example
   `ACK: index repaired, build verified on the fork`. The ACK must come from an operator who did NOT publish the incident
   and will NOT press the restore button: in practice the operator who published presses restore, the other one ACKs.
   Do NOT edit an existing comment into an ACK, and do not touch the ACK after posting it: edited comments never count
   (GitHub keeps the original author on an edit, so a maintainer could otherwise forge one). To fix a typo, post a new
   ACK comment. How "never edited" is established: the workflow asks GitHub's GraphQL API for the edit markers of that
   very comment (`lastEditedAt` must be null and `includesCreatedEdit` false; the "edited" label GitHub shows next to
   the comment date is the same information) and also requires equal REST `created_at` / `updated_at`. Timestamps alone
   are not trusted: they have second precision, so an edit within the second of creation would not show.
2. Actions, `deploy-incident`, "Run workflow": mode `restore`, issue `N`, where `N` is the issue named in the active
   `incident.json` on the `data` branch (an ACK on any other issue does not count). The workflow refuses when `N` is not
   the active incident, when the flag is missing or malformed (fix `incident.json` by hand first), or when no valid ACK
   exists; otherwise it clears the flag (only if `data` has not changed since it was read; if it has, re-run) and starts
   `build`. Until then every build stays blocked. A present `incident.json` that is not an object with a boolean
   `active` also blocks every build. The restore step ends with exit 1 on a refusal (message starts with `refused:`) and
   with exit 2 on an operational error. If GitHub's GraphQL API fails or its answer cannot be read, that is exit 2 and
   nothing is cleared (an ACK is never accepted without the edit markers): re-run the workflow later. The job needs no
   more than `issues: read` for this (workflow `GITHUB_TOKEN`, no other credential).
3. Verify the live `meta.json` `built_at` is new and a crate page is back. Close the incident issue.
4. Record the restore elapsed time. Both times go into the decision log.

If the workflow cannot run (Actions down): disable the Pages deployment by unpublishing the site only after removing
nothing from DNS (rule R12: never remove the DNS record before unpublishing); escalate to an org owner.

## 6. Cut-over checklist (all human; the agent executed none)

Production stays on increment 0 until every item is done, in order. Stopping at any point is safe: until step 6 the old
site keeps serving every legacy URL.

1. `ada.dev` is verified as a Pages domain for the org (one TXT record) and "Enforce HTTPS" is on (R12; there is no
   default, record the setting).
2. The output-encoding contract is green (criterion 8: autoescape unit test, `npm run lint:dist`, CSP, hostile fixtures).
3. The 90-day gate criteria (a) to (c) are met: alerts acknowledged within 72 h; one quarterly checklist closed by PO
   and BO with hours; one real BO recovery.
4. The D4(1) outcome is recorded in the decision log.
5. The BO rehearsal (section 2) was completed without PO help.
6. Switch the Pages source to GitHub Actions (or merge to `main`), and set the repository variable `SITE_URL` to `https://alire.ada.dev/`
   (the watchdog then watches `https://alire.ada.dev/api/v1/meta.json`; `ALIRE_WATCHDOG=true` must be set).
7. Confirm the `GH_PAGES_UPDATE` secret is deleted.

## 7. Retirement (takedown) stub

Any org owner can retire the catalog in 30 minutes or less. Disable the schedules (`build` and `watchdog`: Actions,
"Disable workflow"), replace the site banner with the text below, keep every URL and the DNS binding, and keep
`deploy-incident` for the static page:

> This catalog was last generated on `<date>`. Use `alr search` for live data.

Steps: (1) disable `build` and `watchdog`; (2) run `deploy-incident` mode `publish` with since = `<date>` and a short
issue describing the retirement (the status page carries the dated notice and keeps every crate URL answering);
(3) leave the DNS record in place; (4) record the date and who did it. Re-activating is section 1 plus
`deploy-incident` mode `restore`.

## 7a. README takedown (owner: PO)

The pages show READMEs written by third parties, fetched at the pinned commit. On a takedown request for the README of a crate (or a
sanitizer advisory), in this order:

1. Per crate: add the crate name to `readme_link_only` in `config/thresholds.toml` (for example `readme_link_only = ["some_crate"]`) and push.
   The next build shows link-only pages for it (the "README at pinned commit" link stays) and DELETES its cache entries
   (`../.cache/external/readme/<crate>/`, raw bytes included). Nothing else is needed; it is not fetched again while the crate is listed.
2. Everything at once (one unresolved request, or a sanitizer advisory unpatched for more than 14 days): set `readme_render = false` in the same
   file and push. The next build is link-only for every crate (no fetch, no render, no image). The cache is kept, so turning it back on needs no refetch;
   only the PO turns it back on.
   README images are NOT copied by this site (D-J28): a page only points the visitor's browser at the forge. A takedown of a picture is the
   forge's; the README of the crate is what this runbook removes.
3. Delete a cached copy by hand only if the build cannot run: remove `readme/<crate>` under the external cache dir.
4. Rewrite the `data` branch history only if a legal obligation requires it: the raw bytes live in the cache, not in the `data` branch, but the
   pages of earlier snapshots may still contain the text.
5. Record the request, the date and who acted in the incident issue.

A README that cannot be fetched or sanitized is never an incident: it is a status in `src/generated/readme-status.json` and a warning in the
build log. A sanitizer bump re-renders every cached README at the next build, with no network.

## 7b. Badge images on the crate page (D-J37)
The crate page shows two shields.io badge images (latest version, state) and the Markdown to paste in a README, only when the build is given
the site's public URL: `SITE_URL=https://alire.ada.dev/` (https, no query or fragment; a subpath such as `https://org.github.io/repo/` is fine).
Unset: no image and no snippet, the plain "badge" / "state badge" links stay. A set but invalid value fails the build. The CSP `img-src`
names `https://img.shields.io` for this (the visitor's IP reaches shields.io, accepted by the owner); the JSON endpoints are unchanged.
The build job of `.github/workflows/build.yml` sets it to the repository variable `SITE_URL` when defined, else to `https://<owner>.github.io/<repo>/`.
At cut-over (step 6) define the variable as `https://alire.ada.dev/`.

## 7c. Hosting: GitHub Pages

The site is built for one host, GitHub Pages, deployed by the `deploy` job of `build.yml` (`actions/deploy-pages`). No edit of
`config/ops.toml` is needed: placeholder logins resolve to "nobody" and the repository variables below override them.

Setting up a repository (one time):

1. A PUBLIC repository on GitHub (the workflows assume anonymous read of a public repo) with this code on `main` (the build runs on push to `main`).
2. Settings, Pages, Source: **GitHub Actions**. (Without it `deploy-pages` fails.)
3. Optional repository variables (Settings, Secrets and variables, Actions, Variables):
   - `SITE_URL`: public URL with a trailing slash; default `https://<owner>.github.io/<repo>/` (right for a project site).
   - `ALIRE_PRODUCT_OWNER`, `ALIRE_BUILD_OWNER`: GitHub logins issues are assigned to. `ALIRE_ORG_OWNERS`: comma-separated logins mentioned when the live site is red.
     Unset or empty: no assignee, no `@mention`, and nobody can ACK an incident.
   - `ALIRE_WATCHDOG=true`: enables the hourly `watchdog` (off by default: its weekly `ada.dev` expiry check and quarterly checklist open issues
     meant for the operators named above). It watches `<SITE_URL>api/v1/meta.json`, never alire.ada.dev, unless `SITE_URL` says so.
4. Actions, `build`, "Run workflow" **twice**. The first run has no README or docs cache; READMEs are fetched at most 300 per build, so they fill in
   about two runs. The `data` branch is created by the first run.
5. A failing scheduled run opens one `site-build-failing` issue (no assignee unless variables are set). Disable the `build` schedule if you do not want the 3-hourly run.

GitHub Pages limits (docs.github.com, "GitHub Pages limits", read 2026-12-06) and how the site stays within them:

- Published site: at most 1 GB. `size_budget_mb = 900` (MiB) in `config/thresholds.toml`: the "Size budget" step of the build job
  (`scripts/ops/size-budget.mjs`) fails the run above it, before anything is deployed. No limit on the number of files is stated.
- Source repository: 1 GB recommended. The generated site is never committed; the `data` branch only holds small JSON/text snapshots.
- Deployment: times out after 10 minutes. A deploy that does not finish in time fails the `deploy` job (L2 issue); re-run the failed jobs.
- Bandwidth: soft limit of 100 GB per month; GitHub may answer HTTP 429 under heavy traffic. The soft limit of 10 builds per hour does not apply
  to a custom Actions workflow such as `build.yml`.

Security headers: GitHub Pages sends no custom response header (a `_headers` file is ignored there, so the build writes none). The CSP is
computed once per build and written as a `<meta>` tag, the first child of `<head>` of every page (`scripts/write-headers.mjs`); a meta policy only
governs content after it and cannot carry `frame-ancestors`, `report-uri`, `report-to` or `sandbox`, so the pages can be framed and violations are
not reported (accepted). There is no `X-Content-Type-Options: nosniff` either. The e2e server sends no CSP header, so the e2e tests prove the meta
policy alone is enforced.

## 7d. Incremental build (D-J44)

Incremental build: the `build` job restores the Astro cache (`../.cache/astro`, its own `actions/cache` entry `astro-v3-<run id>`, `v3` being the cache format version: its manifest records the palette-preview flag and `SITE_URL`; a build with another `SITE_URL` renders every page), so
crate, release, tag, list and docs pages whose inputs did not change are copied from the previous build instead of rendered (the
`npm run build` log marks them `(restored)`). Templates, CSS, the Astro config and `package-lock.json` invalidate it on their own; no
page but `/status.html` (never cached) carries the build or index sync time (D-J45: the footer only links to it). If a page looks stale anyway: delete the `astro-*` entries
(Actions, Caches) and "Run workflow" for a full render; locally, delete `node_modules/.astro` (or `ALIRE_ASTRO_CACHE_DIR`) or run
`npx astro build --force`. A wrong page in a restored build is a bug of a `cacheKey` (`src/lib/page-key.ts`): add the missing input
and a scenario to `scripts/check-incremental.mjs`.

Integrity: Astro copies a cached page without checking it, so `npm run build` seals the cache after every successful `astro build`
(`scripts/astro-cache.mjs seal`: sha256 of `incremental-build.json` and of every cached page, in `alire-cache-manifest.json` inside
the cache) and checks it before the next one (`verify`). A missing or unreadable manifest, or a missing, extra or altered file,
discards the cache: the build log shows `[astro-cache] WARNING: cache discarded, every page is rendered: <reason>` and that
run renders everything (slower, never wrong). Once is harmless (an interrupted build, for example); on every run, look for whatever
writes into the cache between builds. Discarding removes only `dist/`, `incremental-build.json` and the manifest inside the cache
directory (a symlink is unlinked, never followed). The script only writes or deletes in a directory marked as a dedicated cache
(`.alire-astro-cache`, written into a new or empty directory, or into this project's `node_modules/.astro`; it travels with the
`actions/cache` entry). `[astro-cache] refusing to use ...` fails the build and deletes nothing: the cache directory is (or would
be, once created) a symlink, `/`, the home directory, holds the project, its `dist/` or `public/`, lies inside them, or is another
non-empty directory without that marker; point `ALIRE_ASTRO_CACHE_DIR` at an empty or new directory.

Limits: the manifest detects accidental corruption, not a forged cache: whoever can write the Actions cache of the default branch
can rewrite the cache and its manifest together. The raw README copy ("Copy as Markdown") needs no scenario of its own: its link
is in the crate and release page keys (`rawReadme`, from `readme-md.json`, next to the README entry). `src/lib/readme-files.ts`
is excluded from the route hash like the generated data: it must stay a bare glob (`tests/unit/incremental-data.test.mts` pins it).

Cache size (measured): the Astro cache is about 124 MB raw, about 10 MB compressed in `actions/cache`; the external inputs cache is
about 18 MB raw. At 8 runs a day this stays far below the 10 GB repository quota for weeks, and GitHub evicts the least recently
accessed entries first (and drops entries unused for 7 days). Every run restores the newest entry of each prefix (`astro-v2-`,
`external-`), so eviction only ever drops stale entries. To purge: Actions, Caches (delete the entries), or
`gh cache list --key astro-v2-` then `gh cache delete <key>` (`gh cache delete --all` drops every cache of the repository).

## 8. Reference

- Hosting: GitHub Pages only (section 7c: limits, 10-minute deployment timeout, CSP as `<meta>`).
- Workflows: `.github/workflows/build.yml` (every 3 h at minute 17, on dispatch, on push to `main`),
  `watchdog.yml` (hourly at minute 7), `deploy-incident.yml` (manual only). Top-level `permissions: {}`, per-job least
  privilege, no secrets, every action pinned to a commit SHA.
- Scripts: `scripts/ops/` (`alert.mjs`, `plan.mjs`, `watchdog.mjs`, `index-probe.mjs`, `build-incident.mjs`,
  `ack.mjs`, `size-budget.mjs`); linters in `tools/`; thresholds in `config/thresholds.toml`.
- `lint-sinks` scope: site-authored JavaScript (`public/**/*.js` and its copies in `dist/`, inline scripts of our pages)
  and site-authored sources (`src/**` `.ts/.mjs/.js/.svelte/.astro`, which also bans Svelte `{@html` and Astro `set:html`
  unless the line, or the one before, carries `lint-sinks-allow: <reason>`). Compiled framework output is out of scope: anything under `dist/_astro/` (Svelte, ADR-002) and the Astro
  island runtime that Astro inlines in pages with a hydrated island (it uses `innerHTML` internally).
- `lint-claims` scope: the site's own wording in the rendered HTML. Two subtrees are skipped because we render the text
  but did not write it: `[data-user-content]` (crate authors) and `[data-upstream-content]` (the body of the upstream
  alire-project documentation under `/docs/`, set on one container in `src/components/DocsView.astro`). The docs chrome
  (titles, notices, navigation, table of contents) is ours and is linted. No other linter and not the URL rewriter
  treats `data-upstream-content` specially. Do not put the attribute on anything else.
- Local checks: `npm run lint:dist` (after `npm run build`), `npm run test:unit` (ops tests are mocked).
- Lighthouse accessibility audit (`npm run audit:lighthouse`, an opt-in audit, NOT in `test:gates`): needs `npm run build` first and
  Playwright's Chromium. It never touches the network: `lighthouse@12` (not a dependency) must already be in the npx cache, otherwise
  it stops with a message; fill the cache once with `npm run audit:lighthouse:install` (npm registry). Runs
  `/`, `/crates.html`, `/crates/hal.html`, `/crates/gnat.html` (a real tombstone) and `/install.html` in the light and the dark
  theme (dark = the site's own `alire-theme` localStorage choice, seeded into a private Chrome profile; Chrome colour-scheme
  flags do not work in headless) and fails below 90. Summary: `tests/artifacts/lighthouse/summary.json` (git-ignored).
