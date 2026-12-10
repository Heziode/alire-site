# One crates page (U2b)

`/crates.html` is the crate list and the search. `/search.html?q=…` redirects to it and keeps the query.

## Why one list of all crates stays fast

Measured on this build (870 crates, Chromium, desktop, local server):

| | value |
|---|---|
| `dist/crates.html` | 364 976 bytes raw, 59 778 bytes gzip (full rows with tag and maintainer chips; the old list page was 249 122) |
| DOM elements without JS (the server-rendered list) | 9 529 (870 rows) |
| DOM elements with JS, index loaded | 9 706 (the same 870 rows, plus the filters; about 11 elements per row) |
| DOMContentLoaded / load | 38 ms / 39 ms |
| typing `hal` until the list has narrowed (two frames) | 32–35 ms (5 runs) |

What keeps it cheap, and keeps the reader's place:

1. **No JS needed for the first paint.** Astro renders the whole list at build time (`StaticList.astro`): every crate as a full row (name, version,
   description, `#tag` and `@maintainer` chips), so the page is complete without JavaScript. The rows carry no utility classes: `.crate-rows` in
   `src/styles/global.css` styles them (870 rows of per-row classes tripled the page weight).
2. **ONE list: the island adopts the server rows, it never swaps them.** `CrateSearch.svelte` renders no list. Once the search index has loaded it maps
   the server rows by `data-name` and shows a result set by detaching the rows that do not match and moving only the rows that are out of place (`applyResults`).
   With no query the list already is every crate A–Z, so nothing in the DOM changes when the index arrives: a focused link keeps focus and the scroll position
   stays, by construction, with no timer. Nothing above the list changes size either (the count line says "Loading crates…" at the height of the sort select,
   the Filters disclosure exists from mount). When a query does change the list, a focused row that stays keeps focus (re-focused if a sort moved it);
   a focused row that is filtered out hands focus to the results region, or to the empty state when nothing matches. A crate the index has but a cached HTML
   lacks gets a row built once with the same markup (DOM APIs only, no HTML parsing). The search box follows the same rule: the server renders the
   island's form, whose input hydration adopts, so text, caret and focus given before the island mounts stay; the reader's last edit before the
   mount (flagged `data-dirty` by `assets/theme-init.js`) wins over `?q=`, even an empty one. A static page cannot search, so without JS the form is
   hidden (`theme-init.js` puts `js` on `<html>` before the first paint; `[data-needs-js]` / `[data-no-js]` in `global.css`) and a note says
   "Search needs JavaScript — browse the list below or by tag" (`tests/e2e/search-pre-mount.spec.ts`, which holds the island module back while typing; the home box is adopted the same way).
3. **Rows are skipped by the browser until they are near the viewport.** Each row has `content-visibility: auto` and `contain-intrinsic-size: auto 6.5rem`;
   style, layout and paint of the off-screen rows are not done, and the scrollbar stays stable. (Side effect: `innerText` of an off-screen row is empty;
   tests read `textContent`. Find-in-page and selection still work.)
4. **Rows are moved, not re-created.** Typing a filter detaches and re-inserts existing nodes; the search itself is the prebuilt MiniSearch index
   (nothing is indexed in the browser).
5. **No pagination to maintain.** One URL, one list, no `?page=`: an old `?page=N` is ignored and `crates/page-N.html` stubs redirect here.

Layout: `src/pages/crates/index.astro` holds one grid; the island's root is `display: contents`, so its search box, count line, filters and empty state are
items of that grid next to the server list. From md up the grid gets its filters column when `[data-facets]` exists. The filters are open from md up and a
closed disclosure below it; the width is followed with a `matchMedia` change listener (not sampled once on mount), and from md up the panel cannot be closed.

Budget guarded by `tests/e2e/crates-one-page.spec.ts` (rows use `content-visibility`, one list made of the server rows, fewer than 20 elements per row; focus
and scroll across the index load, checked twice once the network is idle; the mobile-to-desktop resize). `tests/e2e/crates-list.spec.ts` caps the raw HTML at 400 000 bytes.

## Screenshots

| | before (c765c6d) | after |
|---|---|---|
| list, 1280 px | `before-list-1280.png` (the separate crate list) | `after-list-1280.png` |
| search `#spark #embedded`, 1280 px | `before-search-spark-1280.png` (paginated search page) | `after-spark-1280.png` |
| same, 390 px | `before-search-390.png` | `after-spark-390.png` (filters closed above the results, first result on the first screen) |
| empty result, 1280 px | `before-search-empty-1280.png` | `after-empty-1280.png` |
| empty result, 390 px | | `after-empty-390.png` |
