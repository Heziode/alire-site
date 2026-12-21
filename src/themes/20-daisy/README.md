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
  aside width, sticky aside, README card or bare.
- **Export**: config.ts object, page CSS, `@plugin "daisyui/theme"` blocks, share link (`#dzlab=`), import, named presets, reset.
- Shortcuts outside a field: `` ` `` panel · `[` `]` previous/next theme · `m` light/dark · `x` swap A/B · `r` random.

## Make a choice the production look

Paste the exported object into `config.ts`, then `node src/themes/20-daisy/bake.mjs` (writes `baked.css`). Pages render only the chosen
variants; the Shell writes the layout attributes; no script.

## Files

`themes.ts` (registry: built-ins + the Alire families) · `alire/NN-family.ts` + `.css` (one Alire family: its light and dark themes,
its signature effects under `html[data-skin]`) · `presets/NN-family.json` (the family's reference look: theme + layout, listed in the lab)
· `theme-css.ts` (theme → CSS) · `layout.ts` (options) · `config.ts` (production) · `tokens.css` (daisyUI plugin, socle tokens mapped on
daisy variables) · `layout.css` · `pages/` (Shell, Home, crate tabs) · `parts/` · `lab/` (panel, boot script) · `check-themes.mts`
(keys, pairs and AA contrast of the Alire themes).
