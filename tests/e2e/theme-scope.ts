// Lot B5-6: which e2e specs test the socle's DOM of which page. A theme that provides its own template for a page (src/themes/<id>/pages/
// <Page>.astro, src/lib/theme-pages.ts) does not have the socle's DOM on that page: the specs bound to that page are then NOT run for that
// theme (playwright.config.ts, `testIgnore`). This is the one mechanism for it: a table, not a skip per test. A spec with an empty list
// tests the same thing on every theme (the contract, the oracle, the licence checks, the escapes) and always runs.
// The table is checked by tests/unit/theme-scope.test.mts: every spec file of tests/e2e must have a row, and every page name must be valid.
// Under 00-base nothing is replaced, so the whole suite runs as before.
//
// Reading the table: a spec listed with pages is "socle seulement" (its assertions are about the socle markup of those pages); a spec
// with no page is "tous thèmes". Pages: Home, Crate (README tab), CrateVersions, CrateDependencies, CrateDependents, CrateBuilds, CrateLicenses,
// CrateCode, Release, CratesIndex, Tags, Tag, NotFound, Explore, ExploreIndex (the same names as PAGE_NAMES in src/lib/theme-pages.ts).

export const SPEC_PAGES: Record<string, readonly string[]> = {
  'a11y.spec.ts': ['Home', 'Crate', 'CrateVersions', 'CrateDependencies', 'CrateDependents', 'CratesIndex', 'Tags'],
  'aria.spec.ts': ['Home', 'Crate', 'CrateBuilds'],
  'autocomplete.spec.ts': ['Crate', 'CratesIndex', 'Tags'],
  'b7-pages.spec.ts': ['Crate', 'CrateVersions', 'CrateBuilds', 'CratesIndex'], // B7: the socle's list page, sub-pages, copy button, alr download
  'code-browser.spec.ts': ['Crate', 'CrateCode', 'Release'], // F2: the socle's Code page (kit CodeBrowser), its tab and the release links
  'badges.spec.ts': ['Crate'],
  'crate-b1a.spec.ts': ['Crate'],
  'crate-ci.spec.ts': ['Crate', 'CrateBuilds', 'Release'],
  'crate-feedback.spec.ts': ['Crate', 'CrateVersions'],
  'crate-tabs.spec.ts': ['Crate', 'CrateVersions', 'CrateDependencies', 'CrateLicenses'],
  'crates-list.spec.ts': ['Crate', 'CratesIndex', 'Tags'],
  'crates-one-page.spec.ts': ['Crate', 'Release', 'CratesIndex', 'Tags'],
  'crates-page.spec.ts': ['Crate', 'CratesIndex', 'Tags'],
  'lot-m-chips-note.spec.ts': [], // lot M: the chips (tag outlined, login filled) and the header's theme note, the same on every theme (impact: each theme carries the chip rules)
  'crates-table-roles.spec.ts': ['CratesIndex'],
  'crates-dependents-row.spec.ts': ['CratesIndex'],
  'docs.spec.ts': ['CratesIndex'],
  'f1-search.spec.ts': ['Crate', 'CratesIndex'], // lot F1: the socle's list page (query <-> filters, sort, view, coloured terms, suggestions)
  'freshness.spec.ts': ['Crate', 'Release', 'Tags'],
  'guard.spec.ts': [],
  'header-search.spec.ts': ['Crate', 'Release', 'CratesIndex', 'Tags'],
  'history.spec.ts': ['CratesIndex'],
  'home-render.spec.ts': ['Crate', 'CratesIndex'],
  'home.spec.ts': ['Home', 'Crate', 'Release', 'CratesIndex', 'Tags'],
  'install-pending.spec.ts': ['CratesIndex'],
  'keyboard.spec.ts': ['Home', 'Crate', 'CratesIndex'],
  'legacy-pages.spec.ts': ['Crate', 'CrateDependents', 'CratesIndex'],
  'license.spec.ts': ['Crate'],
  'license-tree.spec.ts': ['Crate', 'CrateLicenses', 'Release'], // F3: the socle's Licenses tab, README summary and release section
  'logo.spec.ts': ['Home'],
  'menu-links.spec.ts': [], // B7-7: every menu link answers, build, dev and preview, every theme
  'overflow.spec.ts': ['Crate', 'Release', 'CratesIndex'],
  'polish.spec.ts': ['Home', 'Crate', 'CrateBuilds', 'Release', 'CratesIndex'],
  'readme.spec.ts': ['Crate', 'Release'],
  'relative-dates.spec.ts': ['Home', 'Crate'],
  'release.spec.ts': ['Crate', 'CrateVersions', 'Release'],
  'screenshots.spec.ts': ['Crate', 'CratesIndex'],
  'search-pre-mount.spec.ts': ['Crate', 'CratesIndex', 'Tags'],
  'search-ui.spec.ts': ['CratesIndex'],
  'status.spec.ts': ['Home'],
  'subpath.spec.ts': ['Home', 'CratesIndex'],
  'theme-transversal.spec.ts': [],
  'theme-visual.spec.ts': [], // B6-5: the visual checks of the contract, every theme
  'tags.spec.ts': ['Crate', 'CratesIndex', 'Tags'],
  'theme-b2.spec.ts': ['Home', 'Crate', 'CratesIndex'],
  'theme-b3.spec.ts': ['Home', 'Crate', 'CratesIndex'],
  'theme-contract.spec.ts': [],
  'theme-switch.spec.ts': [], // lot HC: the header's theme menu and its View Transition, every theme (the switch is in the Shell, G6)
  'tombstone.spec.ts': ['Crate', 'CratesIndex'],
  'used-by.spec.ts': ['CrateDependents'],
  'ux-pass.spec.ts': ['Home', 'Crate', 'Release', 'CratesIndex'],
  'via-provides.spec.ts': ['Crate', 'CrateDependents'], // F6: the socle's Via provides section and the "+ N via provides" fact
  'zz-escapes.spec.ts': [],
};

/** The spec files (names, not paths) that a theme replacing these pages does not run. */
export function specsIgnoredFor(replaced: readonly string[]): string[] {
  return Object.entries(SPEC_PAGES)
    .filter(([, pages]) => pages.some((p) => replaced.includes(p)))
    .map(([file]) => file);
}
