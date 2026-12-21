// Theme 20 · daisyUI lab: the texts of the home page's blocks (headings, the small text beside them, the foot notes) that a family may
// change without a slot (lot S3-10). Defaults below; a family overrides any of them in `alire/<NN-slug>/labels.json` ({ "key": "text" },
// keys of LABELS only, "" hides a note), read by family-slots.ts and rendered by parts/Label.astro (production: the configured family's
// text; lab: every family's text, switched live with the skin).
export const LABELS = {
  'hero.tagsChips': 'Popular:',
  'hero.tagsSentence': 'Most used tags:',
  'hero.mostUsed': 'Most used crates',
  'hero.latest': 'Latest releases',
  'hero.tags': 'Browse by tag',
  'hero.monthly': 'Releases per month',
  'stats.title': 'The index in numbers',
  'mostUsedCrates.title': 'Most used crates',
  'mostUsedCrates.meta': 'direct dependents',
  'mostUsedCrates.note': '',
  'newCrates.title': 'New crates',
  'newCrates.meta': 'first release',
  'newCrates.note': '',
  'latestUpdates.title': 'Latest updates',
  'latestUpdates.meta': 'new releases',
  'latestUpdates.note': '',
  'mostUsedTags.title': 'Most used tags',
  // the head link's text (the page adds an aria-hidden arrow) while the hero has a tags line; with home.heroTags none that link is the
  // A6 link and reads exactly "All tags" (contract: accessible name /^All tags$/), whatever this label says
  'mostUsedTags.more': 'All tags',
  'mostUsedTags.note': '',
  'letters.title': 'Crates by first letter',
  'perYear.title': 'Releases added per year',
} as const;
export type LabelKey = keyof typeof LABELS;
