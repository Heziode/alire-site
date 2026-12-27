# Themes

The site can be built with one of several themes. A theme changes the look (colours, fonts, shape tokens), picks among the layout
variants the socle offers, may fill three free zones, and may replace the template of a page (`src/themes/<id>/pages/`, section "Pages de
thème"). It never changes the data, which is the same for every theme. A theme may not drop a mandatory element: the theme contract
(`tests/e2e/theme-contract.spec.ts`, run on every theme) checks each OBLIGATOIRE element of the CAHIER on the pages a theme can replace,
by behaviour (section "Couverture du contrat").

Themes exist for the theme vote (ux-analysis `ARCHITECTURE-THEMES.md`, `CAHIER-DES-CHARGES.md`, "CDC" below). Production builds use
the default theme `00-base`, which is the site exactly as it was before themes existed (plus the cards/table switch of the socle).

Two kinds of theme build (owner decision 2026-12-14):

- **Vote sub-sites are FULL builds**: `ALIRE_THEME=<id> npm run build`, every crate (about 12 000 files, one Cloudflare Pages
  project per theme).
- **The demo mode (`ALIRE_DEMO=1`, 25 crates) is the fast dev loop** of theme coders and the build used for the vote screenshots.
  It is not published for the vote.

## Commands

| Command | Result |
| --- | --- |
| `npm run build` | Default theme `00-base` (production). |
| `ALIRE_THEME=99-smoke npm run build` | The smoke theme (the test fixture of this mechanism). |
| `ALIRE_THEME=<id> npm run build` | A theme vote sub-site: full build of that theme. |
| `ALIRE_THEME=<id> ALIRE_DEMO=1 npm run build` | Dev loop and screenshots: demo mode, 25 crates rendered (see below). |
| `npm run test:demo` | Demo gate (`scripts/check-demo.mjs`, part of `test:gates`): builds `99-smoke` in demo mode in a scratch clone; every local link resolves, nothing outside the demo set, banner on every page, cards/table switch and R18 event in a browser. `-- --dist <dir>` checks an existing demo build of `99-smoke`. |
| `node tools/dist-diff.mjs <distA> <distB>` | Compares two builds, asset hashes normalised (see "Proving 00-base"). |

| Variable | Effect |
| --- | --- |
| `ALIRE_THEME` | Theme id, the name of a directory of `src/themes/` (`NN-slug`). Unset or empty: `00-base`. A malformed id, a missing directory or an invalid manifest stops the build before anything is rendered. |
| `ALIRE_DEMO` | `1` = demo mode. Any other value: off. |
| `ALIRE_PREVIEW` | `1` = vote preview: a FULL build with the permanent line "Theme preview — data frozen on <date>" (CDC G15), the date being the index date (`home.as_of`). Not with the demo banner: when both flags are set, the demo banner is shown. Its own cache directory. |
| `ALIRE_DEMO_CURRENT_URL` | Demo mode: the current site, where links to crates outside the demo go (https, trailing `/`). Default `https://heziode.github.io/alire-site/`. Not `SITE_URL`, which keeps its meaning (the URL of the site being built). |

A theme other than `00-base`, and the demo mode, each get their own Astro cache directory (`node_modules/.astro-theme-<id>`,
`…-demo`; `scripts/lib/astro-cache-dir.mjs`): the incremental build never restores a page rendered with another theme.

  **Incremental check, scenario (e)** (`npm run test:incremental`, `scripts/check-incremental.mjs`). It edits one component of the crate
  page in a scratch clone and expects the edit on `crates/zzqa_alpha.html` after an incremental build, equal to the clean build. The
  component is the template the selected theme renders its crate facts with: `probe.facts` in its `theme.ts` (path under `src/`, ending in
  `.astro`, carrying the `data-facts` anchor), else the socle's `src/components/crate/FactsCard.astro` (`scripts/lib/theme-probe.mjs`). A
  theme that renders its own facts (and never imports FactsCard) names that component there; the scenario then proves that its edit reaches
  the pages, so a template no page renders still fails. Run it with `ALIRE_THEME=<id> npm run test:incremental` to check a theme.

## How it works

`astro.config.mjs` reads `ALIRE_THEME` (`scripts/lib/theme-env.mjs`), checks that `src/themes/<id>/theme.ts` and `tokens.css` exist,
validates the manifest (`src/lib/theme-schema.ts`), then points the Vite alias `$theme` at `src/themes/<id>/`.

- `src/styles/global.css` imports `$theme/tokens.css`: the theme's tokens replace the default ones.
- `src/lib/theme.ts` gives the pages the validated manifest (`theme`) and the zone components (`zone(key)`).
- `src/components/theme/Zone.astro` renders a free zone: nothing at all when the zone is empty.

Do not add a `$theme` entry to `tsconfig.json` `paths`: the CSS resolver follows it, and every theme would then get the tokens of
the theme named there.

## Building one family site (theme 20-daisy)

Theme 20 is the daisyUI base; each of its eight families (`presets/NN-slug.json`, `alire/NN-slug.ts`) is one production site, deployed
as its own Cloudflare Pages project (the deploy is not part of the build).

```sh
ALIRE_THEME=20-daisy ALIRE_FAMILY=06-arrondi npm run build   # the production site of 06-arrondi (dist/)
ALIRE_THEME=20-daisy npm run build                           # default family 05-brutalisme: the look the build has always had
npm run build:families                                       # all eight, one after another (see below)
```

- **`ALIRE_FAMILY=<NN-slug>`** (theme 20-daisy only): one of `02-catalogue 03-halftone 04-synthese 05-brutalisme 06-arrondi 07-retro
  09-cartographie 10-manuel`. Unset or empty: `05-brutalisme`. Any other value stops the build before anything is rendered, with the list of
  families. With another `ALIRE_THEME` it is ignored (the test runs build other themes in the same environment).
- **What it selects.** Its preset's layout keys (`presets/NN-slug.json`, over the base layout of `config.ts`) and its daisyUI light and
  dark themes (`theme`). The family's colours are generated for its build (`bakedCss(family)`) into `node_modules/.alire-theme-20/`
  (git-ignored, one file per build process, removed when the process exits or is interrupted with SIGINT/SIGTERM), and `./baked.css`, which
  `tokens.css` imports, resolves to that file (a `resolve.alias` entry for a family build). **No build writes the committed
  `src/themes/20-daisy/baked.css`**: the default family's build checks that it is current and stops with the command to rewrite it
  (`node src/themes/20-daisy/bake.mjs`, default family only, after an edit of `config.ts` or `presets/`).
- **Cache.** A family other than the default has its own incremental-cache identity (`-family-<NN-slug>`, `scripts/lib/astro-cache-dir.mjs`);
  the default family keeps the name it always had.
- **No lab.** The lab is compiled in only with `ALIRE_LAB=1` (astro.config.mjs: `labGate` replaces `lab/LabMount.astro` with an empty
  module, `__ALIRE_LAB__` is a constant). A production build has no file with a lab marker: `LabMount`, `Lab.svelte`, `dz-lab`, `dzlab`,
  `ALIRE_LAB`.
- **All families.** `npm run build:families [-- --out <dir>] [--cache <dir>] [--only <NN-slug,…>] [--keep]` (`scripts/build-families.mjs`)
  builds each family with `npm run build` (the whole run under the heavy-job lock, `lockf -k /tmp/alire-heavy.lock`: build, move and checks
  of a family finish before the next build starts), moves its `dist/` to `<out>/<NN-slug>/`
  (default `/tmp/alire-family-dist`), checks it and deletes it unless `--keep`. Per family: the exit code; the page and file count
  (Cloudflare Pages takes at most **20 000 files** per deployment: FAIL above it, WARN above 19 000); the family's skin on `index.html`
  (`data-skin`, `data-skin-light`); no lab marker in any file name or file; no plaintext e-mail (`emailHits`); no duplicate `id` on
  `index.html`, `crates.html` and `crates/hal.html`. The summary table is printed and written to `<out>/summary.txt`; the exit code is 0
  only when every family passes.
- **A family's markup must carry no `style` attribute**: `write-headers` (the CSP) refuses it (no `unsafe-inline`). Family components use
  classes (`dz-c2-w-N`, `s2-N`…), not inline styles.

## Creating a theme

A theme writes ONLY in `src/themes/<id>/` (on its branch `themes/NN-slug`, worktree `site-theme-NN`, from `themes/base`). Review guard:
`git diff --name-only themes/base...` lists nothing else. If the theme needs a variant the socle does not offer, ask for it on
`themes/base`; do not edit shared files.

```
src/themes/05-brutalisme/
  theme.ts       manifest (required)
  tokens.css     tokens (required)
  fonts/         self-hosted fonts and their licence (OFL.txt), optional
  zones/         free zone components, optional (HomeFree.astro, ...)
  README.md      what the zone shows and which index field it reads (CDC §0 rule 1), optional
```

Start by copying `src/themes/00-base/` and renaming the `id`.

### tokens.css

Since lot B6 the full list of token names, their role and their 00-base value is section "Système de design" at the end of this page
(reference file `src/styles/tokens.css`). A theme may set any of them; the list below is the minimum it must declare.

Same names as `00-base/tokens.css`, nothing else:

- colours, light (`:root` with `color-scheme: light`), dark (`[data-theme="dark"]`) and no-JS dark
  (`@media (prefers-color-scheme: dark) { :root:not([data-theme]) }`): `--background`, `--card`, `--foreground`,
  `--muted-foreground`, `--border`, `--primary`, `--primary-foreground`, `--ring`, `--code-bg`;
- shape and type: `--radius` (every `rounded-md`), `--radius-pill` (tag pills), `--font-sans` (body), `--font-mono` (code),
  `--font-heading` (h1–h3; without it `--font-display`), `--measure` (README text width); `--border-w` (every border of the socle)
  and `--shadow-card` (cards and panels, the `card-frame` class), both consumed since lot B2 (see "Layout hooks");
- fonts: `@font-face` with a relative `url("./fonts/…")`, or `@import` of an installed `@fontsource` package. Latin subset, two
  weights at most: the weight budget is 160 KB per page (CDC §5). `00-base` keeps Schibsted Grotesk and JetBrains Mono.

The contrast of the light and dark palettes must stay AA (4.5:1 for text).

### theme.ts (the manifest)

```ts
import type { ThemeManifest } from '../../lib/theme-schema.ts';
const manifest: ThemeManifest = {
  id: '05-brutalisme',                       // = the directory name
  name: 'Brutalism',
  layout: {
    home: { hero: 'centered', sections: ['stats', 'facets', 'newCrates', 'collections', 'latestUpdates', 'free'], columns: 2 },
    crate: { facts: 'right' },
    searchDefault: 'cards',
  },
  search: { cardMeta: [] },
  hero: 'none',
  crateName: 'text',
  readme: 'card',
  inlineOnReadme: { versions: false, dependencies: false, dependents: false },
  optional: { latestUpdates: true },
  zones: { 'home.free': 'HomeFree', 'search.filters.free': null, 'crate.versions.free': null, 'crate.readme.after': null },
};
export default manifest;
```

Every key is required. An unknown key, a missing key or a value outside its list fails the build with every problem listed, e.g.:

```
[theme] invalid manifest src/themes/99-smoke/theme.ts (2 problems):
  - layout.searchDefault: "list" is not one of "cards" | "table"
  - zones: unknown key "crate.aside.free" (allowed: home.free, search.filters.free, crate.versions.free, crate.readme.after)
```

The lists (`MANIFEST_ENUMS` in `src/lib/theme-schema.ts`) hold only what the socle renders today. The other variants of the
architecture document (`crateName: 'dot-svg'`, `readme: 'bare'`; `split` and `facts-top` are rendered since lot B2) are added to the list
together with their rendering. `hero: 'light'` and `optional.latestUpdates` are rendered (see below). `inlineOnReadme` is rendered (CDC C23-C25): a
`true` shows that list in full on the README page, and its tab and sub-page do not exist (`isInline`, `src/lib/crate-view.ts`).

What the manifest can not do:

- remove the cards/table switch of `/crates.html` (CDC R9): `searchDefault` only picks the view shown first;
- add a zone: the four `zones` keys are the three zones of the CDC (C28 has two possible places, fill at most one);
- hide a mandatory element (skip link, menu, header search, theme switch, install block, facts, licence, footer…): they have no key.

### Optional elements (lot B1b)

The manifest takes or leaves these; the socle renders them, the theme only chooses:

- `optional.latestUpdates` (CDC A15, boolean): the "Latest updates" block of the home page (releases of crates already in the
  index, `src/components/home/LatestUpdates.astro`). When on, the list "New crates" (CDC A8: the first release of each crate,
  `src/lib/home-updates.ts`) replaces "Recently updated". `00-base` is on, `99-smoke` is off. Both lists read `releases.json`;
  pre-releases and unavailable releases are left out.
- `hero: 'light'` (CDC A16): the theme's `zones/Hero.astro` is rendered above the home title, decorative (`aria-hidden`), with no
  script and no raster image. Its animation is CSS only and is stopped by `prefers-reduced-motion`. Budget: 20 KB transferred per
  page at most, inside the 160 KB weight budget (CDC §5). The file is required: a `light` hero without it fails the build. `zones/`
  holds the free zones and this component; `Hero` is not a free zone key.

### Free zones

| Key | CDC | Where | Props (read-only) |
| --- | --- | --- | --- |
| `home.free` | A14 | home page, below the search and the figures | `home` (home.json), `releases` (releases.json), `stats` (stats.json), `base` (root prefix) |
| `search.filters.free` | R18 | `/crates.html`, filters column; hidden without JS | `base`; live data through the `alire:results` event |
| `crate.versions.free` | C28 | Versions tab, after the list | `crate` (the crate record), `base` |
| `crate.readme.after` | C28 | README tab, after the README | `crate`, `base` |

The value is the base name of a component of `zones/` (`'HomeFree'` = `zones/HomeFree.astro`), or `null`.

Rules (CDC §0): real index data only, named in the theme README; never a health, popularity or judged-recency signal; static
(no `client:*`: `npm run lint:dist` fails on any island in a crate page); accessible; never pushes the search or the install block
below the fold.

`search.filters.free` gets its data from the socle: when that zone is filled, `/crates.html` dispatches on `document` an
`alire:results` event, detail `{ query, filters, sort, names, count, view }` (`filters` = the qualifier terms of the query: `#tag`,
`-#tag`, `@login`, `is:`, `os:`, `target:`, `state:`, `depends:`), once the list is adopted and again whenever one of them changes,
including a filter change that leaves the same rows (the last detail is also in `window.alireResults`). The zone's own `<script>`
listens to it (`src/themes/99-smoke/zones/SearchFree.astro` is the example, checked by `npm run test:demo`).

Links from a zone to a crate or a release go through `crateHref(base, name)` / `releaseHref(base, name, version)` of
`src/lib/demo.ts`, followed by `{offDemo(name) && <DemoMark />}`: in demo mode they then point to the current site when the crate
is not rendered (`src/themes/99-smoke/zones/HomeFree.astro` is the example).

## Développement (`npm run dev`)

- `npm run dev` lance `astro dev` (`scripts/dev.mjs`) et affiche une ligne : thème choisi et sa source.
- Thème : 1) `ALIRE_THEME` si défini ; 2) sinon la branche git `themes/<id>` si `src/themes/<id>/` existe ; 3) sinon `00-base`.
- Hôte : IP Tailscale de la machine (100.64.0.0/10) si présente, sinon `localhost`. Port : `PORT` ou 4400 (4321–4324 restent aux e2e, déplaçables par `E2E_PORT`).
- `npm run dev:demo` : même chose avec `ALIRE_DEMO=1` (25 crates, démarrage rapide).
- Arguments passés à `astro dev` : `npm run dev -- --port 4500`.
- `astro dev` tourne en arrière-plan (détaché) : arrêter `npm run dev:stop`, état `npm run dev:status`, logs `npm run dev:logs`.

## E2E : port et verrou (lot P0b)

- Le bloc e2e compte **6 ports**. Les quatre serveurs de test forment le premier bloc : sous-chemin `/alire/preview/v2/` sur **4321**, racine sur 4322, fixture sur 4323, fixture sous `/preview/` sur 4324 (par défaut). Les deux serveurs que `menu-links` lance lui-même suivent : `astro dev` à base+4 (4411 par défaut) et `astro preview` à base+5 (4412 par défaut). Sans `E2E_PORT`, ces ports sont exactement les anciens. `E2E_PORT=<base>` décale tout le bloc : base de 1024 à 65530 (le bloc finit alors à base+5, sous 65536), toute autre valeur fait échouer le démarrage (pas de repli sur 4321 ni sur 4411). Chaque worktree prend donc un bloc de 6 ports pour lui seul (`tests/support/e2e-port.ts` : `e2eServers()` et `e2eSpecPorts()`). `playwright.config.ts` et `tests/e2e/helpers.ts` lisent la même valeur (`tests/support/e2e-port.ts`). `reuseExistingServer` reste `false` et chaque URL de contrôle porte le port de son serveur : un worktree ne réutilise jamais le serveur d'un autre.
- **Hors verrou** : les builds de démo et les specs ciblées se lancent avec un port propre au worktree, par exemple `ALIRE_DEMO=1 ALIRE_THEME=<id> npm run build` puis `E2E_PORT=4591 ALIRE_THEME=<id> npx playwright test tests/e2e/<spec>.spec.ts`.
- **Sous verrou machine** (un seul job lourd à la fois) : les builds complets, les suites e2e complètes de validation, les captures et le runner de clôture. Le verrou reste obligatoire pour eux, quel que soit le port.
- Deux exécutions e2e ne se gênent pas tant que leurs `E2E_PORT` donnent des blocs de 6 ports disjoints (par exemple `4591` et `4601`, pas `4591` et `4593` : leurs blocs se chevaucheraient).

## Demo mode (dev loop and screenshots)

Not what the vote publishes (vote sub-sites are full builds, see the top of this page): a fast build for theme work and for the vote
screenshots, whose output must still have no broken link (`npm run test:demo`).

`ALIRE_DEMO=1` renders only the 25 crates of `data/demo-crates.toml` (frozen on `themes/base`; the build fails if a name is not a
live crate):

- crate pages, their sub-tabs and their release pages exist for those 25 only (`demoPaths`, `src/lib/demo.ts`);
- the data step is unchanged: counts, the home figures, `/crates.html` (every crate), tags, Used by and the search index are those
  of the whole registry;
- every link to another crate or release goes to the current site and its text ends with "→ current site" (server-rendered
  lists, the search suggestions and rows built by the search island alike);
- every page carries the banner of CDC G15: "Theme preview: only 25 sample crates are rendered in this theme. The full list is
  real; other crates open on the current Alire site. This is intentional.";
- after the build (`src/integrations/theme-demo.mjs`), the per-crate files outside the set are removed: JSON twins
  (`api/v1/crates/`, `api/v1/ci/`), badges (`badges/`) and raw READMEs (`readme-md/`); the Atom feed (`feeds/releases.xml`) and
  `api/v1/releases.json` keep every entry, but an entry of a crate outside the set links to the current site.

Measured on 2026-12-14 (Apple Silicon Mac, full render, data step included): normal build about 40-55 s (7 128 pages, 12 008 files,
232 MB); demo build about 25-35 s (1 492 pages, about 1 700 files).

## Proving 00-base

A build without `ALIRE_THEME` must equal `main` except where the mechanism imposes a change. Build `main` first (same inputs), keep
its `dist/`, build this branch, then:

```sh
node tools/dist-diff.mjs /tmp/dist-main dist
```

`tools/dist-diff.mjs` normalises content-hashed asset names. Expected differences: the build clocks (`api/v1/meta.json`,
`api/v1/pending.json`, `status.html`, `publish/pending.html`, as between any two builds), `crates.html` (the cards/table switch),
the CSS bundle (tokens moved to `00-base/tokens.css`, same values) the two search bundles (demo support), and since lot B2 the `card-frame` class on cards, `data-facts-layout` on crate pages, the `contents`
wrapper of the home hero and the island props of `/crates.html`. Nothing else: the rendered text, links and order are those of before.

## Layout hooks (lot B2)

