// The README files of the data step (src/generated/readme/<crate>.json), loaded lazily: for pinnedReadme() (./readme.ts).
// A module of its own because its compiled code IS the list of files, which changes whenever a crate gains or loses a README:
// src/integrations/incremental-data.mjs marks it as content data like src/generated/*.json, so that list does not re-render
// every crate and release page (D-J44); the pages put the entry they read in their cacheKey. Nothing else belongs here: this module
// is in no hash, so logic or imports added to it would change pages silently (tests/unit/incremental-data.test.mts pins it).
export const README_DIR = '../generated/readme/';
export const readmeFiles = import.meta.glob('../generated/readme/*.json', { import: 'default' });
