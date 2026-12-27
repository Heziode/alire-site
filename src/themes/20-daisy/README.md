# Theme 20 · daisyUI lab (study, 2026-12-21)

The site on daisyUI 5 (Tailwind 4), with a theme and layout lab in dev. Branch `themes/20-daisy`, worktree `site-theme-20`.

## Run

- `PORT=4420 npm run dev:demo` (branch → theme 20, Tailscale IP). The lab is on under `astro dev`, or in a build with `ALIRE_LAB=1`.
- Production-like build: `ALIRE_THEME=20-daisy ALIRE_DEMO=1 npx astro build`: no lab, no lab CSS/JS in the pages; the look of `config.ts`.

## The lab (round button bottom right, or the ` key)

- **Themes**: 35 daisyUI built-ins + 16 Alire themes (05 Brutalisme, 02 Catalogue, 03 Halftone daté, 04 Synthèse, 06 Arrondi, 07 Rétro,
  09 Cartographie, 10 Manuel de référence; light and dark each). A light slot and a dark slot (the site's light/dark switch picks one),
  Alire pairs set together, live preview on hover, filters, search, random, A/B pin and swap.
- **Colours**: every daisyUI colour per mode or both, contrast badge per pair, "auto" content colour, WCAG table.
- **Shape & type**: radius (box, field, selector), sizes, border, depth, noise, body/heading/code fonts (the fonts of every theme),
  heading weight, tracking, case, text scale, card and pressable shadows. Edits stay when you change theme (try one font on every theme).
- **Layout**: page width, navbar, density, cards, footer; home hero layout, hero component (steps, terminal, stats, most used, timeline,
  tags, window, nothing), hero background, title, figures style, grid columns, list style, and the home blocks (order, on/off, full width);
  crate columns (1, 1 aside last, 2, 2 aside left), facts placement, header, tabs (border, lift, box, pills, vertical menu), install block,
  aside width, sticky aside, README card or bare; full-bleed hero and crate header bands, tabs joined to their panel; crates list: card
  columns of the cards view, A–Z index (strip above the results or rail on their right). Lot S3: `home.pairRatio` (equal, 7 / 5, 5 / 7:
  the widths of the first two half-width blocks side by side, 2 columns), `crate.people` (facts, or a People panel with the Dependencies /
  Used by links in the README tab's rail). In the lab the home blocks are moved in the DOM into the chosen order (tab order = visual order).
- Lot S4 (owner correction 2026-12-25: each behaviour follows the family's reference theme; unset = today's look): `crate.railTabs`
  (`all` = the aside on every crate tab, today's behaviour; `readme` = the aside on the README tab only, every other tab — Versions,
  Dependencies, Dependents, Builds, Licenses, Code — full width; an install block placed in the aside then shows full width below the
  header on those tabs, C3 kept). Code token colours and link tokens: see "S4 tokens" below.
- **Export**: config.ts object, page CSS, `@plugin "daisyui/theme"` blocks, share link (`#dzlab=`), import, named presets, reset.
- Shortcuts outside a field: `` ` `` panel · `[` `]` previous/next theme · `m` light/dark · `x` swap A/B · `r` random.
- URL: `?dzpreset=07-retro&dzmode=dark`, `?dztheme=<name>`, `?dzset=home.heroBleed:on,list.azIndex:top` (options on top).
- The panel keeps one look (daisyUI light, system font) whatever the page theme: it lives in a shadow root (lab/LabMount.astro).

## S4 tokens (per family, in its theme vars `alire/<NN>.ts`)

Every S4 behaviour is the theme's: the shared files provide the mechanism and the defaults (today's look), a family sets its own values
from its reference theme in `alire/<NN>.ts` (light and dark entries). The measured reference values of the 8 families are in
`ux-analysis/spec-2026-12-12/daisy-lab/S4-reference-values.md`.

### `crate.railTabs` (layout option, `layout.ts`)

- `all` (default): the aside (install, facts, rail) on every crate tab; today's behaviour.
- `readme`: the aside on the README tab only. Versions, Dependencies, Dependents, Builds, Licenses and Code take the full width of the
  crate body (`html[data-l-crate-rail-tabs="readme"]`, `layout.css`). If `crate.installAt` is `aside` the install block is rendered
  again, full width below the header, on the other tabs (`.dz-install-moved`), so C3 is visible once on each tab in production.
- `facts` (S5-2): the aside stays on every tab, but on the tabs other than README it keeps only the install block (`.dz-install-at`)
  and the facts card; People, Depends on / Used by and Earlier versions are not shown (`html[data-l-crate-rail-tabs="facts"]`,
  `layout.css`). No `.dz-install-moved` copy: the install block is already in the aside (C3 once per page). Used by 10 Manuel.

The rail's markup order (S5-1, `parts/CrateFrame.astro`) is the owner's: Install, Facts, the page's `rail` slot (Depends on / Used
by), People (`crate.people: rail`), the `rail-after` slot (Earlier versions). A family no longer needs CSS `order` / `reading-flow`
for it, so keyboard and reading order equal the visual order in every browser.

`crate.tags` (F5-4, layout option): `facts` (default, today's look) or `rail`: on the README tab the facts drop their Tags entry (the
socle FactsCard's chip row, or a family Facts entry marked `data-tags`) and the rail opens with a Tags panel (`parts/RailTags.astro`,
`.dz-rail-tags`), right after the facts' place: Install, Facts, Tags, Depends on / Used by, People, Earlier versions. 10 Manuel uses it
with `crate.people: rail` and its family People block, as its reference (:4410) does on the README tab; its other tabs keep tags and
People in the key facts.

No empty aside (F5-1): production emits `<aside class="dz-crate-aside">` only when it holds a block (a tab without rail whose install and
facts sit elsewhere has none), and the lab marks it `hidden` while none of its blocks shows (`lab/boot.js`; `.dz-crate-prim` too). With
neither, the body grid has no aside column (`layout.css` F5-1). Its accessible name is "Crate facts" when it holds the facts card, else
the list of what it holds (e.g. "Dependencies and dependents, people, earlier versions"); CrateFrame and `lab/boot.js` share that list.

### Code token colours (`--code-token-*`, S4-2)

The Code page colours its tokens through `--code-token-keyword`, `-string`, `-comment`, `-constant`, `-function`, `-parameter`,
`-link` (socle `global.css` `.ct-*`). Theme 20 defines a default for light and dark in `themes.ts` (`CODE_TOKEN_DEFAULTS`), written
into the page's theme CSS for every theme; a family overrides any of them in its theme vars, per mode:

```ts
"--code-token-keyword": "#A40E26", // e.g. 05 Brutalisme light
```

Defaults (measured >= 4.5:1 on the code ground of all 8 presets, light and dark): light keyword `#C8232E`, string `#0A3069`,
comment `#57606A`, constant/link `#0550AE`, function `#6639BA`, parameter `#953800`; dark keyword `#FF7B72`, string `#A5D6FF`,
comment `#9AA3AD`, constant/link `#79C0FF`, function `#D2A8FF`, parameter `#FFA657`. README code blocks keep their own colours.

### Link tokens (S4-3)

`layout.css` applies one link language to `a.link` (main, facts, rail, release, explore), `.prose-md a`, the bare underlined links of
the tags and crate-list pages, list rows (`.dz-rows a`) and the footer. Tokens, set per mode in the family's theme vars:

| Token | Values | Today's computed value (default a family starts from) |
| --- | --- | --- |
| `--dz-link` | colour | `.link`, facts, rail, footer: `var(--link)`; README prose: ink in light, primary in dark |
| `--dz-link-hover` | colour | `var(--link-hover)` |
| `--dz-link-underline` | `none` \| `always` \| `hover` | `always` (`.link`, prose, footer); list rows: `hover` (none at rest); README prose: `always` |
| `--dz-link-decoration-thickness` | length or `auto` | `auto` (`.link` thickness is the family's own, e.g. 2px on 05) |
| `--dz-link-offset` | length | `2px` |

A family opts in by setting `--dz-link-underline`; without it no S4-3 rule applies and its current CSS stays. Setting only `--dz-link`
and `--dz-link-hover` (as 02 and 10 already do for their own styles) changes nothing. Hover keeps thickening the underline to
`--state-link-underline-hover`. The focus ring is untouched.

Specificity (S5-3): the shared selectors are in `:where()` (0,0,0, no `!important`), so a family's plain `html[data-skin=…] a…` rule
overrides them; README prose links are also written at (0,2,1) to beat the socle's prose rules (`global.css`). No family is pinned
to the old weight any more (F5-3: 02, 07 and 09 restate the shared hover colour / underline in their own rules, computed links
unchanged): a family rule that sets a link's colour or underline at rest also sets its hover.

### Command lines (R6-E)

Every shell command of the pages (the install block's, the home's "Start a project") is one daisyUI `mockup-code` line rendered by
`parts/Cmd.astro`: `<div class="mockup-code dz-cmdline [family class]"><pre><span class="dz-prompt" aria-hidden="true">$</span><code id>…</code>[Copy]</pre></div>`
(the install card is `parts/InstallCard.astro`, the socle's card with these lines). The `$` is the prefix, a span hidden from assistive
technology (R7-2: never CSS alternative text, which some browsers and AT would speak), never part of the copied text; layout.css drops the
window's dots and lays the pre out as a row. A family keeps its look with its own class on the line (ground,
frame, padding, gap: they win over the shared `:where()` rule), the command's type on `:is(pre, code)` (so the prefix matches it) and
two tokens, set on the line, its block or the theme vars:

| Token | Value | Default |
|---|---|---|
| `--dz-cmd-prefix` | colour (text ≥ 4.5:1 on the line's ground) | `var(--color-primary)` (the socle's `.prompt`) |
| `--dz-cmd-prefix-weight` | font weight | `600` |

## Family components

A family may replace a generic part of the pages with its own component: `alire/<NN-slug>/<Slot>.astro` (e.g.
`alire/05-brutalisme/Brand.astro`, the 05 wordmark). `family-slots.ts` finds them with an eager glob (no registry; the dev server sees a new
file on restart) and reads the family's skin from `alire/<NN-slug>.ts`; `parts/FamilySlot.astro` renders them where the part sits.
Production renders the component of `config.ts`'s family, or the generic part when that family has none; the lab renders every family's
component and the generic part, and CSS generated from `html[data-skin]` shows the one in force, so switching theme switches components
live. A slot name that is not below stops the build, and so does a production config whose light and dark themes are of two families when
a slot has a family component (production never switches the skin with the mode: the dark family's component would lack its CSS).
In the lab a part that a family replaces sits in a `display: contents` wrapper that production does not have: a family CSS must not use a
child combinator (`>`) across a slot's edge (e.g. `.dz-crate-head > :first-child` once a family ships CrateHead).

| Slot | Replaces | Props |
| --- | --- | --- |
| `Brand` | the header wordmark, inside the home link (G2; decorative) | none |
| `Dateline` | a line under the header, every page (nothing by default; 03's dateline) | `base` |
| `HeroMain` | the hero's main column: title (A1 h1, one), lead, search label, search (A2: render the socle's CrateSearch island), tags line (A6) | `data` (HomeData), `figures`, `tiles`, `base`, `titles` ({tagline, wordmark, question, registry, brand}), `lead` ({figures: "870 crates and 2,417 releases"}), `tagsSection` (the Most used tags block is on: its link carries A6 when the hero has no tags line) |
| `HeroAside` | the hero component (beside or under the title) | `data` (HomeData), `figures`, `tiles` (FigureTile[]), `base` |
| `Stats` | the index figures, inside the A4 region | `tiles`, `figures`, `base` |
| `PerYear` | the "Releases added per year" block | `years` ({year, n}[]), `max`, `total`, `asOf` |
| `Letters` | the "Crates by first letter" block | `letters` ({l, n, href}[], a–z, counted from every crate of the index), `digits` ({l: "0–9", n, href}), `total`, `base`; `href` = `crates.html#az-<key>`, which opens the list at that letter |
| `Tags` | the content of the "Most used tags" block (under its heading) | `tags` ({href, name, meta}[]), `index` ([letter, items][]), `base` |
| `Tabs` | the crate tab bar (not the vertical menu) | `tabs` (CrateData.tabs), `tab` (current id); keep `data-crate-tabs`, `data-tab-link`, `aria-current`/`data-current`, `data-tab-count`, and on the README tab the anchor ids (`t.anchor`) |
| `CrateHead` | the crate title block in the header (breadcrumb, h1 C2, description, version meta) | `data` (CrateData) |
| `Facts` | the facts card, at each place | `crate`, `r`, `tagPages`, `layout` (top/right), `at` (grid/top/bottom/aside) |
| `People` | the People panel of the README tab's rail (`crate.people: rail`), with the Dependencies / Used by links | `data` (CrateData) |
| `Install` | the install block, at each place (C3) | `name`, `variant`, `executables`, `at` (top/aside/header) |
| `ListIndex` | the A–Z index of the crates list | `letters` ({key, label, n}[]: a–z and `0-9`, counts of the full list), `position` (config.ts's top/right; the lab switches it live: style from `html[data-l-list-az-index]`); keep `data-az-index`, each `button[data-az]` (+ `data-az-label`) and its `[data-az-count]`, driven by parts/ListIndexScript.astro |

### Family texts (labels)

The headings, the small texts beside them and the foot notes of the home blocks are labels (`labels.ts`: keys and default texts, e.g.
`mostUsedTags.title` "Most used tags", `latestUpdates.note` ""). A family overrides any of them in `alire/<NN-slug>/labels.json`
(`{ "mostUsedTags.title": "Tags by crate count", "latestUpdates.note": "Latest releases, newest first." }`; an unknown key stops the build; "" hides
a note). `parts/Label.astro` renders them: production the configured family's text, the lab every family's text switched with the skin.

A6 ("All tags", contract: exactly one visible link whose accessible name AND visible text are exactly "All tags", WCAG 2.5.3): the tags
block's head link (`mostUsedTags.more`) carries it when its text is exactly "All tags" and the hero has no generic tags line
(`home.heroTags: none`, or the family has its own `HeroMain`); a family text such as "Browse all tags" stays on that link, without A6. The
hero carries it otherwise: the generic chips / sentence line, the fallback line `.dz-a6-fallback` (heroTags none), or, in a family
`HeroMain` whose tags link text is not "All tags", the family's own visible "All tags" link with `data-req="A6"`.

### Lists

`parts/ListBlock.astro` items: `{ href, name, version?, versionHref?, meta?, demo? }`; the version is a small muted mono link apart from the
name (`.dz-ver`), the list takes an optional foot `note` (`.dz-note.dz-list-note`). New crates and Latest updates pass their version.

Not a slot: one card of the crates list. Its row is the socle's (`components/crates/CrateCard.astro`, and the same row built by the search
island, `CrateSearch.svelte` `makeRow`, which must stay identical); a family restyles it in CSS (`.crate-rows > li`, `html[data-skin]`).

## Make a choice the production look

Paste the exported object into `config.ts`, then `node src/themes/20-daisy/bake.mjs` (writes `baked.css`). Pages render only the chosen
variants; the Shell writes the layout attributes; no script.

## Files

`family-slots.ts` + `parts/FamilySlot.astro` (family components) · `pages/CratesIndex.astro` (the crates list + A–Z index) ·
`themes.ts` (registry: built-ins + the Alire families) · `alire/NN-family.ts` + `.css` (one Alire family: its light and dark themes,
its signature effects under `html[data-skin]`) · `presets/NN-family.json` (the family's reference look: theme + layout, listed in the lab)
· `theme-css.ts` (theme → CSS) · `layout.ts` (options) · `config.ts` (production) · `tokens.css` (daisyUI plugin, socle tokens mapped on
daisy variables) · `layout.css` · `pages/` (Shell, Home, crate tabs) · `parts/` · `lab/` (panel, boot script) · `check-themes.mts`
(keys, pairs and AA contrast of the Alire themes).

## One family site

`ALIRE_THEME=20-daisy ALIRE_FAMILY=<NN-slug> npm run build` builds the production site of one family (default `05-brutalisme`); `npm run
build:families` builds the eight, one after another, and checks each (`scripts/build-families.mjs`). The details, and the checks, are in
`docs/themes.md`, "Building one family site (theme 20-daisy)". In short:

- `config.ts` holds the base layout and the default family's choice; `presets/<NN-slug>.json` (theme and layout keys) is each family's.
  `configFor(family)` merges them; the family is the constant `__ALIRE_FAMILY__` (astro.config.mjs), so the lab's browser bundle does not read
  the environment.
- `baked.css` is the committed default family's colours; no build writes it. The default build checks it is current. A family build generates its
  colours (`bakedCss(family)`) into `node_modules/.alire-theme-20/` and `./baked.css` resolves there for that build (a `resolve.alias`).
  `node src/themes/20-daisy/bake.mjs` rewrites the committed file (default family only).
- The lab is compiled in only with `ALIRE_LAB=1`: without it, `lab/LabMount.astro` is an empty module and nothing of `lab/` reaches `dist/`.