The socle offers these points of attachment. Each is a manifest key (enumerated, required, validated) or a file of `zones/` that
REPLACES a socle component (`SLOT_FILES` in `src/lib/theme-schema.ts`). The defaults are the values of `00-base`: the site as it was.
Since lot B2, `layout.home` and `layout.crate` are objects and `search` is a required key: a manifest in the old string form fails the build.

| Hook | Where | Values (00-base in bold) |
| --- | --- | --- |
| Home hero | `layout.home.hero` | **`centered`** (title, search and install line in the middle) · `split` (the same on the left, the figures panel on the right) |
| Figures panel | file `zones/HomeAside.astro` (only with `split`) | replaces the socle's table of the five index figures; prop `home` (`HomeFacts`, read-only) |
| Home blocks | `layout.home.sections` | ordered list of block ids; a block not in the list is not rendered. Ids: `stats`, `facets`, `newCrates`, `collections`, `latestUpdates` (also needs `optional.latestUpdates`), `free` (zone `home.free`), `mostUsedTags`, `mostUsedCrates`. **00-base**: `stats`, `facets`, `newCrates`, `collections`, `latestUpdates`, `free` |
| Columns of list blocks | `layout.home.columns` | `1`, `2` or `3` from md. Consecutive list blocks (`newCrates`, `collections`, `mostUsedTags`, `mostUsedCrates`) share one grid. **00-base**: `2` |
| Crate facts | `layout.crate.facts` | **`right`** (aside, from lg) · `top` (install block right under the title, facts as a band above the README; the DOM follows the reading order) |
| Wordmark | file `zones/Wordmark.astro` | replaces the header visual. **Contract: inline markup only** (SVG text and shapes): no frontmatter `import`, no `src`/`href`/`srcset`/`data` attribute, no `url()`, no `@import`, no external URL, no image, script, link or event handler, so the component references no file. Budget 10 KB on its source. Checked by `astro.config.mjs` through `wordmarkErrors` (`src/lib/theme-schema.ts`), which lists each problem. The home link and its accessible name "Alire home" (exact) stay the socle's |
| Card meta | `search.cardMeta` | **`[]`** · `['dependents']`: a `data-meta="dependents"` cell with the number of direct dependents of each crate (the number only; the table view's column header gives the label, the cards view labels it from CSS, and `data-one` marks a count of 1), on each card or row of `/crates.html` (the same count as the Dependents tab). A theme may style it in `tokens.css` (`[data-meta="dependents"]::before`) |

The data the blocks read is `src/generated/home.json`: `most_used_tags` (tags on the most crates) and `most_used_crates` (direct
dependents of the latest release, the count of `dependents.json`), both computed by `scripts/lib/home.mts`, eight entries each.

Tokens the socle consumes since lot B2 (declared with their 00-base values in `00-base/tokens.css`):

- `--border-w`: the width of every border of the socle (`border`, `border-t/b/l/r/x/y`, `pill-link`). Tailwind's own border utilities
  hard-code 1px: the socle overrides them in `src/styles/global.css`.
- `--shadow-card`: the shadow of cards and panels (`card-frame`). 00-base: `0 0 #0000`, a transparent layer (not `none`: the cards keep
  the ring of the shadcn `Card` through the same box-shadow list as Tailwind).
- `--font-heading`: the font of h1 to h3. Without it (a theme that does not declare it) the headings take `--font-display`, the h1 font
  of before.

- `--heading-weight` (00-base: `800`) and `--heading-tracking` (00-base: `-0.025em`): the weight and letter spacing of the socle's h1 (the
  home title, the crate title, the other page titles). They replace the classes `font-extrabold tracking-tight`, through the utilities
  `heading-weight` and `heading-tracking` (`src/styles/global.css`); a utility rather than a base rule, so an h1 that never had these
  classes keeps the weight it inherits.
- `--subheading-weight` (00-base: `700`): the weight of the socle's h2 that were `font-bold` (utility `subheading-weight`). The h2 and h3
  that are `font-semibold` keep Tailwind's class: they are not tokenised. The rendered weight of a theme that declares no token is 700.

Rules: a component can be replaced only where the table above says so; a free zone stays one of the four `zones` keys; the mandatory
elements (header, search, install block, facts, licence, footer) have no key. The `99-smoke` theme sets every hook, and
`tests/e2e/theme-b2.spec.ts` checks each of them on its build (`ALIRE_THEME=99-smoke npm run build`, then
`npm run test:e2e -- tests/e2e/theme-b2.spec.ts`; the spec is skipped on any other build).

## Where lot B1 plugs in

- New variants: add the value to `MANIFEST_ENUMS` and render it where the manifest is read (`theme.layout.*` in the pages).
- Optional elements (`optional`): add the key to `OPTIONAL_KEYS` (`src/lib/theme-schema.ts`) and read it in the component (done for
  `latestUpdates`, see "Optional elements" above).
- `inlineOnReadme`: the README tab (`src/pages/crates/[name].astro`) and the sub-tab routes (`subTabPaths`, `src/lib/crate-view.ts`).
- `probe` (optional, absent by default): `{ facts: 'src/themes/<id>/…/Facts.astro' }`, the crate facts template the incremental gate edits (scenario
  (e), see "Incremental check" above). Only the path shape is validated here; `scripts/check-incremental.mjs` checks that the file exists.
- Badge buttons: `src/components/crate/FactsCard.astro`. Sticky Sections menu: `CrateLayout.astro` / `ReadmeCard.astro`.
- Builds page: a new route `src/pages/crates/[name]/builds.astro` built from `subTabPaths` (demo filtering included).
- Dependencies summary: `src/pages/crates/[name]/dependencies.astro`. Latest updates (A15): `src/components/home/LatestUpdates.astro`.
- `llms.txt` and per-crate Markdown (CDC G14, done): `scripts/write-llms.mjs` runs after `write-stubs.mjs` in `npm run build`. It
  writes `llms.txt` and `crates/<name>.md` (name, facts, install commands, README copy when one is published). A demo build writes
  only the demo set, so nothing needs pruning afterwards.
- The contract test `tests/e2e/theme-contract.spec.ts` (ARCHITECTURE-THEMES §3) runs against each theme build.

## Lot B3 options (suite par thème, manques du socle)

Every option below is a key of the manifest (`src/lib/theme-schema.ts`, validated, enumerated) or a token. The default is the value of
`00-base`, the site as it was: a theme that sets nothing gets nothing new.

