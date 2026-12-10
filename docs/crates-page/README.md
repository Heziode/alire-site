# One crates page (U2b)

`/crates.html` is the crate list and the search. `/search.html?q=…` redirects to it and keeps the query.

## Why one list of all crates stays fast

Measured on this build (870 crates, Chromium, desktop, local server):

| | value |
|---|---|
| `dist/crates.html` | 251 362 bytes raw, 32 470 bytes gzip (the old list page was 249 122) |
| DOM elements without JS (the static A-Z list) | 3 578 (870 rows) |
| DOM elements after the island renders | 9 707 (870 rows, about 11 elements per row) |
| DOMContentLoaded / load | 39 ms / 40 ms |
| typing `hal` until the list has narrowed | 33 ms |

What keeps it cheap:

1. **No JS needed for the first paint.** Astro renders the whole list at build time (`StaticList.astro`), so the page is complete and fast on any device and
   without JavaScript. One static row is small: a name link and, when there is one, the description.
2. **The island replaces it, it does not stack on it.** After the search index has loaded, `CrateSearch.svelte` renders the rows itself and then removes the static
   list, so the DOM never holds both for long. The swap keeps the reader's place: focus on a static link moves to the same crate in the island list (or to the results
   region), and the page is scrolled so that crate stays where it was.
3. **Rows are skipped by the browser until they are near the viewport.** Each row has `content-visibility: auto` and `contain-intrinsic-size: auto 6.5rem`;
   style, layout and paint of the off-screen rows are not done, and the scrollbar stays stable. (Side effect: `innerText` of an off-screen row is empty;
   tests read `textContent`. Find-in-page and selection still work.)
4. **Keyed `{#each}` by crate name.** Typing a filter removes and adds only the rows that changed; the search itself is the prebuilt MiniSearch index
   (nothing is indexed in the browser).
5. **No pagination to maintain.** One URL, one list, no `?page=`: an old `?page=N` is ignored and `crates/page-N.html` stubs redirect here.

Budget guarded by `tests/e2e/crates-one-page.spec.ts` (rows use `content-visibility`, the static list is removed, fewer than 20 elements per row).

## Screenshots

| | before (c765c6d) | after |
|---|---|---|
| list, 1280 px | `before-list-1280.png` (the separate crate list) | `after-list-1280.png` |
| search `#spark #embedded`, 1280 px | `before-search-spark-1280.png` (paginated search page) | `after-spark-1280.png` |
| same, 390 px | `before-search-390.png` | `after-spark-390.png` (filters closed above the results, first result on the first screen) |
| empty result, 1280 px | `before-search-empty-1280.png` | `after-empty-1280.png` |
| empty result, 390 px | | `after-empty-390.png` |
