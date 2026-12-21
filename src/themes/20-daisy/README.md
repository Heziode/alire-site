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
  columns of the cards view, A–Z index (strip above the results or rail on their right).
- **Export**: config.ts object, page CSS, `@plugin "daisyui/theme"` blocks, share link (`#dzlab=`), import, named presets, reset.
- Shortcuts outside a field: `` ` `` panel · `[` `]` previous/next theme · `m` light/dark · `x` swap A/B · `r` random.
- URL: `?dzpreset=07-retro&dzmode=dark`, `?dztheme=<name>`, `?dzset=home.heroBleed:on,list.azIndex:top` (options on top).
- The panel keeps one look (daisyUI light, system font) whatever the page theme: it lives in a shadow root (lab/LabMount.astro).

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
| `HeroAside` | the hero component (beside or under the title) | `data` (HomeData), `figures`, `tiles` (FigureTile[]), `base` |
| `Stats` | the index figures, inside the A4 region | `tiles`, `figures`, `base` |
| `PerYear` | the "Releases added per year" block | `years` ({year, n}[]), `max`, `total`, `asOf` |
| `Letters` | the "Crates by first letter" block | `letters` ({l, n}[], a–z), `total`, `base` |
| `Tags` | the content of the "Most used tags" block (under its heading) | `tags` ({href, name, meta}[]), `index` ([letter, items][]), `base` |
| `Tabs` | the crate tab bar (not the vertical menu) | `tabs` (CrateData.tabs), `tab` (current id); keep `data-crate-tabs`, `data-tab-link`, `aria-current`/`data-current`, `data-tab-count`, and on the README tab the anchor ids (`t.anchor`) |
| `CrateHead` | the crate title block in the header (breadcrumb, h1 C2, description, version meta) | `data` (CrateData) |
| `Facts` | the facts card, at each place | `crate`, `r`, `tagPages`, `layout` (top/right), `at` (grid/top/bottom/aside) |
| `Install` | the install block, at each place (C3) | `name`, `variant`, `executables`, `at` (top/aside/header) |
| `ListIndex` | the A–Z index of the crates list | `letters` ({key, label, n}[]: a–z and `0-9`, counts of the full list), `position` (config.ts's top/right; the lab switches it live: style from `html[data-l-list-az-index]`); keep `data-az-index`, each `button[data-az]` (+ `data-az-label`) and its `[data-az-count]`, driven by parts/ListIndexScript.astro |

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