| Key or token | Values (00-base in bold) | Where it shows |
| --- | --- | --- |
| `layout.home.title` | **`wordmark`** ("alire", the h1 as before) · `tagline` ("The registry of Ada and SPARK crates", the socle's English tagline, h1 at a smaller size) | the home h1 |
| `layout.home.latestUpdates` | **`block`** (full width, after the list grid) · `grid` (one compact cell of the list grid next to newCrates / collections) | home blocks (`src/lib/home-blocks.ts`) |
| `layout.home.blockStyle` | **`plain`** · `panel` (newCrates, mostUsedTags, mostUsedCrates, latestUpdates and free each in a bordered panel: tinted head `--panel-head-bg`, ruled rows, values on the right) | home blocks (CSS `.home-panel`, the markup is unchanged) |
| `layout.crate.facts` | **`right`** · `top` (the facts as a bordered grid of 16 rem cells: 2 to 4 columns on a wide page, no card; the reading order is the same) | crate pages (`FactsCard layout`) |
| `layout.crate.install` | **`plain`** · `band` (the install block as a full band: `--primary` background, `--primary-foreground` text, AA) | crate pages (`InstallCard band`) |
| `search.cardMeta` `dependents` | none (00-base) · `dependents` (a fourth cell per row: the count alone, empty when the crate has none; a fourth column in the table view; the cards view labels the count from CSS) | `/crates.html` (`StaticList.astro`, the island builds the same cell) |
| `--rule-header`, `--rule-footer` | the 00-base line (`var(--border-w) solid var(--border)`) | any CSS `border` value (`3px double currentColor`) |
| `--shadow-card-interactive` | none (00-base) | the cards that are links (`card-link`, the home stat tiles); panels keep `--shadow-card` |
| `--nav-item-border` | `none` (00-base) | each link of the header nav (`.nav-item`); `--nav-item-pad-x` sets its side padding |
| `--panel-head-bg` | unset: falls back to `--code-bg` | the head of a home panel (`layout.home.blockStyle: panel`) |

The freshness of the data (B3-3) is an input of the socle's figures panel (`components/home/HomeAside.astro`, `split` hero):
`freshness` (index sync, CI copy with its source, site build, each with a status; the legend lists only the statuses shown). A theme
that replaces the panel with `zones/HomeAside.astro` gets the same data only if it reads it itself.

Checks: `tests/unit/theme-b3.test.mts` (the keys and the grouping), `tests/unit/home-freshness.test.mts`,
`tests/unit/home-aside.test.mts`, `tests/e2e/theme-b3.spec.ts` (one block per option, on the build that sets it and on 00-base). The
theme suite (`tests/e2e/*.spec.ts`) skips what a theme switches off with `test.skip(cond, 'theme: …')`, reading the manifest through
`tests/e2e/theme.ts`; the skipped checks have an equivalent in `theme-b3.spec.ts`.

### Expected differences of 00-base after lot B3

The markup is not byte-identical to lot B2, and this is what changed (checked with `tools/dist-diff.mjs` against the B2 build):
the header, footer and nav links carry the classes `site-header`, `site-footer` and `nav-item` (their rules reproduce the 00-base
borders, padding and shadows: header and footer rules come from `--rule-header` / `--rule-footer` with the 00-base values, the nav
border is `--nav-item-border: none`); the home stat tiles that are links carry `card-link` (same shadow, 00-base has none); the CSS bundle
hash changes with the new rules and tokens, declared with their 00-base values. The crate list rows of `/crates.html` are unchanged
without `cardMeta`, and the crate pages differ only in the classes above. The rendering claim (no visual change) rests on the 00-base
e2e suite (564 pass, 9 skipped by reasoned skips), not on a computed-style diff of every element.

### Page-weight budget (decided by the owner)

The unit of the budget is the byte transferred (compressed), not the raw byte. Under `00-base`, `tests/e2e/crates-list.spec.ts` keeps its
raw check: the HTML of `/crates.html` stays under 550 000 bytes (an internal guard, not the official budget; it was 450 000 bytes until
lot B5, raised to 500 000 by decision because R10 adds the version links, about 36 KB raw; raised to 550 000 on 2026-12-17, lot F4, by
orchestrator decision: lot F1's build-time facets and help left 626 bytes of margin). Under any other theme, the same test does not assert the list's weight: since 2026-12-16 (owner decision) `crates.html` is an
exception to the 160 KiB ceiling. Its gzip weight (node:zlib, default level) is measured and written to the test output (`[weight] … (measured only)`),
as in the contract. The 160 KiB ceiling stays on the README pages of `tzif` and `hal`.

## Pages de thème (lot B5)

The socle keeps the data and the routes; a theme owns its pages and components. Owner decision of 2026-12-15: the socle is **data only**.
It keeps the data pipeline (index, versions, dependencies, dependents, counters, the sanitised README, the computed install commands),
the data frozen identically for every theme, the routes and `getStaticPaths`, the full build, the headers and the CSP. A theme may copy
a socle component into its folder; it is never forced to use one. Each theme is a complete site (every crate); `ALIRE_DEMO=1` is only the
dev loop and the captures.

### Page templates

A theme provides a template for a page by adding `src/themes/<id>/pages/<Name>.astro`. The route asks `themePage(name)`
(`src/lib/theme-pages.ts`) at build time: the file is rendered with the page's typed data; without the file, the socle's own template is
rendered, with the same data and the same markup as before lot B5 (`00-base` is proven identical, see "Expected differences" below).
Any other file name in `pages/` stops the build (a typo would otherwise be ignored).

| Name | Page | Socle template (`src/components/pages/`) | Data type |
| --- | --- | --- | --- |
| `Shell` | envelope of every page of the build (head, header, footer, skip link; same props as `layouts/Base.astro`; a named slot `head` puts its children in the `<head>`, lot H-A: `/crates.html` preloads the search index with it. A theme's Shell that wants the preload renders `<slot name="head" />`) | `layouts/Base.astro` | the props only |
| `Home` | `/` | `HomePage.astro` | `HomeData` |
| `Crate` | `/crates/<name>.html` (README tab) | `CrateReadmePage.astro` | `CrateData`, tab `readme` |
| `CrateVersions`, `CrateDependencies`, `CrateDependents`, `CrateBuilds`, `CrateLicenses` (F3) | the sub-tabs | the route with `CrateLayout` and the list component | `CrateData`, its tab |
| `CrateCode` (F2) | `/crates/<name>/code.html`, only for a readable source (section "Onglet Code (lot F2)") | the route with `CrateLayout` and the kit's `CodeBrowser` | `CrateData`, tab `code` |
| `Release` | `/crates/<name>/<version>.html` | `ReleasePage.astro` | `ReleaseData` |
| `CratesIndex` | `/crates.html` (list and search) | `CratesIndexPage.astro` | `CratesIndexData` |
| `Tags`, `Tag` | `/tags.html`, `/tags/<tag>.html` | `TagsPage.astro`, `TagPage.astro` | `TagsData`, `TagData` |
| `NotFound` | `404.html` | `NotFoundPage.astro` | `NotFoundData` |
| `Explore` (lot F4) | `/explore/<topic>.html` (`spark`, `embedded`: one template, the data says which) | `ExplorePage.astro` | `ExploreData` |
| `ExploreIndex` (lot F4) | `/explore.html` (the landing page of the menu entry "Explore") | `ExploreIndexPage.astro` | `ExploreIndexData` |

The order of the crate page is suggested, not imposed: the title (the crate name, with its description) comes first, then the theme places
the version, tags, facts and install block where it wants (before the README, in a left or right column). A tombstone (removed crate) keeps
the socle's page. The socle pages that are not in the table (status, docs, install, publish) stay the socle's.

### Data API (`src/lib/theme-data.ts`)

The routes build each object once; the socle template and a theme template receive the same object. Every field is read by the socle
template (a field nobody reads is a bug). Values are plain: text, links, lists, counts, the sanitised HTML.

- `HomeData`: `base` (root prefix), `figures` (the `home.json` figures: `crates`, `releases`, `spark`, `spark_pct`, `embedded`,
  `spark_embedded`, `as_of`, `index_commit`, facets), `freshness` (`builtAt`, `indexSyncedAt`, `ciSnapshotAt`, `ciSource`), `releases`,
  `stats`, `newCrates` and `updates` (CDC A8 and A15, `splitReleases`), `latestUpdates` (`optional.latestUpdates`), `layout` (the manifest's
  `layout.home`), `demo` (undefined outside demo mode: `names`, `site`), `search` (`indexUrl`, `action`).
- `CrateData`: `base`, `tab` (`readme` · `versions` · `dependencies` · `dependents` · `builds` · `code`), `crate` (the crate record of `crates.json`:
  `name`, `description`, `version`, `versions`, `dependencies`, `licenses`, `executables`, `system_packages`, `toolchain`, …), `variant`
  (`source` · `system` · `toolchain`), `typeLabel` (library, executable, system package, toolchain), `latest` (the latest release record),
  `executables`, `licenses` (parsed SPDX, each identifier with its link), `versionHref`, `usedBy` (`direct`, `transitive`, `method`; lot F6: `viaProvides` = `{groups: [{name, versions, dependents, unchecked, unmet}], total}`, `viaProvidesMethod`, `viaProvidesHref`, see "Dépendants via provides (lot F6)"),
  `tabs` (`id`, `label`, `count`, `href`, `anchor`, `current`; inline tabs are not listed; `count` on Versions, Dependencies and Dependents (direct):
  in 00-base the tabs are the only place of the README page with those counts, lot T2), `inline` (`versions`, `dependencies`,
  `dependents`: the lists shown on the README page), `layout` (`facts`, `install`), `tagPages` (tags that have a page), `title`,
  `description`, `crumbs`, `readme` (README tab only: `view` (`readme` · `long` · `none`), `entry`, `longHtml`, `rawHref`, `readmeHref`,
  `readmeLinkable`, `sections` (for the table of contents), `repoHref`, `repoText`), `code` (F2, every tab; null when the latest release is
  not readable, then there is no tab `code` and no Code page: `source` (`CodeSource`: `forge` (`github` · `gitlab` · `codeberg`), `owner`,
  `repo`, `projectPath`, `ref` (the commit, or the snapshot's tag), `subdir` ('' = the root), `sourceKind` (`git` · `archive-snapshot`),
  `webUrl`, `archiveUrl` and `archiveName` (snapshot only), `downloadUrl`), `href` (the Code page), `origins` (Code tab only: every release with
  an origin, newest first, compact `[version, kind, url, commit, subdir, archive_name]`, for `?version=`)), `demo`.
- `ReleaseData`: `base`, `release` (the release record of `releases.json`: `crate`, `version`, `latest`, `prev`, `next`, `available`,
  `prerelease`, `description`, `website`, `origin`, `dependencies`, `licenses_list`, `maintainers`, `authors`, `tags`, `diff`, …), `tagPages`,
  `known` (crate names of the build), `ci` (`snapshotAt`, `cells`, `crateHasCi`), `codeHref` (F2: "Browse code", the Code page, `?version=<v>`
  for a release other than the latest; null when this release is not readable or the crate has no Code page), `date` (`iso`, `text`, `kind`),
  `isLatest`, `changes` (F5, below), `title`, `description`, `demo`.
- `ReleaseData.changes` (F5, `ReleaseChanges`; rendered by the kit `ReleaseDiff`): `crate`, `version`, `state` (`first` no earlier release ·
  `none` nothing but the version differs · `source` only the pinned source moved · `changes` anything else), `prev` (the previous release
  in version order, pre-releases and withdrawn releases included: `version`, `href` (its page), `prerelease`, `withdrawn`; null for the
  first), `depHrefs` (page of each dependency named in the diff that is a crate of the build) and `diff` (`scripts/lib/diff-view.mts`
  `DiffView`, null for the first; every text is a list of parts, an address a click-to-reveal part): `against` (= `prev`'s version and
  states), `license` (`from` → `to`, a side null when the manifest has none; null when unchanged), `origin` (`from` → `to` one-line
  summaries "git <repository> at <12 hex>" or "archive <url>", and `compare` {`href`, `forge`}: the forge's comparison page, ONLY when
  both sides are commits of the same https repository on GitHub, GitLab or Codeberg; sr.ht has no comparison page; `changed` (the summary
  differs) and `details` (review r1: every other field of the origin table that changed, e.g. `hashes`, `archive-name`, `binary`: `label`,
  `attr`, `from` / `to`, a side null when the field is absent); null when unchanged, or for a per-platform origin, then in `changed`), `dependencies` (`added` / `removed` {`name`, `constraint`, `when`}
  and `changed` {`name`, `when`, `from`, `to`}; `when` is the case() condition, "os = linux and …", null when always), `lists` (a key
  whose value is a string or a list of strings: `added` / `removed` items, `reordered` when only the order changed), `changed` (other
  values: `from` / `to`, a string as written, anything else as canonical JSON; `people` for maintainers / authors), `added` / `removed`
  (keys present in one release only, with their `value`). Every manifest key lands in one of these groups (the frozen index has 27
  top-level keys; `version` is never reported, `name` never differs within a crate).
- `CratesIndexData`: `base` (`./`), `crates` (sorted by name), `cardMeta` (`search.cardMeta`), `dependents` (direct dependents per crate,
  only with `cardMeta: ['dependents']`), `demo`. Since lot B7 each crate is a `CrateCard`: `name`, `version` (latest), `description`,
  `tags`, `logins` (maintainers), `license` (the manifest's expression as text, or null), `usedBy` (direct dependents of the latest release,
  the "Used by" count), `published` (`iso`, `text` = YYYY-MM-DD: the date the latest release entered the index, the key of the sort
  "Recently released"; null when unknown or before the index migration). The socle's rows show `published` after the version; `usedBy`
  with `cardMeta: ['dependents']`; `license` is for the themes' cards (the socle's rows stay under the size guard of `/crates.html`).
  Since lot F1: `syntax` (the help "Query syntax": one `SyntaxEntry` per term, `term`, `example`, `href` = `?q=<example>`, `text`), `facets`
  (the Filters for the empty query, computed at build: per group `tags`, `logins`, `is`, `target`, `os`, `state` its first values with
  their counts and `total`, the number of values) and `facetsProp` (the same, encoded for the island's `initialFacets`). See "Recherche à
  la GitHub (lot F1)".
- `CrateData.versions` (B7-4; Versions tab, and the README tab when `inlineOnReadme.versions`; else null): `list` (newest first; each
  `version`, `href` (its release page), `date` (`iso`, `text`, `kind`), `state` (`stable` · `prerelease` · `withdrawn`), `latest`,
  `sourceHref`, `sourceMasked` (a source URL holding an address: text for `Parts`, never a link), `dependencies` (of THAT release: `name`, `href` or null, `constraint` (text parts), `when`)) and `groups` (by major version,
  `major`, `label` ("8.x", "0.6.x"), `versions`; null at ten releases or fewer: `VERSION_GROUP_AT`, `src/lib/versions.ts`).
- `CrateData.builds` (B7-5; Builds tab, else null): `snapshotAt`, `jsonHref`, `latest` (the latest release, null without release) and
  `older` (the earlier releases that have results). A release: `version`, `href`, `summary` (counts by tone `ok`, `fail`, `warn`,
  `untested`, `unknown` and `total`), `os` (every result, sorted: `os`, `label`, `distros` [{ `distro`, `results` }]), `matrix` (`majors`,
  `groups` [{ `os`, `label`, `rows` [{ `distro`, `cells` [{ `result`, `others` } or null] }] }], recent results only), `byState` (recent
  results by tone, fails first), `staleOs` (the stale results, grouped as `os`); a result: `gnat`, `major`, `status`, `label`, `short`,
  `glyph`, `tone`, `day`, `at`, `stale` (older than 90 days before the snapshot: tone `unknown`, "No recent data"), `os`, `osLabel`, `distro`.
- `CrateData.people` (H-B; every crate tab): `PersonEntry[]` = `{ name, roles, email_obf }`, one entry per person. `maintainers` and `authors`
  of the record are merged on the name (trimmed, spaces collapsed, case-folded; `src/lib/people.ts`); `roles` = `maintainer` and/or `author`
  (text, never colour alone); `email_obf` = the obfuscated address (revealed on demand, never in clear); `name` null = "Anonymous". Two
  entries with one name and two different addresses stay two people. The forge logins (`maintainers_logins`) are NOT attached to a person:
  the manifest does not pair them with names, so they are listed apart in the same block (`crate.maintainers_logins`). Decision of the
  orchestrator (2026-12-18): this compromise is kept, no pairing is assumed; pairing would need the index to say which login belongs to which person.
- Builds results (H-B, owner decision option a, 2026-12-18): each result of a Builds page (`BuildsRelease.astro`, `BuildsGrid.astro`, through
  `BuildLinks.astro`) links to its result file and to its build log, both on the `results` branch of alire-project/alire-crates-ci. Path:
  `status/<first two letters of the crate>/<crate>/<version>/<platform>/<distro>/gnat=<gnat>/<crate>-<version>.yaml`, log `….yaml.log` beside it
  (`src/lib/ci-links.ts`). `BuildResult.recordHref`, `logHref`, `logIsRun`. Option (b): a result file carrying `run_url` (an Actions run or job
  of alire-crates-ci, validated by `validRunUrl`) has that page as its build log, in priority; the data does not carry it today (asked to the
  owner). The `.yaml.log` files are not in the local sparse copy (`status/**/*.yaml` only): their existence is from the observed format of
  `docs/data-model.md`, to be checked on the branch.
- `CrateData.licenseTree` (F3; Licenses tab, else null) and `ReleaseData.licenseTree` (every release page): a `LicensesPart`, see "Licences
  déclarées (lot F3)" below. `CrateData.licenseSummary` (F3; README tab, else null): `version`, `licenses`, `toVerify`, `nodes`, `tabHref`.
- `TagsData`: `base`, `items` (the tag list with counts and A–Z groups). `TagData`: `base`, `group` (`slug`, `crates` with name and
  description). `NotFoundData`: `base`.
- `ExploreData` (lot F4, see "Pages Explore"): `base`, `id` (`spark` · `embedded`), `tag`, `title`, `short`, `pageTitle`, `description`,
  `crumbs`, `topics` (the switch: `id`, `label`, `href`, `current`), `asOf`, `indexCommit` (7 hex digits), `recentDays` (90), `indexTotal`,
  `sharePct`, `all` / `libraries` / `programs` (an `ExploreLink`: `query`, `count`, `href` = `crates.html?q=<query>`), `maintainers`,
  `updated90`, `presets` (`ExploreLink` + `label`, `sortOnly`), `mostUsed`, `mostRecent` (a crate or null), `start`, `widely`, `recent`
  (crates: `name`, `version`, `description`, `tags` (the index tags, the topic tag included), `logins`, `dependents`, `updated` {`iso`, `text`}
  or null, `href`, `offDemo`, and the crate list's card fields: `license` (the licence string; the licences joined by ", " when it is a list;
  null when absent), `published` (`iso` = the first version's `added_on`, `text` = its day; null when the date is unknown or before the index
  migration), `authors` (the names in index order, null names left out)), `targets` (null on SPARK; rows: `ExploreLink` + `tag`, `label`, `detail`, `crates` [{ `name`, `dependents`, `href`,
  `offDemo` }]), `targetsHidden` (labels of the rows under two crates), `cotags` (`ExploreLink` + `tag`), `cotagsTotal`, `byDependents`,
  `byNewest` (the "All, by dependents" / "All, newest first" links), `rules` (the "How this list is built" line of each block: `figures`,
  `presets`, `start`, `widely`, `recent`, `targets`, `cotags`), `demo`. `ExploreIndexData`: `base`, `asOf`, `topics` (`id`, `title`,
  `blurb`, `tag`, `count`, `href`).

### Reusable behaviour (importable, never imposed)

From `$lib` or `src/components`: the search island (`components/search/CrateSearch.svelte`, the list and the suggestions), the theme
switch and the header search (`layouts/Base.astro`), the copy of a command (`components/crate/InstallCard.astro`), the README sanitiser and
its view rule (`lib/markdown.ts`, `lib/readme.ts`, `readmeView`: the long description wins over the README, do not change it), and the
links of demo mode (`crateHref`, `offDemo`, `DemoMark` in `lib/demo.ts`). A theme that uses one of them keeps the rule of CDC §0; a theme
that copies one owns the copy.

### Contract (`tests/e2e/theme-contract.spec.ts`)

It runs on every build, 00-base included, and is never ignored by the scope. It checks every OBLIGATOIRE row of the CAHIER on the pages a
theme may replace, by behaviour (the table is section "Couverture du contrat" below), on the reference crates `tzif`, `hal`, `aflex`,
`septum`, `curl` and `gnat_native`, and it does not assume the DOM of the socle (roles, names, text, URLs, the `data-req` hooks):

- the global hooks `G1`, `G2`, `G3`, `G6`, `G7` are present on every page, and their behaviour is checked (skip link first, home link, menu);
- the behaviour of each row: the list's view switch (`R9`), the filters (`R6`), the sort (`R7`), the SPDX links (`C7`), the contact buttons
  (`C11`), the tags (`C12`), and so on;
- axe-core: no serious or critical violation, in light and in dark;
- the weight (CAHIER:264–268): the bytes transferred with a cold cache by the first render: HTML, stylesheets, scripts and fonts; text
  gzipped, binaries (fonts) as transferred. Asserted at most 160 KiB on the README page of a crate (`tzif`, `hal`) only. The list and search page (`crates.html`), the home
  page, the 404 page and the other crate pages are measured and written to the test output only (exception decided by the owner on
  2026-12-16 for the list page). See the paragraph below for 00-base;
- no horizontal overflow at 320 and 390 px;
- no broken internal link (80 at most per page).

**Plafond appliqué aux thèmes candidats.** The weight ceiling is a parameter of the contract, not a skip: for `ALIRE_THEME=00-base` (not a
candidate for the vote) the contract measures and writes each figure (`[weight] …` in the test output) and asserts nothing; for every other
theme (01–09, `99-smoke`, `98-contract-broken`) the budget pages (the README of `tzif` and `hal`) must be at most 160 KiB. The figures of 00-base go to the backlog (a subset
of the socle's fonts).

A theme must keep the behaviour of its own templates (`99-smoke` shows how). Three negative fixtures prove the contract fails for the right reason:
`ALIRE_THEME=96-contract-broken-search` (review r2, F1: the socle's list page, but a click on a facet and a change of the sort select are
stopped before the island sees them; every element a presence check looks at is there: the R6 and R7 behaviour tests fail),
`ALIRE_THEME=98-contract-broken` (its home has no search: the A2 test fails) and `ALIRE_THEME=97-contract-broken-list` (its list has no
cards/table switch: the R9 test fails). All three are demo builds; none is submitted. Lot F5 adds a fourth:
`ALIRE_THEME=91-contract-broken-release` (its `pages/Release.astro` gives the socle's release page a `changes` dropped to "first release":
the C30 test fails), also a demo build; review r1 F3 adds `ALIRE_THEME=88-contract-broken-release-order` (its changed dependencies show
the new constraint before the old one: the C30 direction check fails), a demo build too.

Lot F1 adds `ALIRE_THEME=87-contract-broken-shift` (the socle's list page, plus a block inserted above the results after `load`, without
input: "C35" fails on the place of the first result) and `ALIRE_THEME=86-contract-broken-cls` (the same block, removed 300 ms later: the
first result ends in its place, "C35" fails on the CLS assertion only, review r1 F3). The F1 tests also fail where they should on the existing fixtures: `96-contract-broken-search`
fails "F1 a" (the facet click never reaches the island, so the box does not get the term) and "F1 b" (the sort select is stopped), and
`92-contract-broken-header` fails "F1 c" (its header form has no suggestions).

Lot F6 adds `ALIRE_THEME=77-contract-broken-provides` (its `pages/CrateDependents.astro` is the socle's page with the direct dependents also
listed in every "Via provides" group: C42 fails on "C42: the direct dependent coap_spark is not listed under Via provides"), a demo build;
review r1 F1 adds `ALIRE_THEME=75-contract-broken-provides-unmet` (its own Via provides region shows the unmet crate as plain text "asis
requires gnat =2019", no link: C42 fails on "C42: the unmet crate asis is a link next to its constraint gnat =2019"), a demo build too.

Lot T2 adds `ALIRE_THEME=74-contract-broken-dup-count` (its `pages/Crate.astro` is the socle's README page with the summary heading "Used by
(N)" put back: the test "T2 each fact once…" fails on "T2: tzif direct dependents count 1 printed once") and
`ALIRE_THEME=73-contract-broken-dup-version` (a line "Latest release <version>" above the summary: fails on "T2: tzif version 3.0.3 printed
once") and, review r1 F1, `ALIRE_THEME=72-contract-broken-dup-license` (a line "License: <expression>" as plain text: fails on "T2: tzif
licence BSD-3-Clause also printed as plain text"), demo builds.

Lot F4 adds two (demo builds, never submitted): `ALIRE_THEME=79-contract-broken-explore-menu` (the socle's envelope copied, its menu
without "Explore": "C41" fails on every page, "C41: the menu has an Explore entry") and `ALIRE_THEME=80-contract-broken-explore` (the
socle's Explore template given two wrong lists: "Also widely used" starts with the first "Start here" crate, and every ready-made search
links the topic alone: "C40 a" fails on `C40: "Also widely used" = …` and "C40 b" on `C40: the ready-made searches, in order, …`).
Review r1 (F1) adds `ALIRE_THEME=76-contract-broken-explore-figures` (the same template given a wrong figure "libraries", the crates of the
first target row reversed, the second row with the first row's count: "C40 a" fails on `C40: figure "libraries" = …`, `C40: "By target"
row RP2040: its crates, …` and `C40: "By target" row ESP32: its count 19`; "C40 b" passes). C40 a uses soft assertions: each wrong block is
reported, not only the first.

### Which e2e specs run for a theme (`tests/e2e/theme-scope.ts`)

A spec that tests the socle's DOM of a page the theme replaces does not run for that theme: `playwright.config.ts` ignores it. The table
`SPEC_PAGES` lists, per spec, the pages it is bound to (a spec with no page runs everywhere). A spec bound to a replaced page is "socle
seulement"; the others are "tous thèmes". It is one table, not a skip per test; `tests/unit/theme-scope.test.mts` checks that every spec
has a row. Under `00-base` nothing is replaced: the whole suite runs.

### Shared capture crate

The demo set (`data/demo-crates.toml`, `shared = ["tzif"]`, 25 crates) includes `tzif` for every theme's captures and comparisons: it has
no long description, so its README is what the crate page shows. The banner's count comes from the demo set. `DEMO_SIZE` in
`scripts/lib/demo-set.mjs` is the size the set must have.

### Starting from a round-4 mockup

Read the round-4 HTML of the direction (`ux-analysis/identity-synthesis-2026-12-12/<NN-slug>/*.html`), then write the templates above in
the theme's `pages/` folder, reusing the data fields and, if needed, the socle components. Keep the `data-req` hooks of the contract and
the first `h1` of the crate page; check with `ALIRE_THEME=<id> ALIRE_DEMO=1 npm run build && npm run test:e2e -- tests/e2e/theme-contract.spec.ts`.

### Expected differences of 00-base after lot B5

Checked with `tools/dist-diff.mjs` against the `themes/base` build (`1092881`), after normalising the hashes:

- `data-req` attributes on the mandatory elements (listed above): no visible change.
- `<div class="contents">` wrappers around the search island of the home page and around the search island and the server-rendered list of
  `/crates.html`: they keep the layout (`display: contents`), and carry the `data-req` hooks.
- The CSS bundle is named `dates.<hash>.css` instead of `Base.<hash>.css` (Vite names the chunk after its first module); its content
  is the old rules, minus the rules that only the smoke theme's hero and pages used.
- Tailwind's sources are the project's, minus the theme templates of the other themes (`astro.config.mjs` writes
  `src/styles/theme-source.css`): the utilities that only another theme's templates use do not reach the bundle. So the 00-base CSS
  loses the rules of the smoke theme's own pages and hero, and keeps every rule of the socle.
- The layout fixes of the home rows (a wrapping row, a shrinkable name link and a break after each underscore of a crate name) are the
  one intended visual change: they only show when a name is too long for its row (320 px); captures before and after are in the report.
- The build clocks, as between any two builds (`api/v1/meta.json`, `api/v1/pending.json`, `status.html`).

Lot B5, review r2: intended differences of 00-base (the socle defects the contract revealed, fixed in the socle):

- `/crates.html`, the help "Query syntax" lists `os:` (the engine handles it).
- `/crates.html`, each version of a row is a link to its release page (`/crates/<name>/<version>.html`), in the server rows and in the rows
  the island builds (same markup).
- `/crates.html`, a crate with more than five tags or maintainers shows the first five of each and a native `<details>` "Show N more tags
  and maintainers" for the rest (same markup in the server rows and the island rows). A crate with at most five of each is unchanged.
- README and long-description: a code block and a table are focusable (`tabindex="0"`) and named (`aria-label` "Code block, scrollable",
  "Table, scrollable"): no visible change, a focus ring when reached by the keyboard. The highlighted code blocks of the docs pipeline are
  unchanged.
- Size of `/crates.html`: the release links add about 36 KB of raw HTML. The raw guard of `tests/e2e/crates-list.spec.ts` under 00-base
  was 450 000 bytes; lot B5 (review r2, for R10) raised it to 500 000 bytes (since 2026-12-17, lot F4: 550 000 bytes, see "Page-weight
  budget"). The official budget (160 KiB transferred) is unchanged.

Nothing else: the crate pages, the release pages, the tag pages and the 404 page differ from the base build only by the `data-req`
attributes and the CSS name.

## Couverture du contrat (review r1, F1 et F2)

`tests/e2e/theme-contract.spec.ts` runs on every build, 00-base included, and is never ignored by the scope (its row in
`tests/e2e/theme-scope.ts` is empty). Each OBLIGATOIRE row of CAHIER-DES-CHARGES.md §1 to §4 is below, with the page it applies to and the
assertion, by behaviour: roles, accessible names, text, URLs, the `data-req` hooks, and the reference data read from `src/generated` at test
time (`tzif`, `hal`, `aflex`, `septum`, `curl`, `gnat_native`). Rows marked "partiel" or "manuel" are not fully automated, with the reason.

**How the list results are found (review r3, F5 and F6).** A theme's list template needs no hook of the socle on its results: the contract
identifies each result by its main link, a rendered `link` whose URL is the crate page `crates/<name>.html` and whose accessible name starts
with the crate name; the crates "shown" are those links, in document order, each crate once. A result row is the `row` (CDC R9) that holds
that link; its cells and the column headers are found by their accessible roles `cell` and `columnheader`, explicit (`role=`) or implicit
(a native `<table>` with `<th>`/`<td>` qualifies). `data-name` (the socle's row attribute) is not part of the contract.
Transversal checks (routes at the root and under the subpath, the 404 status, the meta CSP) are in `tests/e2e/theme-transversal.spec.ts`,
which runs for every theme too.

| Row | Page(s) | Assertion (test title) | Statut |
| --- | --- | --- | --- |
| G1 skip link | every | first Tab stop is "Skip to content" | automatisé |
| G2 wordmark → home | every | link "Alire home" resolves to the site root | automatisé |
| G3 top menu | every | navigation "Main" has Docs, Install, Crates, Tags, Publish | automatisé |
| C41 menu entry Explore (lot F4) | every | "C41": navigation "Main" has the link "Explore", which resolves to `explore.html`; `explore.html` has one h1 and links `explore/spark.html` and `explore/embedded.html` | automatisé (négatif : `79-contract-broken-explore-menu`, échoue sur « C41: the menu has an Explore entry ») |
| C40 Explore pages (lot F4) | `explore/spark.html`, `explore/embedded.html` | "C40 a" (soft assertions, every wrong block reported): one h1; region "Figures": each of the four figures is its number followed by its label (crates, maintainers, updated, libraries); regions "Start here", "Also widely used", "Recently updated" list exactly the crates of `src/generated/explore.json`, in order (so no crate in both of the first two); region "Often tagged with…" = the co-tag searches in order, each with its count; region "By target" (Embedded): one list item per target, in order, each with its search, its name, its count and its crates in order; no such region on SPARK. "C40 b" (F4-3): region "Ready-made searches" = links to `crates.html?q=<query>` with exactly the queries of the data, in order, each non-`sort:` one announcing its count; then each search, and each "By target" row, is opened and must show exactly that many crates (JS) | automatisé (négatifs : `80-contract-broken-explore`, échoue sur « C40: "Also widely used" = … » et « C40: the ready-made searches, in order, … » ; `76-contract-broken-explore-figures`, échoue sur « C40: figure "libraries" = … », « C40: "By target" row RP2040: its crates… », « C40: "By target" row ESP32: its count 19 ») |
| G4 search in header | crate (reading pages) | a `role=search` in the header | automatisé |
| G5 no header search | home, list | no `role=search` in the header | automatisé |
| G6 theme switch | every | with JS: visible, a button named "Theme: …" opening a menu of Light/Dark/System, System checked; without JS: hidden (decision 23) | automatisé (décision propriétaire n°23 : masqué sans JS est conforme, `ux-analysis/DECISIONS-CONSOLIDEES-2026-12-12.md:206` ; la ligne 74 du CDC est périmée sur ce point) |
| G7 status link | every | "Site status" links to status.html | automatisé |
| G10 dates | home | `time[datetime]`, an exact day visible | automatisé |
| G11 no e-mail in title/meta | every | no address in `<title>` or meta description | automatisé |
| G12 new-tab hint | every | every `target=_blank` link says "new tab" | automatisé |
| G13 historic URLs | crate, search | `crates/<name>.html` answers 200, `search/?q=` answers < 400 | automatisé |
| G15 preview/demo line | every | if shown, its text is the CDC text | partiel: conditionnel au build (absent en production ; la ligne des sous-sites de vote n'est pas produite par ces passes) |
| A1 h1 and factual line | home | one h1, "package manager and crate registry for…" | automatisé |
| A2 main search | home | combobox "Search crates"; without JS a GET form to crates.html | automatisé |
| A4 figures are links | home | region "Index statistics/figures", at least five links to crates.html | automatisé |
| A5 as-of line | home | "As of", an exact date, "index commit" + seven hex digits | automatisé |
| A6 tags | home | link "All tags" to tags.html | automatisé |
| R1 h1 "Crates" | list | heading level 1 "Crates" + usage phrase | automatisé |
| R2 no suggestion dropdown | list | no `listbox` after typing plain text (lot F1: term suggestions open only inside a `#tag` / `@login` term, C34) | automatisé |
| R3 query syntax | list | details "Query syntax" lists the nine qualifiers (`os:` added in lot B5, review r2: the engine handles it), and since lot F1 `view:` and `dependents` | automatisé |
| R4 URL and history | list | `?q=` in the URL, Back restores (JS); lot F1: the sort and the view are terms of `q` | automatisé |
| R5 result count announced | list | a `role=status` with the count | automatisé |
| R6 filters with counts | list | region "Filters" with numbers; review r2: the facet of the most frequent tag of the data is clicked: pressed, the URL `q` and the box hold `#tag`, the list shows exactly the crates of the data with that tag; a second click restores the full list (JS); results = main links (review r3, F6) | automatisé (négatif : `96-contract-broken-search`) |
| R7 sort | list | combobox "Sort": relevance, name both ways, newest; review r2: each option is applied and the first eight crates compared with the orders computed from `src/generated` (A–Z, Z–A, newest `added_on` first); on the query "hal", A–Z order, then relevance puts `hal` first, same set (JS); order = order of the main links (review r3, F6) | automatisé (négatif : `96-contract-broken-search`) |
| R8 full list server-rendered | list (no JS) | one result (main link to `crates/<name>.html`) per crate of the data, the full set (review r3, F6) | automatisé |
| R9 cards/table switch | list | radios "Cards" and "Table" in group "View"; a table with column headers; review r2: with a query and a pressed facet, each switch keeps the URL, the box (lot F1: compared without their `view:` term, the view being a term of the query), the pressed facet and the shown crates; the table view draws its column headers, the cards view does not, and the cells of a row are laid out differently (JS); headers, row and cells by accessible role, explicit or implicit (review r3, F5) | automatisé (r1 F1: the negative fixture `97-contract-broken-list` has no switch and must fail here) |
| R10 row content | list | name link, version link to its release, tag links, maintainer links (version link added in lot B5, review r2) | automatisé |
| R12 many tags | list | five tags and five maintainers, then a native disclosure "Show N more tags and maintainers" (lot B5, review r2) | automatisé |
| R13 long names | list | the full name in the link (the cut after `_` is visual) | partiel: la coupure visuelle après `_` est manuelle (capture) |
| R14 empty search | list | "no crates match", "Clear search", a link to the tags | automatisé |
| C32 query = filters (lot F1) | list | "F1 a": a click on the most frequent tag's facet writes `#tag` into the box, a second click takes it out; typing `#tag` presses the facet, erasing it releases it (JS) | automatisé (négatif : `96-contract-broken-search`) |
| C33 sort by dependents (lot F1) | list | "F1 b": an option "dependents" / "most used" in the combobox "Sort"; it, and `?q=sort:dependents`, show first the three crates with the most direct dependents computed from `src/generated` (JS) | automatisé (négatif : `96-contract-broken-search`) |
| C34 coloured terms and term suggestions (lot F1) | header (reading pages) | "F1 c": "#sp" in the header search opens a listbox, the combobox is expanded and controls it, the first option is the most used "sp…" tag with its count, ArrowDown sets `aria-activedescendant`, Enter completes the term (JS); "C34 (G1)": in every live search box (home, list, header of tzif), 1440 and 390 px, light and dark, the end of the mirror's coloured text is ≤ 1 px from the caret computed from the input alone (DOM measure: the input's box plus the width of its text in a hidden span that takes the input's computed text properties) for the query `#spark @fabien-chouteau sort:dependents -#embedded view:table` + 20 characters, then for a text longer than the box (scrolled), and its start ≤ 1 px from the input's text start after Home (JS) | automatisé pour G1 (fixture négative `71-contract-broken-caret` : miroir à `letter-spacing` forcé, seul ce test échoue) ; partiel: les couleurs, le message d'un jeton invalide et les suggestions de la page liste sont vérifiés par `f1-search.spec.ts` (socle) (négatif de l'en-tête : `92-contract-broken-header`) |
| C35 no layout shift of the list, every theme (lot F1) | list | "F1 d": the first result has the same place and width in the server HTML (scripts blocked) and once hydrated; CLS < 0.01 at 1440 px | automatisé (négatifs : `87-contract-broken-shift` pour la place, `86-contract-broken-cls` pour le CLS) |
| C2 h1 = name | crate | h1 is the name, no link | automatisé |
| C3 install block | crate | `alr with`/`alr get` (library), `alr install` (executable), `alr toolchain --select` (toolchain), none (system) | automatisé |
| C4 Copy + "Copied" | crate | a Copy button shows "Copied" (JS) | automatisé |
| C39 Copy over http (lot SB) | crate tzif | without `navigator.clipboard` the Copy button of "alr with tzif" is shown (still 300 ms after `load`) and shows "Copied"; negative fixture `82-contract-broken-copy` (only this test fails) | automatisé |
| C38 hover / focus states (lot SB) | home, crate tzif, its versions page, list | check (h) of `theme-visual.spec.ts` (table "Visual checks" above); negative fixture `83-visual-broken-states` | automatisé |
| C5 executables, toolchain note | crate septum, toolchain | executable names listed; toolchain note | automatisé |
| C6 key facts (amended 2026-12-17: each fact once, placement free) | crate | a facts element (`data-req="C6"`); where the version, date, licence and counts are: test T2 below | partiel: l'ordre (facts avant README) est un rendu de mise en page, manuel |
| H-B facts and People (2026-12-18) | crate tzif | no "Project files" fact; "API documentation" names the documentation fact; the People count (the text of `[data-people-count]`, or the value of that attribute on the People block, which may show no count) = the number of `peopleOf` entries, one `[data-person]` per entry, its roles printed as `[data-role]` words (`theme-contract.spec.ts`, test "H-B the facts"); unit tests `tests/unit/people.test.mts` | automatisé ; négative fixture `67-contract-broken-hb-facts` (fails on "H-B: no \"Project files\" fact") |
| H-B builds links (2026-12-18) | crate with results (chosen from `ci.json`) | each `[data-build-log]` link goes to a results-branch `.yaml.log` or a run page, each has a `[data-result-file]` twin; name "View build log on GitHub" | automatisé (`theme-contract.spec.ts`, test "H-B builds") |
| C7 SPDX links | crate | each identifier links to choosealicense.com or spdx.org | automatisé |
| C8 version links | crate | the version links to its release page | automatisé |
| C9 pinned source | release | "Source (pinned)" with a commit, an archive or an origin | automatisé |
| C10 maintainers | release | `@login` links to the search | automatisé |
| C11 contact | release | one "Show email" button per maintainer with an address; review r2: without JS, no maintainer address (decoded from the data) and no address pattern in the HTML, no mailto, no button; with JS, each button named "of <name>" reveals THAT maintainer's address (decoded independently of `site.js`) as a link `mailto:<address>` | automatisé |
| C12 all tags | crate | every tag of the crate is a link; review r2: each link goes to `tags/<tag>.html` or to `crates.html?q=#<tag>` for that very tag, and the destination answers 200 | automatisé |
| C16 sub-page nav | crate | navigation "Crate pages": README, Versions (N), Dependencies (N), Dependents, Builds | automatisé |
| C17 README source | crate aflex, hal | the long description when the manifest has one | automatisé |
| C18 provenance | crate | "long-description" or "README" names the source | automatisé |
| C21 badges as images | crate | each README image has an alternative text | partiel: le rendu des badges (images externes) n'est pas vérifié |
| C22 variants | toolchain, system | labelled "toolchain", "system package"; removed crate: `noindex` | partiel: la crate retirée est vérifiée par `tombstone.spec.ts` (site fixture ; la démo n'en a pas) |
| C23 Versions sub-page | crate | each version is a link | partiel: marqueurs pre-release et withdrawn non vérifiés |
| C24 Dependencies sub-page | crate septum | each dependency is named | automatisé |
| C25 Dependents sub-page | crate hal | heading, direct and indirect | partiel: le `<details>` au-delà de 40 n'est pas exercé (aucune crate de référence) |
| C42 Dependents via provides (F6) | crate gnat_native, tzif | gnat_native's Dependents page: a region named "Via provides…"; in it a heading "Via provides: gnat" with the count of `dependents.json` `via_provides.gnat_native`; its crate links (compared by URL `crates/<name>.html`) are exactly that list in name order, apart from the unmet ones; no direct dependent (coap_spark) among them; each unmet crate is a link to its page in the list item that shows its constraint (`gnat =2019`), under "Constraint not met by provided versions", and the region's links are the via list then the unmet ones, each in name order (review r1 F1). tzif: no such region | automatisé (négatifs : `77-contract-broken-provides`, its via list also holds the direct dependents: fails on "C42: the direct dependent coap_spark is not listed under Via provides"; `75-contract-broken-provides-unmet`, the unmet crate without its link: fails on "C42: the unmet crate asis is a link next to its constraint gnat =2019") ; partiel : the "+ N via provides" fact of the README page and the folded list are checked for the socle only (`via-provides.spec.ts`) |
| C26 Builds sub-page | crate | the CI heading | automatisé |
| C29 mixed summary | crate septum | "Depends on" and at most five dependencies | partiel: les cinq dépendants ne sont pas vérifiés (socle : `crate-b1a.spec.ts`, hal et septum, listes et liens « All dependencies → » / « All dependents → », sans nombre) |
| T2 each fact once (C6 amended; owner principle 2026-12-16) | crate tzif, hal, gnat_native (README page) | expected values from the data; places found by `tests/e2e/fact-places.ts`, author text (`[data-user-content]`, `[data-author-content]`) left out, sr-only text counted: the latest version (a whole token in a text node) once; the day `YYYY-MM-DD` of the latest release once; each SPDX identifier linked (choosealicense.com / spdx.org) as many times as the expression holds it, and the whole expression never as plain text outside those links and `nav` (review r1 F1; pattern `licensePattern`, unit-tested in `tests/unit/fact-places.test.mts`: whole tokens only, "MIT" is not found in "MIT-0"); the number of dependencies once and the number of direct dependents once (smallest visible element holding the number that is a link to the crate's `dependencies.html` / `dependents.html`, or has it within 24 non-digit characters of "dependencies"/"depends on", "used by"/"dependent(s)"; a direct place never says "via provides"); "+ N via provides" at most once | automatisé (négatifs : `74-contract-broken-dup-count`, fails on "T2: tzif direct dependents count 1 printed once"; `73-contract-broken-dup-version`, fails on "T2: tzif version 3.0.3 printed once"; `72-contract-broken-dup-license`, fails on "T2: tzif licence BSD-3-Clause also printed as plain text") ; partiel : an expression split over several elements as plain text is not seen; the other pages (sub-tabs, release) are not checked |
| C31 declared licenses (F3) | crate tzif, termicap (Licenses tab and release page) | a "Licenses" link in "Crate pages" to `crates/<name>/licenses.html`; on the tabs of termicap and tzif, the notice's four statements (declared in the manifests, not verified, not legal advice, indicative resolution) each BEFORE the list named "License tree of <crate> <v>"; every node of the whole tree walked from the data (descendants included, a repeated release once) in it; the case() condition ("os = windows") on its own item; "to verify" on a release declaring no license, "external" / "unresolved" on those nodes; no "compatible"/"incompatible" word; the release pages of termicap and tzif get the same assertions (the list may be folded in a `<details>`: it is opened first; review r2 F4); the README page has no tree; the tab is in the weight/axe/overflow/links checks | automatisé (négatifs : `90-contract-broken-licenses`, `81-contract-broken-license-depth`) |
| C36 Code tab (F2) | crate hal, gnat_native, aws | hal: link "Code" in "Crate pages" to `crates/hal/code.html`; that page has `[data-req="code-browser"]`; with JS and GitHub simulated (`stubForges`, no network), a file of the tree is listed and its text shown. gnat_native (platform-specific) and aws (release asset): no link "Code", `code.html` answers 404 | automatisé (négatif : `89-contract-broken-code`) |
| C43 alerts and OSADL verdicts (L) | ashell (full build; latest release, ISC, florist_blady GPL-3.0-only): the Licenses tab has `[data-osadl-section]` above the tree: the level 1 alert naming florist_blady with its path "ashell …"; the level 2 synthesis "Incompatible per OSADL for at least one component" with the export date; links to the OSADL page and to CC-BY-4.0; "work in progress", "not legal advice"; the tree node of florist_blady has `data-node-verdict="no"` and the alert; the release page of ashell has the same section; the README page has none | automatisé (négatifs : `64-contract-broken-osadl` sans synthèse ; `63-contract-broken-osadl-credit` sans crédit) |
| C30 release changes (F5) | release tzif (latest) | a region named "Changes since <previous>" with a link "tzif <previous>" to its page, and a list item naming the changed dependency, its constraint before and after, and the word "Changed", the old constraint read before the new one after the name (review r1 F3) (data: `releases.json` `diff`) | automatisé (fixtures négatives `91-contract-broken-release` : sa page release montre chaque release comme une première ; `88-contract-broken-release-order` : contraintes inversées ; chacune doit échouer ici) ; partiel : licence, source et autres catégories vérifiées pour le socle seulement (`release.spec.ts`, `tests/unit/release-diff.test.mts`) |

**Décision du propriétaire, 2026-12-16 (poids de la liste).** La page `/crates.html` (liste et recherche) n'est plus plafonnée par le
contrat : `tests/e2e/theme-contract.spec.ts` la mesure et écrit son poids (`[weight] … (measured only)`) pour tous les thèmes, 00-base
compris. Le plafond de 160 KiB reste assert sur le README de `tzif` et `hal`. Le garde-fou brut de 00-base (`crates-list.spec.ts`)
n'a pas changé à cette décision (500 000 octets le 2026-12-16) ; il est de 550 000 octets depuis le 2026-12-17 (lot F4, décision de
l'orchestrateur, garde-fou interne).

Summary: 60 OBLIGATOIRE rows; 50 automated, 10 partial or manual (lot F1 added C32–C35, lot F2 C36, lot F3 C31, lot F4 C40–C41, lot F6 C42, automated for the page and partial for the README mention) (listed with the reason above). The socle defects found by this contract
(G6 without JS, R3 `os:`, R10 version link, R12 tag disclosure, and the focusable code block and table of the README, axe
`scrollable-region-focusable`) are fixed in lot B5 (review r2), and the differences they cause on 00-base are listed in "Expected
differences of 00-base after lot B5".

**Decision 23 (G6).** The Light / Dark / System switch stays hidden without JavaScript (it cannot work without it;
`ux-analysis/DECISIONS-CONSOLIDEES-2026-12-12.md:206`). The CAHIER line 74 is superseded on that point: without JS the switch is hidden and
compliant; with JS it is visible, named, and announces its state.

**Theme switch (lot HC).** The control is ONE icon button (`ThemeToggle`, `data-slot="theme-menu-trigger"`, named "Theme: System (dark in use)",
`aria-haspopup="menu"`, `aria-expanded`). It opens a `role="menu"` of three `menuitemradio` items (Light, Dark, System; `aria-checked` on the
current one), following the WAI-ARIA APG menu-button pattern: Enter / Space / ArrowDown / ArrowUp open it, arrows move (wrapping), Home and End
jump, Escape closes and returns the focus to the button, Tab and a click outside close it. The items are not in the Tab order. The button was
chosen over a cycling button because each option is named and the current one is visible in the menu. A Light / Dark change runs inside a View
Transition (`document.startViewTransition`, a cross-fade whose duration and easing are `--theme-transition-duration` and
`--theme-transition-easing` in `tokens.css`); it is skipped when the API is missing or `prefers-reduced-motion: reduce` is requested. The icon
follows `<html data-theme-pref>` in CSS, so no script sets it.

**Transversal coverage of the page-specific specs (review r1, F3).** About thirty page specs also check, with `watch()`, that no request
escapes the subpath and that the console is clean. That property is now checked by `tests/e2e/theme-transversal.spec.ts` for EVERY page type
a theme may replace, under the subpath: home, crates list, a crate README, the crate sub-pages (versions, dependencies, dependents,
builds), a release, the tags index and a tag page. Each one answers 200, has no escape and no console error. The page specs keep their own
`watch()` calls; they are bound to their pages in the scope table, and the transversal spec runs whatever the theme.

## Système de design (lot B6)

Owner decision of 2026-12-16: one set of semantic tokens and a kit of shadcn-svelte components driven by those tokens, applied to the whole
site. The LAYOUT stays free per theme (decision B5): the kit fixes no composition. A theme changes its look in this order:

1. **Tokens first** (`src/themes/<id>/tokens.css`): colours, corners, borders, focus ring, shadows, spacing, type scale. The socle, the kit
   and the theme's own templates all read them; a theme that only changes tokens already gets its base look everywhere.
2. **Composition next** (`pages/*.astro`): place the kit's primitives and the socle's components where the theme wants them.
3. **Free CSS last**, without hard-coded values: a theme's files other than `tokens.css` hold no literal colour and no px length but
   0/1px/2px (check g below). An exception is written `/* token-exempt: <reason> */` on the line or the line above, and is counted.

### Declared token sources (lot R8b)

A theme whose tokens are not one file (a daisyUI theme: the definitions of each family, the shared code tokens, the generated `baked.css`)
declares them in its manifest, `src/themes/<id>/theme.ts`, key `lint` (validated by `src/lib/theme-schema.ts`, read by
`tools/lint-theme-values.mjs`):

```ts
lint: {
  tokenSources: ['themes.ts', 'baked.css', 'alire/02-catalogue.ts', /* … the eight family definitions, named one by one … */],
  devOnly: ['lab'],
},
```

- `tokenSources`: EXACTLY the files that define tokens, named one by one: a file of the theme, at most two folders deep, `.ts` or `.css`.
  No glob (`*`, `**`, `alire/*.ts`), no folder, no `..`, no absolute path, no `theme.ts` or `tokens.css`, no duplicate. A source that does not
  exist, or is not a file, fails the lint (review R8b P1: a glob exempted every helper of a folder).
- A literal in a token source is allowed ONLY inside the VALUE of a custom-property declaration (review R8b r2 P1: the boundary is the
  declaration, not the line). The lint parses the declarations, it does not match lines:
  - CSS (a `.css` source, and the CSS held by a string or template literal of a `.ts` source): the value of `--name: <value>` up to the
    `;` or `}` that ends it, brackets, strings, escapes, `url()` and comments taken into account, multi-line values included. A selector, an
    at-rule prelude (`@media (min-width: 600px)`), or a second declaration on the same line (`--a: 0; color: #fff;`) is not a value.
  - TS: the string literal that is the whole value of an object entry `{ …, "--name": "<value>", … }`: a quoted `--name` key after `{` or
    `,`, a single string (or template without `${…}`) followed by `,` or `}`, and a value that, written out as `--name: <value>;`, does
    not end its declaration (`"0; } .x { color: #fff"` is not a value). A ternary, a computed key, a concatenation, an interpolation, any
    other key (`"--a": "0", helper: "#fff"`) is linted.
  Any other literal of a token source is a violation, so code added to a declared file is still linted. The report counts the literals
  allowed as custom-property values.
- Comments are found by a lexer of the file's language (CSS: `/* */`, string- and `url()`-aware, `//` and `<!--` are not comments; JS/TS:
  strings, templates and regex literals; markup: `<!-- -->`, the frontmatter and `<script>` as JS, `{…}` expressions, `<style>` and
  `style=""` as CSS). `token-exempt:` counts only in a comment.
- A `url()` argument is a resource: no px length is read in it, and a colour only in an inline `data:` image. A CSS named colour (`red`,
  `white`…) in a declaration value is a literal colour; `transparent` and `currentColor` are not (they carry no colour of their own).
- `devOnly`: the folders that are not part of the look, named as folders (never `.`, `..`, a glob or a file, and not holding a token source).
  The lab of theme 20 is kept because production imports it only behind the opt-in flag: the lint requires every file that imports a
  dev-only folder (a token source included) to import `LAB` from `lab-env`, to bind the import (no side-effect or dynamic import), to use
  it, and to use every binding inside a `{LAB && …}` expression (`pages/Shell.astro`); the production HTML carries no lab markup.
- Everything else in the theme (CSS, `.astro`, other `.ts`) keeps the strict rule: a literal there is a violation, and the value must come
  from a token (`var(--…)`) that a token source defines.
- Negative lengths count with their magnitude: `-1px` and `-2px` are the 1px and 2px of the rule; `-3px`, `-6px` are violations and become
  `calc()` of a token (`calc(-1 * var(--focus-ring-width))`).
- No declaration (every theme but 20): only `tokens.css` is exempt, as before. The report line of `npm run lint:theme` names the declared
  sources and dev-only folders. The declaration is validated by `lintDeclarationErrors` (`src/lib/theme-schema.ts`), by the astro build and
  by the lint itself.

### Tokens

Reference file: `src/styles/tokens.css` (the names, their role and the derived defaults), imported by `src/styles/global.css` BEFORE the
theme's `tokens.css`. The chain is role (CSS custom property) → Tailwind alias (`@theme inline` in `src/styles/global.css:19–74`) → utility
or variant (`bg-card`, `rounded-md`, `shadow-xs`, `text-sm`, `p-4`, `focus-ring`...). A token without a 00-base value in the table is derived
from another one: a theme that declares only the palette of lot B1 gets every other role from it.

| Token | Role | Tailwind | 00-base |
| --- | --- | --- | --- |
| `--background` | surface of the page | `bg-background` | `#FBFAF7` / dark `#0D0F0E` |
| `--card` | surface of a panel or a card | `bg-card` | `#FFFFFF` / dark `#161A18` |
| `--panel-head-bg` | band at the top of a panel | `bg-panel-head` | = `--code-bg` |
| `--popover` | elevated surface (suggestion list) | `bg-popover` | = `--card` |
| `--code-bg` | code, chips | `bg-code` | `#F3F1EA` / dark `#161A18` |
| `--hover-bg` | hover fill of a control or an item | `bg-hover` | = `--code-bg` |
| `--active-bg` | pressed / selected fill | `bg-active` | = `--code-bg` |
| `--active-indicator` | bar of the pressed / selected item | `indicator-b`, `indicator-l` | = `--primary` |
| `--nav-hover-bg` | hover fill of a header nav item (NavItem) | (kit rule) | `transparent` |
| `--foreground` | main text | `text-foreground` | `#1A1C1B` / dark `#E6E3D8` |
| `--muted-foreground` | secondary text | `text-muted-foreground` | `#6E7370` / dark `#9A9C94` |
| `--primary-foreground` | text on the accent | `text-primary-foreground` | `#FFFFFF` / dark `#0D0F0E` |
| `--primary` | accent | `bg-primary`, `text-primary` | `#9A5E00` / dark `#FFB224` |
| `--link` / `--link-hover` | link colour / underline of a hovered link | `text-link`, `link` utility | `currentColor` / = `--primary` |
| `--danger` | state colour (freshness banner "red") | | `#B42318` / dark `#FF8A80` |
| `--status-ok`, `--status-fail`, `--status-warn`, `--status-untested`, `--status-unknown` | colour of a result (B7-5: kit `Status`, the Builds page, the CI cells of the release pages): pass; fail; missing dependencies, unavailable, alr or CI error; never tested; no recent data. Always with an icon and a word | `[data-tone]` (kit rule) | `#1A7531` `#B42318` `#8A4B00` `#5F6461` `#4E5480` / dark `#6FD58D` `#FF8A80` `#F2B45A` `#A3A59D` `#A9B0E8`. Contrast as text, light on `--background` / `--card` / `--code-bg`: 5.54 5.78 5.11 · 6.30 6.57 5.82 · 6.52 6.80 6.02 · 5.78 6.03 5.34 · 6.93 7.23 6.40; dark on `--background` / `--card`: 10.60 9.69 · 8.43 7.70 · 10.49 9.58 · 7.72 7.05 · 9.22 8.42 (AA everywhere). A theme that changes its surfaces measures them again |
| `--diff-added`, `--diff-removed`, `--diff-changed` | colour of a change of a release (F5, kit `ReleaseDiff`): the mark "Added", "Removed", "Changed" (always an icon and the word) and the border of the licence box | `[data-change]` (kit rule) | `var(--status-ok)`, `var(--status-fail)`, `var(--status-warn)` (their contrasts, light and dark) |
| `--diff-mark-width`, `--diff-label-weight`, `--diff-icon-size` | layout of `ReleaseDiff` (review r1): width of the mark column of a change row, weight of the marks and of the group headings, size of the mark icons. Every other spacing of the kit rule is a multiple of `--space-unit` | (kit rule) | `5.5rem`, `600`, `1em` |
| `--border` / `--border-w` | colour / width of every border and rule | `border-border`, `border` | `#E2E1DB` / `1px` |
| `--radius` | corner of the controls; every `rounded-*` step is a multiple of it | `rounded-md` (= it), `rounded-sm` (×2/3), `rounded-lg` (×4/3), `rounded-xl` (×2) ... | `0.375rem` |
| `--radius-pill` | corner of a tag: derived from `--radius`, a pill when it is > 0, square when it is 0 (review r1) | `rounded-tag`, `pill` | `min(9999px, calc(var(--radius) * 99999))` = `9999px` |
| `--primary-hover`, `--solid`, `--solid-foreground`, `--solid-hover`, `--control-bg`, `--control-hover-bg`, `--row-hover-bg`, `--active-count-bg`, `--disabled-opacity` | state fills (review r1: no fixed opacity in a state of the socle): accent hover (Button, Badge), the solid button (home search) and its hover, an outline control at rest / hovered (lot SB: the kit's hover is now `--state-hover-wash`), a hovered table row, the count of the current tab, a disabled control | `bg-primary-hover`, `bg-solid`, `[--state-fill:var(--solid-hover)]`, `bg-control`, `hover:bg-control-hover`, `hover:bg-row-hover`, `bg-active-count`, `disabled:opacity-(--disabled-opacity)` | the values of before as mixes: `--primary` 80 %, `--foreground` (dark `--primary`) 90 % over `--background`, `--background` (dark `--border` 30 %, hover 50 %), lot SB: = `--state-hover-wash` (was `--code-bg` 50 %), `--primary` 15 %, `0.5` |
| `--space-unit` | spacing unit (every `p-*`, `m-*`, `gap-*`) | `--spacing` | `0.25rem` |
| `--space-panel`, `--space-panel-head-y/-x` | padding of a panel body / of its head | (kit rules) | `1rem`, `0.6rem` / `0.9rem` |
| `--code-tree-width`, `--code-tree-max-height`, `--code-tree-max-height-wide`, `--code-indent`, `--code-body-min-height`, `--code-panel-min-height` | CodeBrowser (F2): the tree's width beside the file, its height stacked / beside, one folder level, the minimum heights kept while loading | (kit rules) | `--space-unit` × 64, × 80, `80vh`, × 3.5, × 96, × 48 |
| `--font-size-meta`, `-small`, `-body`, `-lead`, `-h3`, `-h2`, `-h1`, `-display` | type scale | `text-xs` ... `text-4xl` (`text-5xl`, `text-7xl` derived) | `.75`, `.875`, `1`, `1.125`, `1.25`, `1.5`, `1.875`, `2.25rem` |
| `--font-sans`, `--font-mono`, `--font-heading`, `--heading-weight`, `--heading-tracking`, `--subheading-weight`, `--measure` | fonts and headings (lot B2) | `font-mono`, `heading-weight`... | see `00-base/tokens.css` |
| `--ring`, `--focus-ring-color`, `--focus-ring-width`, `--focus-ring-offset`, `--focus-ring-radius` | focus ring (lot SB: ONE ring, an outline): colour (`--focus-ring-color` = `--ring`), width, offset around a free element, its corner | `focus-ring`, `focus-within-ring`, `focus-ring-inset`, base `:focus-visible` | `#9A5E00`, = `--ring`, `3px` (was 2px), `2px`, `min(--radius, 2px)` |
| `--state-hover-wash`, `--state-hover-wash-strong`, `--state-hover-shadow`, `--state-link-underline-hover`, `--active-indicator-width` | states (lot SB, "États survol / focus" below): hover fill of a control / segment / cell; of a tag (tags rest on `--code-bg`); hover shadow of a button or a tag; underline of a hovered link; the bar of the current tab / pressed segment | `state-control`, `state-tag`, `state-cell`, `link`, `indicator-b` | = `--hover-bg` (00-base dark: `--foreground` 10 % over transparent), `--foreground` 10 % over `--code-bg`, none, `2px`, `2px` |
| `--shadow-control`, `--shadow-overlay` | shadow of a control / of an overlay | `shadow-xs` / `shadow-md` | Tailwind's values |
| `--shadow-card`, `--shadow-card-interactive` | shadow of a card / of a card that is a link (lot B3) | `card-frame`, `card-link` | none |
| `--shadow-pressable`, `--hover-lift` | shadow of a pressable control; its move up-left on hover (it comes back flat on press) | `pressable` | none, `0px` |
| `--card-hover-lift`, `--card-hover-shadow`, `--card-hover-duration`, `--card-hover-easing` | (lot H-A) a row of a crate list (`.crate-rows`, `CrateCard`) moves up-left by the lift on hover, with its shadow, in the duration and easing; no transition with `prefers-reduced-motion` | `.crate-rows > li` (`global.css`) | `2px`, none, `90ms`, `ease-out` (the shadow is the theme's: a hard one in 05) |
| `--rule-header`, `--rule-footer`, `--nav-item-border`, `--nav-item-pad-x` | rules and nav frame (lot B3) | | see "Lot B3 options" |
| `--font-size-figure`, `--figure-weight` | the figure of a `StatTile` (lot F4) | (kit rule) | = `--font-size-h2`, = `--heading-weight` |
| `--distribution-length`, `--distribution-thickness` | the bar of a `DistributionBar` (lot F4) | (kit rule) | `--space-unit` × 24, × 2 |
| `--crate-list-desc-min` | narrowest description of a `CrateList` row before it goes under the name (lot F4) | (kit rule) | `--space-unit` × 48 |

Corners, border width, focus ring, shadows and the hover move are independent roles: a theme may square its corners and keep thin borders,
or give a shadow to its buttons without moving them. With `--radius: 0` no element of the socle is rounded, tags included (`--radius-pill`
derives from `--radius`; checked by d, which also fails a theme that keeps pill tags with `--radius: 0`). `rounded-full` is not used: it
would ignore the tokens. A state (hover, active, disabled, aria-*) of a socle component never fixes an opacity: it reads a state token
(`npm run lint:theme` and `tests/unit/lint-theme-values.test.mts` check `src/components`, `src/lib/components/ui`, `src/layouts`).

### Kit of primitives (`src/lib/components/ui`)

Svelte components on the shadcn-svelte base (nova style, `tailwind-variants` + `cn`), usable from an Astro template (rendered statically,
no `client:*`) and from the islands. Each reads tokens only; the rules of the kit are in `src/styles/global.css`, layer `components`,
keyed on `data-slot` (a utility class of a theme template wins over them). No new npm dependency: Tabs and Disclosure are links and a
native `<details>`, not Bits UI.

| Primitive | Import (`$lib/components/ui/…`) | API | Example |
| --- | --- | --- | --- |
| `Button` | `button` | `variant` default · outline · secondary · ghost · link; `size`; `href` makes a link | `<Button variant="outline" size="sm">Copy</Button>` |
| `SearchField` | `search-field` | children (an `<Input grouped>`), `button` (label, `''` = none), `hideButton` (live filtering), `buttonClass` | `<SearchField button="Search"><Input grouped name="q" aria-label="Search crates" /></SearchField>` |
| `Input` | `input` | the shadcn input; `grouped` inside a SearchField (no frame, no ring of its own) | `<Input aria-label="Filter" />` |
| `Tag` | `tag` | children, `href` (a link: bordered, hover border) | `<Tag href={`${base}tags.html`}>All tags</Tag>` |
| `Panel` | `panel` | `title`, `level` (2), `ruled` (ruled rows, last cell on the right), `id`, `bodyClass` | `<Panel title="Recent releases" ruled><ul><li><a href="…">hal</a><span>1.2</span></li></ul></Panel>` |
| `Tabs` | `tabs` | `label`, `items` [{ label, href, current, count, id }], children = the panel joined to the tabs | `<Tabs label="Crate pages" items={tabs}>…README…</Tabs>` |
| `Disclosure` | `disclosure` | `summary`, `open`, children ("+"/"−" box, text in the link colour) | `<Disclosure summary="Show 3 more tags">…</Disclosure>` |
| `DataTable` | `data-table` | `columns` [{ key, label, align, mono }], `rows` (text or { text, href }), `caption` | `<DataTable columns={cols} rows={rows} caption="Releases" />` |
| `FactsGrid`, `Fact` | `facts-grid` | `<Fact term wide>`; the last fact fills its row, a `wide` fact is the last full row (the tags) | `<FactsGrid><Fact term="License">MIT</Fact><Fact term="Tags" wide>…</Fact></FactsGrid>` |
| `ThemeToggle` | `theme-toggle` | none (static markup driven by `public/assets/site.js`): one icon button opening a Light / Dark / System menu (lot HC) | `<ThemeToggle />` |
| `NavItem` | `nav-item` | `href`, `current`; the link fills the `<li>`, so the hover fill covers the item | `<ul><NavItem href="…" current>Crates</NavItem></ul>` |
| `Card`, `Badge`, `Table` | `card`, `badge`, `table` | the vendored shadcn components, tokenised (lot B6-2) | |
| `HeaderSearch` (B7-1) | `header-search` | `base` (root prefix), `class`; from `sm` it fills the free width of the header row up to the token `--header-search-max` (lot HC, F2; full width on a phone); server-rendered only (reads the demo set): never in an island | `<HeaderSearch base={r} />` in a Shell's header |
| `CopyButton` (B7-3) | `copy-button` | `text`, `label` ("Copy"), `name` (end of the accessible name; default `text`), `target` (id selected when the clipboard refuses), `status` (own live region, default true), `variant`, `size` | `<code id="c1" class="select-all">alr with hal</code><CopyButton text="alr with hal" target="c1" />` |
| `ViewSwitch` (B7-2 d) | `view-switch` | `name`, `legend` ("View"), `options` [{ value, label }], `value`; radios without a drawn dot, a joined group | `<ViewSwitch name="crates-view" value="cards" options={[{ value: 'cards', label: 'Cards' }, { value: 'table', label: 'Table' }]} />` |
| `Status`, `StatusSprite` (B7-5) | `status` | `tone` ok · fail · warn · untested · unknown, `label`, children; the sprite once per page | `<StatusSprite /> … <Status tone="fail" label="Fail" />` |
| `LicenseTree` (F3) | `license-tree` | `root` (a `LicensesPart.tree.root`), `label` (accessible name of the list: keep "License tree of <crate> <version>", the contract finds it so), `class`; needs the `StatusSprite` once on the page | `<StatusSprite /> <LicenseTree root={part.tree.root} label={`License tree of ${part.crate} ${part.version}`} />` |
| `StatTile` (F4) | `stat-tile` | `value`, `label`, `sub`, `href` (the whole tile a link: a cell of lot SB, `state-cell`, the wash over the whole tile; an arrow after the label) | `<StatTile value="58" label="crates" href="../crates.html?q=%23spark" />` |
| `CrateList` (F4) | `crate-list` | `items` [{ `name`, `href`, `description`, `value` or `date` {`iso`, `text`}, `offDemo` }], `ordered`, `valueSuffix` (read after a value: "direct dependents"); inside a ruled `Panel`; the name breaks only after `_`, the description on one line (author content: `data-user-content`) | `<Panel title="Most used" ruled><CrateList ordered valueSuffix="direct dependents" items={…} /></Panel>` |
| `CrateCard` (H-A) | `crate-card` | one row of a crate list, the same card on `/crates.html` (rows the island adopts: `row`, the default) and in the Explore lists (`row={false}`): `name`, `href`, `rel` (root prefix of the page: the chips link to `<rel>crates.html?q=`), `version` + `releaseHref`, `published` {`iso`, `text`}, `description`, `tags`, `logins` (maintainers: an outlined chip with a person icon), `dependents` (no cell when undefined), `dependentsLabel`, `offDemo` | `<ul class="crate-rows"><CrateCard rel="./" name="hal" href="crate/hal.html" tags={["spark"]} logins={["ada-user"]} row={false} /></ul>` |
| `DistributionBar` (F4) | `distribution-bar` | `value`, `max`, `text`: an SVG bar (aria-hidden, no style attribute) AND the value as text, never the bar alone | `<DistributionBar value={26} max={26} text="26 crates" />` |
| `CodeBrowser` (F2) | `code-browser` | `crate`, `version` (latest), `code` (`CrateData.code`), `base`, `level` (2); static markup, the Code route's script fills it (section "Onglet Code (lot F2)") | `<CodeBrowser crate={c.name} version={c.version} code={data.code} base={data.base} />` |
| `ReleaseDiff` (F5) | `release-diff` | `changes` (`ReleaseData.changes`), `id` ("changes", the heading id), `level` (2; group headings one below). A region "Changes since <previous>": the comparison note (previous release linked, "a pre-release", "withdrawn"), then the licence change in one box, the pinned source (with "Compare the two commits on <forge>" when the data has the link), Dependencies, Changed values, Manifest keys, as ruled rows; each change = icon + word (Added, Removed, Changed) in `--diff-*`; long values fold in a native `<details>`; no JS. States: "Nothing to compare with: there is no earlier release of <crate> in the index.", "No manifest changes besides the version.", "No other manifest changes besides the version and the pinned source." | `<ReleaseDiff changes={data.changes} />` |

The socle uses them: `layouts/Base.astro` (NavItem, ThemeToggle), `components/search/CrateSearch.svelte` (SearchField, Input),
`components/crate/FactsCard.astro` (the FactsGrid markup in `layout="top"`); `99-smoke` uses Panel, Tag, Tabs and FactsGrid.

**Shell (B6-4).** A theme's `pages/Shell.astro` wraps EVERY page of its build: the routes with a theme template (`shellComponent()`) and
the socle pages without one (docs, install, status, pending submissions) through `src/layouts/Envelope.astro`. Check f compares the header
of the page types.

### Visual checks (`tests/e2e/theme-visual.spec.ts`, part of the contract)

They run on every build (scope row `[]`), light and dark, at 1440 and 390 px, on the home page, `crates/tzif.html`,
`crates/tzif/versions.html`, `crates.html`, the release page of tzif's latest version and (lot SB r2) the Code page `crates/hal/code.html#path=src/hal.ads`, its forge simulated as in `code-browser.spec.ts`, and (lot F3) the Licenses tab
`crates/tzif/licenses.html` (the kit LicenseTree's links take the `link` utility; the tab bar is `state-cell`); each failure names the page, the element and the measure. Since lot F4 also `explore/spark.html`.

| Check | What fails |
| --- | --- |
| (a) empty cell | a row of a `dl[data-facts-grid]` / FactsGrid / `[data-grid-check]` grid that stops before the right edge (or starts after the left one) by more than 1 px; a visible empty cell |
| (b) flush panel head | the head of a Panel / `.home-panel` / `[data-panel-check]` more than 1 px away from the top, left or right inner edge of the frame |
| (c) focus ring | a control (input, select, button) whose focus indicator (an outline or a box-shadow that appears on it or an ancestor) does not cover the control, or its whole group: the SearchField, or the form / `role=search` holding the field and its submit button; or no indicator at all |
| (d) corners | a corner of a painted control that is not `--radius`; 0 is allowed only inside a joined group of the kit, declared `data-joined` (SearchField): the kit makes its frame take `--radius` and CLIP its children (global.css, "Joined group"; a child draws its focus ring inside, `focus-ring-inset`); when a theme removes the clip, the OUTER corners of the first and last child (visual order, painted or not) must be `--radius` when that child is a painted control (review r2, fixture 94; review r3, positive fixture 93: a transparent field then a painted button passes); a tag (`.pill`, `[data-slot=tag]`, `[data-slot=badge]`) whose corner is not `--radius-pill`, or not 0 when `--radius` is 0; with `--radius: 0`, any painted element with a rounded corner |
| (e) hover fill | hovering the main (first) link or button of its own (not one of an item nested in it: a folder of a tree holds its files, lot SB r2) of a list item, a table row, a row with several links (the crate rows) or a tile (`[data-tile]`, `.card-link`): a fill that does not cover the whole item, row or tile (40 nav items, 40 multi-link rows, 40 others per page); lot SB (review r1 F1): an item whose only link or button is a boxed control or a tag (a chip, a "Show email" button) is measured against the box of that control, which its fill must cover whole |
| (f) one header | the header (links and their URLs, navigations, the theme group, outside the search) differs between home, crate, list, release, tags, tag, docs and 404 |
| (g) no hard-coded value | `node tools/lint-theme-values.mjs <id>` (`npm run lint:theme`): a literal colour (`#…`, `rgb(`, `hsl(`, `oklch(`…, a named colour in a CSS value) or a px length other than 0/1px/2px in `src/themes/<id>/` outside its token files and `fonts/`; exemptions counted. The token files are `tokens.css` and the sources the theme declares (`lint.tokenSources` in `theme.ts`: there, a literal only inside a custom-property value); the folders it declares dev-only (`lint.devOnly`) are not walked (see "Declared token sources" below) |
| (h) states (lot SB, CDC C38) | for up to 4 elements per family and page (controls: Button, CopyButton, the search button, `state-control`; tags; the ThemeToggle trigger (a control); the segments of ViewSwitch and the ThemeToggle menu items (cells); cells: nav items, tabs, table / panel / crate rows, tiles; text links): hovering a control, tag, segment or cell gives no fill, or a fill that does not cover its whole box (a nav item whose `--nav-hover-bg` is transparent may thicken its underline instead); hovering a link does not thicken its underline; the hovered controls and tags of a page do not share one shadow; hovered text below AA (4.5:1, 3:1 large); the keyboard focus draws no whole ring (an outline, or a spread box-shadow without offset: a border or an offset shadow on one side is "partial"), a ring whose width is not `--focus-ring-width` or whose colour is not `--focus-ring-color` (lot P0e: the token MAY BE REMAPPED BY ZONE, e.g. a header in another colour; check (h) reads `--focus-ring-width` and `--focus-ring-color` IN THE CONTEXT OF THE CHECKED ELEMENT, through a probe beside it, never at the body; the 3:1 threshold is unchanged), a ring that does not surround the element, a ring an ancestor cuts (overflow, paint containment, `content-visibility`), a ring below 3:1 against what is behind it; an element the pointer cannot reach |

Negative fixture: `ALIRE_THEME=95-visual-broken ALIRE_DEMO=1 npm run build`, then the spec: (a) to (e) fail, each on the deliberate defect of
`src/themes/95-visual-broken/pages/Home.astro` only (an incomplete checked grid, a panel with a padding, a ring on the field box only, a
12 px corner with `--radius: 0`, a padded `<li>` around a filled link); since review r1 also pill tags kept with `--radius: 0` (d) and a
row of three links whose first link alone is filled on hover (e); (f), (g) and (h) pass (one exemption counted). Second fixture (review r1):
`ALIRE_THEME=94-visual-broken-radius` (00-base tokens, an isolated square button): only (d) fails. Third fixture (lot SB):
`ALIRE_THEME=83-visual-broken-states ALIRE_DEMO=1` (00-base tokens, four defects above the home page, `pages/Home.astro`: a button whose
hover fill covers its label only, a link whose focus is a bottom border, a ring cut by an `overflow-hidden` container, a 1 px ring): only (h)
fails, on those four. Fourth fixture (review r1 F1): `ALIRE_THEME=78-visual-broken-boxed-item ALIRE_DEMO=1` (four correct buttons, then a
list item whose only button fills its label only, out of the sample of (h)): only (e) fails, on that item.

### États survol / focus (lot SB, CDC C38)

Owner rule (pilot 05, P05e, 2026-12-16), carried by the socle and the kit for every theme: ONE hover rule per family, ONE focus ring.

| Family | Elements (kit / socle) | Hover | Utility / rule |
| --- | --- | --- | --- |
| boxed controls | `Button` (every variant but `link`), `CopyButton`, the SearchField button, the socle's bordered buttons (Show email, Copy badge Markdown, Copy as Markdown, the A–Z of `/tags.html`, Clear search) | fill `--state-hover-wash` + shadow `--state-hover-shadow`; an accent or solid button keeps its own fill (`--primary-hover`, `--solid-hover`, named in `--state-fill`) with the same shadow | `state-control` |
| tags | `Tag` with `href`, `.pill-link` chips, the filter chips and search-term chips (`button[data-slot=tag]`), `Badge` as a link, the secondary Button | fill `--state-hover-wash-strong` (a tag rests on `--code-bg`) + the same shadow | `state-tag`, `pill-link` |
| segments | `ViewSwitch` (a joined group clips them: no shadow); the `ThemeToggle` menu items (cells, not on the checked one) | fill `--state-hover-wash`, not on the pressed / checked one | `state-cell`, kit rule |
| cells | `NavItem` (fill `--nav-hover-bg`; 00-base: transparent, so its underline thickens like a link), `Tabs`, `Table` rows, ruled `Panel` rows and `.home-panel` rows, crate rows of the list, tiles (`.card-link`, `[data-tile]`), the README sections list | fill `--state-hover-wash` over the WHOLE cell | `state-cell`, kit rules |
| text links | `link`, `Disclosure` summary, links of README text (`.prose-md`), the socle's `hover:underline` links | underline in `--link-hover`, thickened to `--state-link-underline-hover` | `link`, `hover:decoration-(length:--state-link-underline-hover)` |

Components that arrived with F1, F2 and F5 (lot SB r2): the "Show email" buttons of `ReleaseDiff`, the sort select of the list and the "Try again" button of the CodeBrowser are boxed controls (`state-control`, wash + hover shadow); the filter chips (`.facet-chip`) are tags (`state-tag`); the rows of the CodeBrowser tree are cells (wash over the whole row, ring inside, current row bar `--active-indicator-width`); its path, forge and archive links, the release page links and "Browse code" are text links (`--state-link-underline-hover`). The options of the suggestion listboxes (crates, `#tag`, `@login`) are cells whose hover IS the active option (APG combobox: the pointer moves `aria-activedescendant`), filled with `--active-bg` over the whole option and its bar.

Components of lot F4 (merged after SB): the link `StatTile`, the ready-made search tiles and the topic tiles of `/explore.html` are cells (`state-cell`, the wash over the whole tile; the F4 kit rules sit in `@layer components` so the utility wins); the rows of `CrateList` and of "By target" are ruled `Panel` rows (the Panel's row wash); the topic switch and the co-tag chips are `Tag` links (`pill-link`); crate names and "All, …" are text links; the menu entry "Explore" is a `NavItem`. Check (h) runs on `explore/spark.html`.

**Focus.** Every focusable element shows the same ring: an outline of `--focus-ring-width` (3 px) in `--focus-ring-color`, never a
box-shadow (it never fights the hover shadow, and forced colours keep it). Around a free element (links) at `--focus-ring-offset`; on the
border box of a control (`focus-ring`) or of a group (`focus-within-ring`: a field and its button); INSIDE a cell or a segment a container
clips (`focus-ring-inset`: the segments of a joined group, the tabs, whose row scrolls); a crate row (paint-contained by
`content-visibility`) rings the whole row when its name has the focus.

**Preferences.** `prefers-reduced-motion: reduce`: no transition on a state, no hover lift. `forced-colors: active`: the browser drops
fills and box-shadows, so a hovered control or cell gets a thin `Highlight` outline inside, and the current tab / pressed segment is
underlined; the focus ring stays (an outline).

**Setting the states of a theme** (tokens only, in `tokens.css`, light and dark): `--state-hover-wash` (and `-strong`) for the fills,
`--state-hover-shadow` for the relief of a hovered button or tag (theme 05: `3px 3px 0 <ink>`), `--state-link-underline-hover` for links,
`--focus-ring-width` / `--focus-ring-color` / `--focus-ring-offset` for the ring, `--nav-hover-bg` for the header items. Every component
of the kit follows; check (h) proves it on the theme's pages. Contrasts of 00-base measured by (h) (hovered text ≥ 4.5:1, ring ≥ 3:1, light
and dark, 1440 and 390 px): all pass.

**Tailwind sources (B6).** `astro.config.mjs` now excludes each OTHER theme from Tailwind's sources by name. Before, `@source not
"../themes"` also excluded the active theme (a later `@source` does not bring an excluded path back), so a utility used only by a theme's
own templates was not generated.

### Expected differences of 00-base after lot B6

Captures before / after (full build, 1440 light): `ux-analysis/themes-r5/b6/before-*.png`, `after-*.png`.

- Home and `/crates.html` without JS: the search field and its button are ONE frame (SearchField), the focus ring surrounds both; the
  home button keeps its colours. With JS the list page's button is hidden as before.
- The small bordered buttons ("Show email", "Copy badge Markdown", "Copy as Markdown", the SHA-256 copy of /install.html) take the controls'
  corner `--radius` (6 px instead of 4 px) and the focus ring of the controls (2 px on the border instead of the offset outline).
- The Copy button of the install block: text `text-xs` (0.75rem instead of 0.8rem); it no longer moves down 1 px when pressed (the move is
  now the `--hover-lift` role, 0 in 00-base).
- Review r1: the state fills are tokens with the values of before (accent hover, the home search button, the outline controls in dark, the
  hovered table row, the current tab count, the disabled opacity): no visible change.
- Markup only: the header nav items (`data-slot="nav-item"`, the link a block), the theme switch rendered by the kit, the facets, the
  search-term chips and the README section links (`rounded-sm` = 4 px as before) carry kit hooks; the CSS bundle has the token mapping.
  The colours, the type sizes, the spacing and the other corners compute to the values of before.

## Pastilles et note du sélecteur de thème (lot M)

- **Pastilles de crate** (`#tag`, `@login`): une étiquette `#tag` est CONTOURÉE (fond transparent, bordure `--border`, survol = `--state-hover-wash-strong`) ;
  un `@login`, rare, est PLEIN (`--chip-login-bg` / `--chip-login-foreground`, par défaut la paire « solide » du bouton, survol `--chip-login-hover`).
  Il garde son `@` et son icône de personne (dessinée en CSS, `currentColor`). Les règles de couleur sont hors couche (`src/styles/global.css`,
  après le bloc `@layer components`), pour battre le survol de `pill-link`. Les lignes de liste n'ont pas de classe : le sélecteur est
  `.crate-rows .chips a` (`[href*="%40"]` = login). Ailleurs (faits, page release, « Most used tags » de l'accueil, Explore), le kit `Tag` prend
  `variant="tag" | "login"`, et les gabarits utilisent `.chip-tag` / `.chip-login`. Les FACETTES de l'accueil (`HomeFacets.astro` : `#spark`,
  Embedded, OS) ne sont pas des pastilles de crate : elles gardent leur style d'avant (`bg-code`), hors du périmètre du lot M.
- **Contraste mesuré** (`tests/e2e/lot-m-chips-note.spec.ts`, 00-base, couleurs résolues) : texte d'un tag au repos 16,4:1 (clair) / 15,0:1 (sombre),
  au survol 12,4:1 / 10,7:1 ; login au repos 16,4:1 / 10,7:1, au survol 12,3:1 / 8,8:1. Un thème qui change ses surfaces ou `--solid` les mesure à nouveau.
- **Note sans JS du sélecteur** : la note « Theme: follows your system » est `data-no-js` (visible seulement sans JS) ; le bloc du bouton est
  `data-needs-js` (absent sans JS, présent dès le premier rendu avec JS, la classe `js` étant posée par `assets/theme-init.js` avant la peinture).
  Plus de `hidden` retiré par script : l'en-tête ne bouge pas (CLS de l'en-tête 0,0005 à 1440 px, 0,0002 à 390 px, seuil 0,001).
- **Tokens** (`src/styles/tokens.css`, dérivés) : `--chip-login-bg`, `--chip-login-foreground`, `--chip-login-hover`.
- **Portée** : `tests/e2e/lot-m-chips-note.spec.ts` a la ligne `[]` dans `tests/e2e/theme-scope.ts` : elle tourne sur TOUS les thèmes. Un thème
  doit donc porter la règle (tag en contour, login plein, note et bouton comme le socle) ; s'il ne la porte pas, sa suite échoue, comme le
  contrat. Pas de ligne dans la table du contrat (`theme-contract.spec.ts`) pour l'instant.
- **Abandon de `content-visibility` sur la liste** (escalade du lot M, décision de l'orchestrateur : la justesse prime ; la page liste n'a pas
  de plafond, décision du propriétaire du 2026-12-16, elle est mesurée seulement) : hors écran, une ligne était mise en page à la taille de
  `contain-intrinsic-size` (2,5rem en tableau, 6,5rem en cartes) alors que son contenu est plus haut (626 lignes sur 870 en 99-smoke) ; ses
  pastilles chevauchaient donc la ligne SUIVANTE dans la géométrie. axe laissait ~2 085 nœuds de la liste indécis (`bgOverlap`) dans tous les
  thèmes et, avec une pastille login pleine, la prenait pour le fond des tags et de la description de la ligne suivante (99-smoke sombre :
  `#dce7f2` sur `#6fb3ff`, 1,75:1 ; clair : `equalRatio`, encre sur encre, classé « incomplete » donc invisible). Sans `content-visibility`
  la hauteur de page est fixe dès le chargement (plus de variation au défilement) ; coût mesuré au chargement (99-smoke, 1440 px) :
  layout + style ≈ 22 ms → ≈ 76 ms (mesuré une fois, sans seuil de performance ajouté). Garde : `tests/e2e/crates-one-page.spec.ts`, test
  « crates list geometry » (une seule liste, lignes adoptées, borne du DOM, et aucune ligne ne déborde de sa boîte).

## Socle des pages (lot B7)

Owner feedback on pilot 05b (2026-12-16, "Tous thèmes / socle"). Every theme gets these behaviours from the socle and the kit; the layout
stays the theme's.

- **Header search (B7-1, CDC G4; lot H-A).** The kit's `HeaderSearch` (`$lib/components/ui/header-search`) is the header search of `layouts/Base.astro`
  and the one a theme's `Shell` places: a field and its "Search" button joined in one frame. Without JS the Search button is visible. With JS the
  box marks itself `data-js-hides-button`, `global.css` hides the button from the first paint (no flash), and the mounted island has no button; Enter submits. Without JS a GET form
  to `crates.html?q=`; with JS the first focus, pointer press or key loads the suggestions (`public/assets/site.js` imports
  `src/lib/header-search.ts`, which mounts the `CrateSearch` island in its place: same frame and button, plus the listbox "Crate
  suggestions"). Enter or the button opens `crates.html?q=`. Nothing to copy by hand: a hand-written form loses the suggestions (fixture 92).
  The same in `astro dev`, `astro preview` and the build: the build writes the hashed chunk name over the placeholder
  `__HEADER_SEARCH_MODULE__` after rendering; `astro dev` never does, so `site.js` loads the source module `/src/lib/header-search.ts`
  (served by Vite) when the attribute still holds the placeholder. A theme needs no dev-only branch (checked with `astro dev` and
  `astro preview` by `tests/e2e/menu-links.spec.ts`).
  The contract checks it (test "G4 with JS, the header search suggests crates as you type and keeps its button visible").
- **List page (B7-2).** (a) The Filters column and the status line ("Loading crates…", then the count and the sort) are server-rendered
  inside the JS-only form, so the page grid has its two columns from the first paint: the results column keeps its width when the island
  mounts (no layout shift; `tests/e2e/b7-pages.spec.ts` measures the width before and after hydration and the CLS). Without JS they are
  hidden with the form and the grid keeps one column (`global.css`, `html:not(.js) .group\/crates`). (b) Each filter group (Tags, Type,
  Target, OS, State) shows its list in a box of bounded height that scrolls (no "Show all", the page never grows); a group of more than
  eight values has a text field ("Filter tags…") that narrows the list (a value in the query always stays). At most the 100 most used
  values of a group are in the page at once (Tags has over a thousand); the field reaches the others, and a line says so. (c) The card data (`CrateCard`, above); the socle's rows
  show the date of the latest release after its version. (d) Cards / Table is the kit's `ViewSwitch`.
- **Copy (B7-3).** The kit's `CopyButton` (icon, "Copy", the command in the accessible name): "Copied" and a check icon for 2 s, announced in
  its live region; hidden without JS; when the clipboard refuses, the command is selected and the region says to press Cmd+C / Ctrl+C.
  Without JS the command selects whole in one click (`select-all`). The install block and the SHA-256 of `/install.html` use it.
  Lot SB-4 (CDC C39): without the Clipboard API (an http origin, e.g. a preview over the LAN) the button is shown all the same and copies
  with `document.execCommand('copy')` on a temporary field outside the viewport (class `copy-offscreen`, no `style=""`), then "Copied";
  when that fails, the command is selected and "press Ctrl+C / ⌘C" is announced (`tests/e2e/b7-pages.spec.ts`, "SB-4").
- **Versions (B7-4).** `components/crate/VersionsList.astro`: newest first, one ruled entry per release (version link, "latest" /
  pre-release / withdrawn as an icon and a word, the date on the right), its dependencies in a closed Disclosure, its source; beyond ten
  releases, grouped by major version under a small heading. Data: `CrateData.versions`.
- **Builds (B7-5).** `components/crate/BuildsView.astro`, `BuildsRelease.astro`, `BuildsGrid.astro`: the latest release first (counts by
  state, the summary sentence of `src/lib/ci.ts`), then its RECENT results only (pass, fail, missing dependencies or error, not run) as a
  matrix: rows = distributions grouped by OS, columns = GNAT major versions; a cell = the most recent result of the pair (kit `Status`: icon
  + short word + `--status-*`, the exact toolchain under it; the day and the other results of the pair in the title and in the text read by
  assistive tech); empty = no data. In a container narrower than 40 rem the matrix gives way to a list by state, fails first. The results
  older than 90 days before the snapshot are folded in "Older results (N)" (distribution cards). Then the earlier releases, each folded.
  `tiled_code_gen` 0.1.0 (110 results, 89 older than 90 days): 1 250 px above the footer at 1440, no horizontal scroll at 1440 nor 390;
  `hp41cx_tools` (272 results over 15 releases): 14 earlier releases folded. Data: `CrateData.builds` (`matrix`, `byState`, `staleOs`).
- **alr download (B7-6).** `components/AlrDownload.astro`, at the top of `/install.html` and of the Publish page (`docs/publishing.html`):
  the server lists every file of the latest alr release (`install.json`, platforms from `src/lib/alr-download.ts`); the component's script detects the
  OS and architecture (`navigator.userAgentData` with its `bitness`, else `userAgent` / `platform`; the rules are pure and unit-tested in
  `src/lib/alr-download.ts`, `pickAlrAsset`), shows that file as the main button and leaves the others under "Other platforms". Rule
  (review B7-r1/r2): a file is recommended only for an established OS and 64-bit architecture (Windows: the installer first); macOS with an
  UNKNOWN architecture (Safari, Firefox) gets the universal build, which runs on arm64 and x86_64 (every macOS alr supports is 64-bit); a
  32-bit system explicitly signalled (bitness "32"), macOS included, an unknown architecture elsewhere, an OS without a build or a phone
  get no recommendation: "No build for your system detected — choose below" and the whole list. Without JS the list is the whole choice
  ("All platforms"). No URL is invented: the links are those of the build's data.
- **Docs link (B7-7).** The menu (`mainNav`, `src/lib/nav.ts`) links the file `docs/index.html` (the build moves `docs.html` there): `astro
  preview` answers 404 to any folder URL with trailingSlash 'never'. In dev, `src/integrations/docs-index.mjs` serves `/docs/` (the legacy
  URL) and `/docs/index.html` with the `/docs` route. `tests/e2e/menu-links.spec.ts` loads every menu target on the build (root and subpath) and with `astro dev` and
  `astro preview` (ports 4411 and 4412, or base+4 and base+5 with `E2E_PORT`), for every theme.
- **Fixture 92.** `ALIRE_THEME=92-contract-broken-header ALIRE_DEMO=1 npm run build`, then `theme-contract.spec.ts`: only the G4
  suggestions test fails (its Shell's header search has a button but no suggestions).

### Expected differences of 00-base after lot B7

- Header of the reading pages: the search has its "Search" button joined to the field (from `sm`, it fills the free width of the header row up to `--header-search-max`, lot HC).
- `/crates.html`: the Filters column and the status line are in the HTML (no shift when the island mounts); the filter groups have
  scrolling lists and filter fields (no "Show all N tags"); each row shows the date of its latest release; the version link
  has no class (styled from `global.css`; the raw size of the page stays under the guard of `crates-list.spec.ts`); the table view's
  version column is 11 rem; Cards / Table is a segmented control.
- Crate pages: the Copy buttons have an icon; the commands select whole in one click. Versions and Builds sub-pages: the new layouts above.
  Release pages: the recent CI cells take the colour of their state.
- `/install.html` and `docs/publishing.html`: the download box first.

## Alertes de licences et verdicts OSADL (lot L)

Built on the lot F3 tree (below). Two levels, both pure functions of the tree and of a versioned snapshot; no legal verdict is written.

- **Snapshot** (`data/osadl/matrix.json`, `data/osadl/meta.json`): the explained export of the OSADL matrix (https://www.osadl.org/?id=3115,
  file `matrixseqexpl.json`), licence CC-BY-4.0 (OSADL and its contributors). Refreshed by hand with `npm run osadl:fetch`
  (`tools/fetch-osadl.mjs`, outside the build, which reads the committed files offline). `meta.json` holds the source, the export timestamp,
  the sha256, the licence and the fetch date. Refresh = run the script, read the diff, commit both files together.
- **Level 1, no matrix** (`scripts/lib/license-assess.mts`, `assessTree`): a permissive root (MIT, ISC, Apache-2.0, BSD-*, Zlib…, the list in
  `PERMISSIVE_LICENSES`) and an incorporated component whose license is strong copyleft (GPL-*, AGPL-*, no `WITH`) → an alert with the path
  root → … → component. OR: an alert needs every branch to be strong copyleft. AND: one strong term is enough. Weak copyleft (LGPL, MPL, EPL,
  CDDL, EUPL, OSL) and any `WITH` exception → "conditions", not an alert.
- **Level 2, OSADL**: each alternative of the root's OR is a distribution license. Each incorporated node gets `yes` (Yes, Same), `no`, `conditional`
  (Check dependency) or `unknown` (missing cell, LicenseRef, non-SPDX or absent license, external, unresolved). Release: `compatible` when one
  distribution option makes every incorporated node yes; `incompatible` when every option has a node that is no; otherwise `check`.
- **Excluded** (`isToolCrate`, closed list): the compiler's virtual crate `gnat`, the GNAT toolchains (`gnat_native`, `gnat_external`,
  `gnat_<target>_elf`), `gnatprove`, `gnatcov`, `gprbuild`, `alr`. They are tools, not incorporated. A new tool crate goes in that list with a test.
  The GCC Runtime Library Exception is not an alert (a sentence in the Licenses tab says so; no verdict).
- **Shown** (`components/crate/LicensesView.astro`, `data-osadl-section`): above the tree, the level 1 alerts with their path, the level 2
  synthesis (per OSADL, with the export date), the credit (OSADL, CC-BY-4.0 linked, "adapted", "work in progress", "not legal advice"). Each
  node of the kit `LicenseTree` shows its alert and its verdict ("Yes / No / Check per OSADL", never the word "compatible": that word is the
  release synthesis only). Status = icon + word + colour.
- **Data** (`src/lib/licenses.ts`): `assessmentOf(crate, version)` (memoised), `LicensesPart.osadl` = `{ release, source }`, `LicenseNodeView.assessment`.
- **Contract** (row C43 below): reference crate `ashell` (full build; not in the demo set, which is frozen on `themes/base`): latest release ISC,
  florist_blady GPL-3.0-only. Negative fixtures `64-contract-broken-osadl` (no synthesis) and `63-contract-broken-osadl-credit` (no credit),
  both built with `ALIRE_THEME=<id> npm run build` (full build).

## Licences déclarées (lot F3)

Each release has the tree of the licenses DECLARED by its manifest and the manifests of its transitive dependencies, resolved at build time
on the frozen index. No compatibility verdict is computed (OSADL is out of scope until an agreement): nothing on the site says "compatible"
or "incompatible".

- **Data step.** `scripts/lib/license-tree.mts` `buildLicenseGraph` writes `src/generated/license-graph.json` (one resolved edge per
  dependency; rule and format in `docs/data-model.md`, "Declared-license graph"). Indicative resolution, NOT alr's joint solution: for each
  dependency on its own, the newest release of the index that satisfies its constraint; `case()` dependencies all kept with their condition;
  a virtual name (gnat) lists its providers as alternatives; an `[[external]]` definition is an external node; anything else an unresolved
  node with its reason. `tools/alr-oracle.mts` compares it with `alr show --solve` (throwaway settings folder, offline).
- **Page data** (`src/lib/licenses.ts`, exported by `src/lib/theme-data.ts`). `LicensesPart`: `crate`, `version`, `tree` (null only for a
  release missing from the graph: synthetic data; the socle then says "not in the data of this build"), `asOf` and `indexCommit` (the index
  read), `notice` (declared, not verified, not legal advice), `resolution` (the rule above, with the index date), `tabHref`. `tree`: `root`,
  `licenses` (distinct licenses of the distinct releases of the tree, alternatives and case() branches included: `license`, `count`, `status`
  `declared` · `to-verify`), `toVerify` (distinct nodes whose license is absent, free text, a LicenseRef, an unknown exception, or an external
  or unresolved node), `nodes`, `depth`, `conditional`, and `assessment` (RESERVED for a future verdict, always absent). A node: `id` (anchor),
  `crate`, `version`, `constraint`, `condition` ("os = windows"), `licenses` (each manifest entry: `text`, `spdx` (parsed expression or null),
  `tokens` (with links), `terms` (WITH kept with its license, `-only` / `-or-later` / `+` as written), `status`, `reason`), `status`
  (`declared` · `to-verify` · `unresolved` · `external` · `virtual`), `reason`, `ref` (id of the first occurrence: a release, an external or a
  virtual node with the same providers is listed once, then referenced), `cycle`, `href` (its release page; demo aware), `offDemo`, `children`.
- **Socle.** Licenses tab `/crates/<name>/licenses.html` (route `src/pages/crates/[name]/licenses.astro`, template name `CrateLicenses`, the
  latest release; a crate without release says so); each release page (the tree of THAT release, folded in a native `<details>`); the README
  page shows one summary line with a link to the tab, never the tree (budget). Component `components/crate/LicensesView.astro`: heading, the
  notice and the resolution rule ABOVE the tree, the distinct licenses with counts, "N to verify" (kit `Status`), then the kit `LicenseTree`
  (nested lists, works without JS; statuses = icon + word + `--status-*`: to verify `warn`, unresolved `fail`, external `unknown`, virtual
  `untested`; a repeated node is a link to its anchor, outlined when targeted).
- **Contract** (row C31 above): reference crates `termicap` (demo set; its latest release depends on `win32ada` when `os = windows`, whose
  manifest declares no license) and `tzif` (depth 4: gnatcoll → libgpr → xmlada, an external gnat provider). The expected nodes are walked
  from `license-graph.json` down the WHOLE tree (review r1 F2); the notice's four statements (declared in the manifests, not verified, not
  legal advice, indicative resolution) must each come before the tree (review r1 F3). Two negative fixtures, both
  `ALIRE_THEME=<id> ALIRE_DEMO=1 npm run build` then `theme-contract.spec.ts`:
  `90-contract-broken-licenses` (its Licenses tab has the tree without the notice: both "C31 Licenses tab" tests fail on the notice; its
  release page is the socle's, so the release-page test passes)
  and `81-contract-broken-license-depth` (the socle's tab with the tree cut after the direct dependencies: "C31 Licenses tab (tzif)" fails
  on a depth-2 node; its release page, review r2 F4, is the socle's with the tree reduced to the root: both "C31 release page" tests fail
  on the first dependency node). Each also had the three failures of any fixture built on the 00-base tokens and judged as a candidate theme (weight of the tzif
  and hal README pages, home overflow at 320 px): fixture 92 had the same three (checked 2026-12-17). Lot T2 removed the home overflow: two
  remain (the weights).
- **Themes.** A theme that replaces the crate frame must list the Licenses tab in its "Crate pages" navigation and may provide
  `pages/CrateLicenses.astro`; a theme with its own `Release` page must show `data.licenseTree` (the notice and the tree, folding allowed).

### Expected differences of 00-base after lot F3

- Every crate gets a sixth tab "Licenses" and a page `crates/<name>/licenses.html` (870 pages more).
- README page: one line "Dependencies' licenses: … · N to verify · License tree →" after the dependencies / dependents summary. Lot T2
  (review r1 F1): it names the DEPENDENCIES' licenses only (`LicenseSummary.dependencies`, `dependencyLicenses` in
  `scripts/lib/license-tree.mts`: the tree's tally without the root release); a dependency with the crate's very license (one term,
  `sameAsOwn`) reads "the same license as <crate>"; a release without dependency reads "none, <crate> has no dependency". The crate's own
  license is in the header only. The Licenses tab keeps the whole tree, root included.
- Release pages: a section "Declared licenses of <crate> <version> and its dependencies" (notice, summary, tree folded) before "Changes since".
- CSS: the rules of the kit `LicenseTree` (`global.css`, "License tree").
### Expected differences of 00-base after lot SB

At rest nothing changes: the computed styles of every element of the home, `crates/tzif.html`, its versions page, `crates.html` and
`install.html`, light and dark at 1440 px, are identical before and after (25 properties compared; 0 difference). The states change:

- Focus: the ring is 3 px (was 2 px), an outline everywhere (the controls had a box-shadow ring); tabs ring inside (their row clipped the
  outer ring); a crate row of the list rings whole when its name has the focus (the row's paint containment cut the name's ring on the left).
- Hover: tags and chips fill with the strong wash (their border used to turn amber); the bordered buttons of the socle (Show email, Copy
  badge Markdown, Copy as Markdown, the A–Z of `/tags.html`) fill with the wash (their border used to turn amber); the ruled rows of the
  home panels, the crate rows of the list and the home figure tiles fill on hover (no fill before); the secondary Button and the
  filter chips get a fill; README text links thicken their underline; in dark every wash is a 10 % tint of the text (the `--code-bg` fill
  equalled the card colour, invisible on a card). The current-tab and pressed-segment bars stay 2 px (`--active-indicator-width`).
- Copy buttons are shown on an http origin (they were hidden).
- The fixtures that copy the 00-base tokens (93, 94, 95) take its dark wash too, and `99-smoke` sets its own dark wash (`#1B3350`, its
  panel head colour): its `--code-bg` is its card colour in dark, so check (h) found its hover invisible there.

### Lot F5: changes between releases

- Data: `ReleaseData.changes` (above, "Pages de thème"); built from the release record's `diff` (`scripts/lib/releases.mts` →
  `scripts/lib/manifest-diff.mts` `diffManifests` → `scripts/lib/diff-view.mts` `toView`), plus `releaseChanges` in `src/lib/theme-data.ts`.
- Kit: `ReleaseDiff` (`src/lib/components/ui/release-diff`), tokens `--diff-added`, `--diff-removed`, `--diff-changed`. The socle's
  release page (`ReleasePage.astro`) renders it in place of the former `components/crate/ReleaseDiff.astro` (removed). A theme with its own
  `pages/Release.astro` renders `<ReleaseDiff changes={data.changes} />` or its own markup that passes C30.
- Expected differences of 00-base: on every release page but a first one, "Changes since <previous>" now starts with a sentence linking
  the previous release (and saying when it is a pre-release or withdrawn); the licence change is boxed first; the pinned source is a
  before / after summary with, on GitHub, GitLab and Codeberg, a link "Compare the two commits on <forge>" (new tab); dependencies show
  the constraint before → after and their case() condition; list values (tags, executables, project files, provides, logins) show the
  items added and removed instead of the two JSON arrays; a string value is shown as written (no JSON quotes); a key that appears or
  disappears shows its value. A first release reads "Nothing to compare with: there is no earlier release of <crate> in the index." under the heading "Changes".
- Tests: `tests/unit/release-diff.test.mts` (every category, exact values; first release; nothing but the version; only the source;
  the forge link), `tests/e2e/release.spec.ts` (tzif 3.0.3, sparknacl 3.0.0, tzif 2.0.0 on the full build), contract C30 and fixture 91.

## Recherche « à la GitHub » (lot F1)

Everything the list page lets you do is a term of the search box, and the reverse (CDC C32–C35). The query `?q=` is the one source of
truth: the filters, the sort and the view write it; editing it presses the filters, sets the sort and the view.

### Grammar (`src/lib/search/grammar.ts`)

Terms are separated by one space; names and values are case-insensitive; a repeated term counts once (the first is kept).

| Term | Meaning | Control of the list page |
| --- | --- | --- |
| `#tag`, `-#tag` | has / has not the tag (`is:spark` is the old spelling of `#spark`) | Tags group; an excluded tag is a pressed chip `-#tag` of that group |
| `@login` | maintained by a login containing the text; several logins match any of them | Maintainers group (new in F1; its counts follow the substring rule: what a click shows) |
| `depends:<crate>` | directly depends on the crate | none (a term only) |
| `target:<t>`, `os:<os>`, `is:<flag>`, `state:<s>` | target, declared OS, type, state (`state:active` = stable or prerelease) | Target, OS (declared), Type, State groups |
| `sort:<key>` | `name`, `name-desc`, `new`, `relevance`, `dependents` (new: most direct dependents first, ties A–Z) | the Sort select, built from `SORT_KEYS` / `SORT_LABELS` |
| `view:<v>` | `cards` or `table` (new; does not filter) | the radios named `crates-view` (StaticList, CDC R9) |
| anything else | free text (name and description); an unknown qualifier or a value outside a fixed vocabulary too, flagged in the box | the box |

Other controls have no term because they do not change the result: the "Filter tags…" fields narrow a group's list of values; "Clear
search" empties the query; the removable terms of the empty state and the `#tag` / `@login` chips of the rows edit or replace it.

- `serializeQuery(state)` writes a state back, canonical: the free text first, then `#tag -#tag @login depends: target: os: is: state: sort:
  view:` in that order. For every state `p` produced by `parseQueryFull`, `parseQueryFull(serializeQuery(p))` deep-equals `p`
  (`tests/unit/search-serialize.test.mts`: quotes, `-#tag`, duplicates, case, aliases, invalid terms). The island calls it whenever a control
  changes; typing never rewrites the box (no lost focus, no caret jump). Nothing typed is lost by a control (review r1 F1): a bare `#` or
  `@` being typed is kept (`partial`, written last), an incomplete qualifier (`sort:`) is free text; only case, aliases (`is:spark`,
  `state:active`, `sort:updated`) and repeated terms are normalised.
- A control set to the default writes no term: the sort the query would get anyway (A–Z without text, relevance with text), the view the
  page shows first (the manifest's `searchDefault`).
- Backward compatibility: `?q=…&sort=<key>` (bookmarks, `search.html` stubs, `?s=`) still opens that order: the island adds
  `sort:<key>` to the query and rewrites the URL in place (`replaceState`, no history entry) without `?sort=`.
- `queryTerms(q)` gives each term its offsets and kind (`tag`, `not-tag`, `login`, `filter`, `order`, `partial`, `invalid`, `text`), and
  an invalid term its message in words.
- `search()` orders `sort:dependents` by the search document's `used` (direct dependents of the latest release, the graph of
  `dependents.json` and of the home page's "Most used crates", emitted by `scripts/lib/emit.mts`); a document without `used` counts 0.

### The search box (`src/components/search/CrateSearch.svelte`, every variant)

- **Coloured terms** (C34): once the island is live, the input's text is transparent and a mirror ABOVE it (`.query-mirror`,
  `pointer-events: none`, `aria-hidden`) draws the same text, each term in its colour. The caret, the selection, IME composition and the
  clipboard stay the input's own; while an IME composes or a part of the text is selected, the mirror is hidden and the input shows its
  own text (the composition underline and the selected glyphs are the browser's; review r1 F2); no weight change per term.
  Lot G1: the typography of the search field has ONE source in CSS, the FRAME `[data-slot="search-field"]`: a theme sets the font
  (family, size, weight, style, features, spacing, `text-transform`, line-height) and `--query-px` / `--query-py` (the horizontal and
  vertical padding) ON THE FRAME. The input and the mirror inherit them (global.css, `.query-field > input, .query-mirror`: `font: inherit`
  and the padding variables). Nothing is written in a `style` attribute of the input or the mirror (the contract checks them); the frame alone carries the scroll as a custom property. A theme that styles the INPUT alone
  (e.g. 05 today: `[data-slot="search-field"] input { font-weight: 500 }`) splits the two: C34 fails, as intended. The mirror's text moves by the
  input's horizontal scroll: `CrateSearch.svelte` writes it as `--query-scroll` on the frame and `global.css` translates `.query-mirror > span` by it (not the mirror's own `scrollLeft`: the two scroll ranges differ, and a scrolled mirror stopped 13 px short in the header). Contract "C34 (G1)" measures the caret as the input's box plus the width of its text in a hidden DOM span that takes the input's
  computed text properties (a canvas cannot apply font-feature-settings: 2.7 px off on 05), at the end of a short query (`#spark`, the
  owner's per-glyph gap), of the real query, of a longer scrolled text and at the start; on the theme 05 build before the fix it fails
  at the short query (-11 px), after the fix it passes. Negative fixture `ALIRE_THEME=71-contract-broken-caret ALIRE_DEMO=1 npm run build`, then
  `theme-contract.spec.ts`: "C34 (G1)" fails (the end of the mirror's text 78.9 px from the caret on the home box, 1440 px). The two
  README weight checks (tzif, hal) fail on the same build too, for another reason: the socle's README weighs 191 KiB (00-base, where
  the 160 KiB budget does not apply), above the budget a candidate theme must meet; fixture 71 does not cause it (open point for the owner).
  Without JS: a plain `<input>` of a GET form. `forced-colors: active`: no mirror, the
  input shows its own text. An invalid term is underlined (wavy) and explained under the box (`aria-describedby`, `aria-invalid`), e.g.
  "“is:nope”: is: takes binary, embedded, …; read as free text."
- **Term suggestions** (C34): with the caret in a `#tag`, `-#tag` or `@login` term, a listbox "Tag suggestions" / "Maintainer suggestions"
  (`src/lib/search/suggest.ts`): values starting with the typed text first, then those containing it, most used first, 8 at most, each
  with its number of crates. APG combobox: `role=combobox`, `aria-expanded`, `aria-controls`, `aria-activedescendant`; arrows move,
  Enter or Tab accepts (the term is completed and followed by a space), Escape closes; the status region says "N tag suggestions". The
  header and home boxes suggest crates elsewhere (B7-1 unchanged); the list page never suggests crates (CDC R2).
- **Filters in the first HTML** (C35): the route computes the Filters of the empty query at build with the island's own functions
  (`cratesIndexData`: `deriveSearchDoc`, `computeFacets`, `loginFacets`; `FACET_FIRST_PAINT` = 16 values of each long group; meanwhile
  a long group's box has its final 15 rem height, so nothing moves when the others arrive; the count words " crates" are generated by
  CSS, `.facet-chip > span::after`: the raw `/crates.html` of 00-base is 499 374 bytes, under the 500 000-byte guard of that day; 550 000 since lot F4) and passes them to the island (`initialFacets` = `CratesIndexData.facetsProp`, a compact text). The island renders
  them at once, server-side, with `aria-busy` until the index is loaded; then the live counts of the current results replace them. A value
  of the query that is not among them shows "…" ("counting" for assistive tech) until then. Without the prop the column waits for the
  index as before.

### Query tokens (design system)

| Token | Role | 00-base light | 00-base dark |
| --- | --- | --- | --- |
| `--query-token-tag` | `#tag` | `#1F5BA8` | `#8CB8FF` |
| `--query-token-not-tag` | `-#tag` | `#A3261C` | `#FF9A8F` |
| `--query-token-login` | `@login` | `#7A3C9C` | `#D7A8F5` |
| `--query-token-filter` | `depends:` `target:` `os:` `is:` `state:` | `#1A6B3A` | `#7FD69A` |
| `--query-token-order` | `sort:` `view:` | `#8A4B00` | `#F2B45A` |
| `--query-token-invalid` | an invalid term (also wavy underline) and its message | `#B42318` | `#FF8A80` |

Declared in `src/styles/tokens.css` (light, dark, no-JS dark); a theme may set them in its `tokens.css`. Contrast measured by
`tests/unit/query-tokens-contrast.test.mts` (asserts ≥ 4.5:1) on `--background` / `--card` / `--code-bg` of 00-base: light 5.79 to 7.37,
dark 7.70 to 10.98. A term being typed (`#`, `is:` with no value) is `--muted-foreground`.

### For a theme

- A theme that keeps the socle's island and list (`CrateSearch` + `StaticList`, or radios named `crates-view`) gets all of the above. Pass
  `initialFacets={data.facetsProp}` to the island to have the Filters in the first HTML; render the help from `data.syntax` (each entry:
  `term`, a link `href` with its `example`, `text`) instead of a copy.
- The contract (section "Couverture du contrat", rows C32–C35; tests "F1 a" to "F1 d") checks, for every theme: a facet click writes
  `#tag` into the box and typing it presses the facet; the sort "dependents" exists and orders the first three crates as the data says;
  the header search suggests tags for `#sp` as an ARIA combobox; the list page does not shift when it hydrates (first result: same place
  and width, CLS < 0.01), whether or not the theme replaces the list template.

### Expected differences of 00-base after lot F1

- `/crates.html`: the box is a combobox once live (term suggestions only); the sort select has "Most used (dependents)"; the Filters
  have a Maintainers group, are in the first HTML (build-time counts) and use one class per chip (`.facet-chip`, same look); the help
  "Query syntax" is a list of terms with clickable examples (and `view:`, `sort:dependents`); the URL carries the sort and the view in
  `q` (`?sort=` is absorbed).
- Every search box (header, home, list): the terms are coloured; an invalid term is underlined and explained.
- `api/v1/search-minisearch.json`: each document has `used`.

## Pages Explore (lot F4)

Two pages, `/explore/spark.html` and `/explore/embedded.html`, after the owner-validated mockup (`ux-analysis/themes-r5/explore-mockup/`),
and a landing page `/explore.html`, the target of the menu entry "Explore" (CDC C40, C41). Zero JS; readable and navigable without it.

**Data.** Computed at build time from the frozen index by `scripts/lib/explore.mts` (`src/generated/explore.json`), exposed by `exploreData(id,
base)` and `exploreIndexData(base)` (`src/lib/theme-data.ts`, see "Data API"). "Recent" and "90 days" count back from the date of the index
commit, never from the build date: two builds of the same index give the same pages. The one hand-written file is `src/lib/explore-config.ts`:
the topics (their tag, title, blurb), the labels and terms of the ready-made searches, and the target tags of Embedded (owner decision: no
manual tag categories; this list is the only one). Its checks are in `tests/unit/explore.test.mts`.

| Block | Rule (each one is also written on the page) |
| --- | --- |
| Intro | the topic's crates (tag), share of the index, maintainers (distinct logins, case-insensitive), the most used crate (first of "Start here"), the crates updated in the last 90 days and the most recent one, the three largest targets (Embedded), the two most frequent co-tags |
| Figures | crates (link `#tag`), maintainers, updated in 90 days, libraries (`is:library`, link) with the crates that have executables (`is:executable`) |
| Ready-made searches | `#tag` + the terms of the config, serialised by `serializeQuery`; each a link `crates.html?q=<query>` with the number of crates that query lists (`filterDocs`, the list page's own function); no number on a `sort:` preset (its number is the topic's) |
| Start here | the 4 crates with the most direct dependents (> 0), one per maintainer, ties by name |
| Also widely used | the next 8 by direct dependents, the "Start here" crates excluded (no crate twice) |
| Recently updated | latest release first (real dates only, absolute day shown), at most 2 per maintainer, 8 shown |
| By target (Embedded) | one row per target tag of the config: its crates (the 4 most used, with their direct dependents), its count as text and as a bar (`DistributionBar`), its search; rows by count, ties in the order of the config; a row under 2 crates is not shown and named under the block |
| Often tagged with | tags carried by at least 2 crates of the topic, most first then by name, the first 24 (the number of the others is written); each a search of both tags with its count |

An empty block says so in words ("No crate tagged #x has direct dependents in this index."), never an empty frame.

**For a theme.** `pages/Explore.astro` receives `ExploreData`, `pages/ExploreIndex.astro` `ExploreIndexData`. The contract (C40, C41, section
"Couverture du contrat") finds each block as a region named by its heading ("Figures", "Ready-made searches", "Start here", "Also widely used",
"Recently updated", "By target", "Often tagged with #…") and each crate by its link; it compares the crates and the searches with
`src/generated/explore.json`, in order, and opens every search to count its results. The Explore pages are also in the global checks of the
contract (hooks, axe light and dark, overflow at 320 and 390 px, internal links, weight measured only: they are sub-pages).

### Expected differences of 00-base after lot F4

- Every page: the menu gains "Explore" (after "Crates"), to `/explore.html`; the header is otherwise unchanged.
- New pages `/explore.html`, `/explore/spark.html`, `/explore/embedded.html`.
- `/crates.html`: unchanged; its internal raw-size guard (`tests/e2e/crates-list.spec.ts`, 00-base only) goes from 500 000 to 550 000 B
  (orchestrator decision of 2026-12-17: lot F1 left 626 B of margin; the page is exempt from the transferred-byte budget).

## Onglet Code (lot F2)

CDC C36. A crate whose LATEST release is readable from its forge gets a tab "Code" (last tab) and the page `/crates/<name>/code.html`
(page template `CrateCode`). The reader's browser reads the tree and the files from the forge: no server, no pre-generation.

- **Readable (decided at build, `codeSourceOf`, `src/lib/code-browser/source.ts`).** (1) A git origin on `github.com`, `gitlab.com` or
  `codeberg.org` pinned to a full commit; (2) an archive origin that is a forge SNAPSHOT of a ref: `github.com/<o>/<r>/archive/<ref>.(zip|tar.gz)`,
  `…/archive/refs/tags/<tag>…`, `…/archive/<ref>/<name>.zip`, `gitlab.com/<p>/-/archive/<ref>/<name>…`, `codeberg.org/<o>/<r>/archive/<ref>…`.
  The page then says "source archive <name>, read from <project> on <forge> at <ref>" and that the files are not checked against the
  index's hash of the archive. Anything else (release assets `…/releases/download/…`, sr.ht, SourceForge, Savannah, chiselapp, bzip2,
  external and platform-specific origins): no tab, no page; the README page keeps its source link. `origin.subdir` is the root of the tree.
  Frozen index (2026-12-04, 870 crates), latest releases: GitHub git 535, GitLab git 39, GitHub snapshot 65, Codeberg snapshot 1 (`wren`),
  Codeberg git 0, GitLab snapshot 0: **640 readable**, 230 not. 5 crates have an older readable release but an unreadable latest one: no
  tab (the Code page follows the latest release).
- **Data.** `CrateData.code` (every tab; `origins` on the Code tab only) and `ReleaseData.codeHref` (section "Data API").
- **Client** (`src/lib/code-browser/`): `forges.ts` (adapters GitHub, GitLab, Codeberg behind `listTree` / `readFile`; errors as
  `ForgeError` kinds `rate-limit` (403 with quota 0, or 429; reset from `Retry-After` / `X-RateLimit-Reset` when the forge exposes it, GitLab
  does not: "retry in a few minutes"), `not-found`, `offline`, `network`, `http`, `bad-response`), `tree.ts` (the tree under the subdir, the
  `#path=` hash, the bounded `sessionStorage` cache: 2 000 000 characters, oldest first), `mount.ts` (the DOM, `textContent` only). GitHub:
  one API request per tree (60 per hour per IP without an account), files from `raw.githubusercontent.com` (outside the API quota; CORS `*`,
  probed 2026-12-17). GitLab: the tree in pages of 100 (`X-Next-Page`), at most 100 pages, beyond: "partial file list". Codeberg: pages while
  `truncated`. A file above 1 MiB (known from the tree, or `Content-Length`) is not fetched or not shown; a NUL byte in its first 8 KiB = binary:
  not shown; both with the raw link. `?version=<v>` reads another release (an unknown one or an unreadable one is said so); `#path=<file>` opens
  a file (a folder ends with `/`), so a link is shareable and Back returns to the previous file.
- **Kit** `CodeBrowser` (`$lib/components/ui/code-browser`): the provenance sentence, the no-JS note with the links to the forge and the
  archive (`[data-no-js]`), then ONE frame (`[data-needs-js]`): a head band (path bar "File path", "View on <forge>", "Download the archive"),
  the tree ("Files", nested `<details>` and links, the current file `aria-current`) beside the panel from a 44 rem wide frame (container
  query), stacked below; the panel: for a folder its entry count and its forge link (its entries are in the tree, opened, never listed twice), or the file (line numbers `aria-hidden`, the text in a focusable `<pre>` named
  "<path>, N lines, scrollable"), a polite status region, errors as `role="alert"` with the fallback links and "Try again". Tokens only
  (`src/styles/global.css`, "CodeBrowser"; the `--code-*` tokens below); the indent of a level is `--code-depth`, set by the kit's rules on
  `ul[data-depth]` (0 to 8): no `style` attribute, neither in the HTML nor in the DOM after mounting (checked by `code-browser.spec.ts`).
- **JS only on the Code page.** The route `src/pages/crates/[name]/code.astro` has the module `<script>` (it mounts every
  `[data-code-browser]`, so a theme's `CrateCode` template only places the kit component). The README page loads nothing new.
- **CSP per page.** `scripts/write-headers.mjs`: the Code pages (`CODE_PAGE`) get the site policy with `connect-src 'self'
  https://api.github.com https://raw.githubusercontent.com https://gitlab.com https://codeberg.org https://data.jsdelivr.com`; every other page keeps
  `connect-src 'self'`.
- **Lot G2a — colouring (Shiki, Code page only).** `src/lib/code-browser/languages.ts` (the language of a file name: Ada `.ads/.adb/.ada`, GPR
  shown with the Ada grammar, TOML, Markdown, C/C++, Python, shell, JSON, YAML, Makefile; any other name is plain text) and `syntax.ts`
  (`shiki/core` + the JavaScript regex engine, one grammar chunk per language, loaded on demand). `mount.ts` loads `syntax.ts` only for a
  file of a known language, so the README page ships nothing. Colours are the theme's tokens: the classes `ct-<kind>` of the file's tokens
  are coloured by `--code-token-{keyword,string,comment,constant,function,parameter,link}` (`src/themes/00-base/tokens.css`, light and dark,
  each ≥ 4.5:1 on `--code-bg`; measured 2026-12-18). A file above 256 KiB or 5 000 lines is shown as plain text with a note; a chunk that fails to
  load keeps the plain text and says so. `tools/lint-dist.mjs` `no-shiki-runtime` now allows the Shiki markers only in a chunk that the Code
  pages load and no other page does (an orphan chunk is refused). A theme that does not define `--code-token-*` shows its files in the text
  colour (no colour, no error).
- **Lot G2b — the GitHub file list via jsDelivr (fallback).** The GitHub API stays FIRST (its first access takes 0.28 to 0.35 s). The jsDelivr
  mirror (`https://data.jsdelivr.com/v1/packages/gh/<o>/<r>@<sha>?structure=tree`, files only) is asked only when the API is refused by its quota
  (403 / 429, "rate-limit") or unreachable ("network"); its own bound is 8 s. Measured on 5 GitHub repositories (2026-12-18, 20 requests): the
  same files on 5 of 5; jsDelivr's first access of a ref took 2.8 to 6.6 s (4 of 5 were misses; the one already cached answered in 0.16 s), its
  next accesses 9 to 98 ms. Decision: jsDelivr is exact and bypasses the 60 requests an hour, but it is too slow to come first; it is the
  fallback. A missing commit (404) or an offline browser is not sent to jsDelivr: it would not answer differently.
- **Tests.** Unit: `tests/unit/code-source.test.mts` (URL shapes), `tests/unit/code-browser.test.mts` (adapters on recorded answers, errors,
  pagination, subdir, cache), `tests/unit/meta-csp.test.mts`. E2E: `tests/e2e/code-browser.spec.ts` (socle) and the contract C36; the forges are
  SIMULATED by `stubForges()` of `tests/e2e/base.ts` (the no-real-network guard answers them locally; an unanswered forge request still fails).
- **Fixture 89.** `ALIRE_THEME=89-contract-broken-code ALIRE_DEMO=1 npm run build`, then `theme-contract.spec.ts`: only the first C36 test
  fails (its `CrateCode` page has no code browser).

### Expected differences of 00-base after lot F2

- Crate pages of a readable crate (640 of 870): one more tab "Code" after "Builds"; the new page `crates/<name>/code.html`.
- Release pages of a readable release: "· Browse code" after the source link of "Source (pinned)".
- The Code pages' CSP (connect-src above); every other page's policy is unchanged.

## Dépendants via provides (lot F6)

CDC C42. A crate that `provides` a name (gnat_native provides `gnat=…`) has, on its Dependents page, after "Used by", a section "Via provides"
listing the crates that depend on that NAME, grouped by provided name. They are apart from the direct dependents and never added to them:
Used by, `sort:dependents` and the home's "Most used crates" stay the direct counts (`tests/unit/via-provides.test.mts`, non-regression on
tzif, hal, gnat_native and the home list).

- **Rule** (`docs/data-model.md`, "Dependents via provides"; shown on the page, `data-method="via-provides"`): latest release of each crate, any
  case() branch, constraint checked against every version the crate's releases declare for the name; a constraint none meets moves the crate
  to "Constraint not met by provided versions" (shown, not counted); no declared version (gnat_external) or an unparsable constraint: listed,
  marked "constraint not checked" (said once for a whole group without versions). A direct dependent is not repeated.
- **Data.** `CrateData.usedBy.viaProvides` (`groups[]`: `name`, `versions`, `dependents`, `unchecked`, `unmet` (`{name, constraint}`);
  `total` = distinct crates), `usedBy.viaProvidesMethod`, `usedBy.viaProvidesHref` (the section: the Dependents page, or the README page when
  the theme inlines the dependents). `groups` is `[]` for a crate that provides nothing (no section). A provider without an entry in
  `dependents.json` stops the build (`viaProvidesOf`, `src/lib/crate-view.ts`), never an empty section.
- **Socle rendering** (`src/components/crate/ViaProvides.astro`, zero JS): `<section aria-labelledby="via-provides">`, heading "Via provides
  (N crates, not counted in Used by)", the rule, then per name a heading "Via provides: <name> (count)", the provided versions, the links
  (40, the rest in the kit's `Disclosure`), the unmet list. Hooks: `data-via-provides`, `data-via-group`, `data-count`, `data-via-unmet`,
  `data-empty`, `data-unchecked`. On the README page, "+ N via provides →" (`data-via-provides-count`, a link to the section) is under the
  dependents of the summary (`RelationsSummary.astro`, lot T2; before T2 it was a second line of the Used by fact). Utility classes and
  tokens only, no new CSS.
- **One number per page** (orchestrator decision B): the Toolchain section of a toolchain's README page no longer prints "provided to N
  crates"; it says which crates are meant and links to the Dependents page (`data-provided-to-link`). `Toolchain.astro` now takes `r` (the
  root prefix, `data.base`) and no `providedTo`: a theme page still passing the old props stops the build with an explicit error.
- **Theme.** A theme with its own `CrateDependents` renders `<ViaProvides name via method rel />` (or its own markup passing C42). Impact on a
  theme that replaced that page before F6 (05): C42 fails until it does.
- **Captures** `ux-analysis/themes-r5/F6/` (gnat_native, tzif, gnat_native README; 1440 and 390, light and dark).

### Expected differences of 00-base after lot F6

- Dependents page of the 17 crates that provide a name: the section "Via provides" (gnat_* toolchains, ppag, florist_blady, the a0b_* platform
  crates). Every other Dependents page is unchanged.
- README page of a provider with at least one crate via provides: "+ N via provides" (gnat_native: + 115), under the summary's dependents
  since lot T2.
- `api/v1/dependents.json`: keys `via_provides_method`, `via_provides`; crate records: field `provided`. Every other key is unchanged.

## Lot T2 : chaque donnée une fois, accueil à 320 px

- **Rule for every theme** (CDC C6 amended 2026-12-17, owner principle 2026-12-16 "ne pas dupliquer les données", decision 05): on the
  README page of a crate each fact is printed ONCE: latest version, date of the latest release, licence, number of dependencies, number of
  direct dependents, and "+ N via provides" (at most once, optional there). The theme chooses where (tab, header, facts grid, column).
  Contract: "T2 each fact once" (table above), negative fixtures 74 and 73.
- **Placement in 00-base (recommended)**, measured on tzif, hal, gnat_native (each fact found once):

  | Fact | Place in 00-base | Component |
  |---|---|---|
  | latest version (link to its release page, C8) | header meta line | `CrateLayout.astro` `[data-meta-version]` |
  | date of the latest release | header meta line, after the version ("11 months ago (2025-12-19)") | `CrateLayout.astro` `[data-meta-date]` |
  | licence (each identifier a link, C7) | header meta line | `CrateLayout.astro` `[data-spdx]` |
  | number of dependencies | tab "Dependencies N" | `CrateData.tabs` (C16) |
  | number of direct dependents | tab "Dependents N" | `CrateData.tabs` (C16) |
  | + N via provides (F6) | under the summary's dependents, "+ 115 via provides →", a link to the section of the Dependents page | `RelationsSummary.astro` `[data-via-provides-count]` |

  The facts card (`FactsCard.astro`, `data-req="C6"`) keeps what is said nowhere else (indexed since, repository or source, website,
  "API documentation" (the link to the GNATdoc extraction), the people (one entry per person, see `CrateData.people` below), the forge
  logins, tags, CI, data; it no longer has "Project files" (owner decision, lot H-B, 2026-12-18), License, Latest release, Used by,
  Depends on, Last updated. The summary (`RelationsSummary.astro`) keeps its lists without counts: headings "Depends on" / "Used by",
  links "All dependencies →" / "All dependents →" (unique names, C29). The licence summary's link is "License tree →" (screen readers:
  "of the latest release"; it named the version again before). Review r1 F1: that line names the dependencies' licenses, never the
  crate's own (hal, no dependency, printed "BSD-3-Clause" there: its own license a second time).
- **Before T2** (themes/base e0be00a, same three pages): version 3 times (header, fact, "License tree of <v>"), date twice (Latest
  release, Last updated), licence twice (header, fact), dependencies and direct dependents 4 times each (tab, fact, summary heading, "All
  N →"). Not covered: the Dependents page still prints the direct count in its heading and its tab (another page).
- **Licenses tab**: the notice `[data-license-notice]` is a band (`bg-code`, no border) instead of a second full frame inside the tab
  panel (no stacked frames).
- **Crate names break only after `_`**: the summary's links (they had `overflow-wrap: anywhere`, a break anywhere) and the home's
  Collections block (no break at all) get a `<wbr>` after each `_`; in the summary the pieces sit in one `<span>` so that the link's
  accessible name stays the crate name (the link is `inline-flex`).
- **Home at 320 px.** The contract already checks every page of the contract at 320 and 390 px ("no horizontal overflow"), the home
  included. 00-base overflowed by 22 px in DEMO builds only: "embedded_components → current site" (Collections) had no break opportunity
  (no `<wbr>`, the demo mark is `nowrap`), about 326 px wide, and the home's list grid had one implicit `auto` track, which grew to that
  width and took "New crates" with it. A full build has no demo mark, so the contract saw it only on the demo builds of the fixtures. Fixed
  by the `<wbr>` and a `grid-cols-[minmax(0,1fr)]` track (`components/home/HomeSections.astro`; `md:grid-cols-2/3` unchanged, so 768 px
  and up render as before).

### Expected differences of 00-base after lot T2

- Every crate tab: the header shows the date of the latest release after the version; the facts card has no License, Latest release,
  Used by, Depends on, Last updated.
- README page: no count in the summary headings or in its "All …" links; "+ N via provides →" under the summary's dependents.
- Licenses tab and release pages: the licence notice is a band without border.
- Home under 768 px: the list blocks keep the screen's width; Collections names break after `_`.
