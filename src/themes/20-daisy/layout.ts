// Theme 20 · daisyUI lab: the layout options of the theme (global frame, home page, crate pages, crates list). Each option is an attribute of <html>
// (`data-l-<key>`, the dots become dashes): the static CSS of layout.css reads it, and a component variant is rendered only when its value is
// chosen (`show()`), except in the lab where every variant is rendered and hidden by CSS until it is chosen (so the lab switches live).
// In production (no lab) the Shell writes the attributes of config.ts and the pages render the chosen variant only: no script, no cost.

export interface Opt { value: string; label: string }
export interface LayoutOption { key: string; label: string; group: 'global' | 'home' | 'crate' | 'list'; options: Opt[]; help?: string }

const o = (value: string, label = value): Opt => ({ value, label });

export const LAYOUT_OPTIONS: LayoutOption[] = [
  // ---- global frame ----
  { key: 'brand', group: 'global', label: 'Brand (header)', help: 'Each family styles .dz-brand-text / .dz-brand-mark in its CSS.', options: [o('svg', 'Socle wordmark (SVG)'), o('text', '“alire” in the heading font'), o('mark', 'Letter mark + “alire”')] },
  { key: 'width', group: 'global', label: 'Page width', options: [o('narrow', 'Narrow (64rem)'), o('default', 'Default (72rem)'), o('wide', 'Wide (84rem)'), o('full', 'Full width')] },
  { key: 'navPhone', group: 'global', label: 'Menu on a phone', options: [o('wrap', 'Wraps to rows'), o('scroll', 'One scrolling row')] },
  { key: 'navbar', group: 'global', label: 'Navbar', options: [o('plain', 'Plain'), o('bordered', 'Bordered'), o('neutral', 'Neutral band'), o('primary', 'Primary band'), o('floating', 'Floating card')] },
  { key: 'density', group: 'global', label: 'Density', options: [o('compact', 'Compact'), o('normal', 'Normal'), o('comfy', 'Comfortable')] },
  { key: 'cards', group: 'global', label: 'Cards and panels', options: [o('border', 'Bordered'), o('dash', 'Dashed'), o('shadow', 'Shadow'), o('fill', 'Filled (base-200)'), o('flat', 'Flat (no frame)')] },
  { key: 'footer', group: 'global', label: 'Footer', options: [o('simple', 'Ruled line'), o('neutral', 'Neutral band')] },
  // ---- home ----
  { key: 'home.hero', group: 'home', label: 'Hero layout', options: [o('centered', 'Centered'), o('split', 'Split: text left'), o('split-reverse', 'Split: text right'), o('banner', 'Full-bleed banner'), o('compact', 'Compact (search bar only)')] },
  { key: 'home.heroAside', group: 'home', label: 'Hero component', help: 'What sits beside the title (split) or under the search (centered, banner).', options: [o('quickstart', 'Start a project (steps)'), o('terminal', 'Terminal (mockup-code)'), o('stats', 'Index figures (stats)'), o('mostUsed', 'Most used crates'), o('latest', 'Latest releases (timeline)'), o('tags', 'Tag cloud'), o('window', 'Install window (mockup-window)'), o('monthly', 'Releases per month (dot plate)'), o('none', 'Nothing')] },
  { key: 'home.searchLabel', group: 'home', label: 'Search label', options: [o('off', 'Hidden'), o('on', 'Visible above the field')] },
  { key: 'home.heroTags', group: 'home', label: 'Tags under the search', options: [o('chips', 'Chips'), o('sentence', '“Most used tags: …”'), o('none', 'None')] },
  { key: 'home.heroBleed', group: 'home', label: 'Hero band width', help: 'Full bleed: the hero background spans the window and touches the navbar; the content keeps the page width.', options: [o('off', 'Page width'), o('on', 'Full bleed')] },
  { key: 'home.heroBg', group: 'home', label: 'Hero background', options: [o('none', 'None'), o('base', 'Base-200'), o('neutral', 'Neutral'), o('primary', 'Primary'), o('gradient', 'Gradient'), o('pattern', 'Dot pattern')] },
  { key: 'home.title', group: 'home', label: 'Hero title', options: [o('tagline', '“Ada and SPARK crate registry”'), o('registry', '“The registry of Ada and SPARK crates”'), o('wordmark', '“alire”'), o('brand', '“Alire”'), o('question', '“Find an Ada or SPARK library”')] },
  { key: 'home.stats', group: 'home', label: 'Figures block style', options: [o('stats', 'daisy stats'), o('tiles', 'Tiles (cards)'), o('inline', 'One line'), o('radial', 'Radial progress')] },
  { key: 'home.figureArrows', group: 'home', label: 'Arrows on figure labels', options: [o('on', 'crates →'), o('off', 'crates')] },
  { key: 'home.statsHead', group: 'home', label: 'Figures heading', options: [o('hidden', 'Hidden'), o('title', '“The index in numbers”'), o('title-note', 'Title + as-of note')] },
  { key: 'home.tags', group: 'home', label: 'Most used tags block', options: [o('list', 'As the other lists'), o('chips', 'Chips with counts'), o('index', 'A–Z index (48 tags)')] },
  { key: 'home.columns', group: 'home', label: 'Grid columns', options: [o('1'), o('2'), o('3')] },
  { key: 'home.pairRatio', group: 'home', label: 'First pair of blocks', help: 'With 2 columns: the widths of the first two half-width blocks side by side (the other rows stay equal).', options: [o('equal', 'Equal'), o('7-5', '7 / 5'), o('5-7', '5 / 7')] },
  { key: 'home.lists', group: 'home', label: 'List style', options: [o('rows', 'Ruled rows'), o('list', 'daisy list'), o('table', 'Table'), o('chips', 'Chips')] },
  // ---- crate ----
  { key: 'crate.cols', group: 'crate', label: 'Columns', help: 'The “Vertical menu” tabs add a column on the left.', options: [o('2', 'Two: content + aside right'), o('1', 'One column (aside first)'), o('1-end', 'One column (aside last)'), o('2-left', 'Two: aside left')] },
  { key: 'crate.mobile', group: 'crate', label: 'Phone order', help: 'Below 64rem, whatever the columns.', options: [o('aside-first', 'Install and facts first'), o('main-first', 'Tabs and README first'), o('split', 'Install and facts first, the rest of the aside last (in the markup)')] },
  { key: 'crate.facts', group: 'crate', label: 'Facts placement', options: [o('aside', 'In the aside'), o('top', 'Band above the tabs'), o('grid', 'Ruled grid above the tabs'), o('bottom', 'After the content')] },
  { key: 'crate.installAt', group: 'crate', label: 'Install placement', options: [o('aside', 'In the aside'), o('top', 'Full width under the header'), o('header', 'Beside the title (half width)')] },
  { key: 'crate.header', group: 'crate', label: 'Header', options: [o('plain', 'Plain'), o('split', 'Title + version box'), o('hero', 'Banner (base-200)'), o('primary', 'Banner (primary)')] },
  { key: 'crate.headBleed', group: 'crate', label: 'Header band width', help: 'Full bleed: the header background (Banner styles) spans the window and touches the navbar.', options: [o('off', 'Page width'), o('on', 'Full bleed')] },
  { key: 'crate.tabs', group: 'crate', label: 'Tabs', options: [o('border', 'tabs-border'), o('lift', 'tabs-lift'), o('box', 'tabs-box'), o('pills', 'Pills (join)'), o('menu', 'Vertical menu (own column)')] },
  { key: 'crate.tabsJoin', group: 'crate', label: 'Tabs joined to the panel', help: 'No gap between the tab bar and the card under it; the current tab opens into it.', options: [o('off', 'Gap'), o('on', 'Joined')] },
  { key: 'crate.people', group: 'crate', label: 'People', help: 'Rail: on the README tab, a People panel and the Dependencies / Used by links in the aside, and the facts without People.', options: [o('facts', 'In the facts'), o('rail', 'Panel in the rail')] },
  { key: 'crate.tags', group: 'crate', label: 'Tags', help: 'Rail: on the README tab, the tags in a panel at the head of the rail (after the content on a phone), and the facts without their tags.', options: [o('facts', 'In the facts'), o('rail', 'Panel in the rail')] },
  { key: 'crate.railTabs', group: 'crate', label: 'Aside on tabs', help: 'README only: the aside (install, facts, rail) shows on the README tab; every other tab (Versions, Dependencies, Dependents, Builds, Licenses, Code) is full width. An install block placed in the aside moves to the top of the other tabs (C3 kept). Facts: on every other tab the aside keeps only the install block and the facts card (no People, relations or earlier versions).', options: [o('all', 'Every tab'), o('readme', 'README tab only'), o('facts', 'Install + facts on other tabs')] },
  { key: 'crate.install', group: 'crate', label: 'Install block', options: [o('mockup', 'Terminal (mockup-code)'), o('card', 'Socle card'), o('band', 'Ruled band (rows + Copy)'), o('alert', 'Alert')] },
  { key: 'crate.aside', group: 'crate', label: 'Aside width', options: [o('normal', 'Normal (22rem)'), o('narrow', 'Narrow (18rem)'), o('wide', 'Wide (26rem)')] },
  { key: 'crate.sticky', group: 'crate', label: 'Sticky aside', options: [o('on', 'Sticky'), o('off', 'Scrolls')] },
  { key: 'crate.readme', group: 'crate', label: 'README', options: [o('card', 'In a card'), o('bare', 'Bare')] },
  // ---- crates list (/crates.html) ----
  { key: 'list.cardCols', group: 'list', label: 'Card columns', help: 'Cards view only (the table view is unchanged). Auto: as many ~18rem columns as fit.', options: [o('auto', 'Auto'), o('1'), o('2'), o('3')] },
  { key: 'list.azIndex', group: 'list', label: 'A–Z index', help: 'Letters that jump to the first visible crate starting with each; follows the scroll.', options: [o('off', 'None'), o('top', 'Strip above the results'), o('right', 'Rail on the right')] },
];

/** The blocks of the home page after the hero, in any order, each on or off and normal or full width. */
export const HOME_SECTIONS = [
  { id: 'stats', label: 'Index figures' },
  { id: 'quickstart', label: 'Start a project' },
  { id: 'mostUsedCrates', label: 'Most used crates' },
  { id: 'newCrates', label: 'New crates' },
  { id: 'latestUpdates', label: 'Latest updates' },
  { id: 'mostUsedTags', label: 'Most used tags' },
  { id: 'perYear', label: 'Releases per year' },
  { id: 'collections', label: 'Collections' },
  { id: 'letters', label: 'Crates by first letter (A–Z)' },
] as const;
export type SectionId = (typeof HOME_SECTIONS)[number]['id'];
export interface SectionState { id: SectionId; on: boolean; full: boolean }

export interface LayoutConfig {
  values: Record<string, string>;
  sections: SectionState[];
}

/** `data-l-home-hero` for `home.hero`, `data-l-home-hero-bg` for `home.heroBg` (HTML attribute names are lower case). */
export const attrName = (key: string) => `data-l-${key.replace(/\./g, '-').replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

/** The value of an option in a config (its first value when unset). */
export const valueOf = (cfg: LayoutConfig, key: string) =>
  cfg.values[key] ?? LAYOUT_OPTIONS.find((x) => x.key === key)!.options[0].value;

/** The <html> attributes of a layout: one per option, plus the hidden and full-width sections (lists). */
export function layoutAttrs(cfg: LayoutConfig): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const opt of LAYOUT_OPTIONS) attrs[attrName(opt.key)] = valueOf(cfg, opt.key);
  attrs['data-l-hide'] = cfg.sections.filter((s) => !s.on).map((s) => s.id).join(' ');
  attrs['data-l-full'] = cfg.sections.filter((s) => s.full).map((s) => s.id).join(' ');
  return attrs;
}

/** CSS that hides every variant (`data-v="key:value"`) whose value is not chosen, and the home sections that are off. Lab only: in
 * production the pages render the chosen variant alone. An element may list several values of one key (`data-v="k:a k:b"`): the rule
 * for it is generated from the exact list (`variantRule`). */
export function labVariantCss(extra: string[] = []): string {
  const rules: string[] = [];
  for (const opt of LAYOUT_OPTIONS) {
    for (const { value } of opt.options) rules.push(variantRule(opt.key, [value]));
  }
  for (const spec of extra) {
    const [key, list] = spec.split(':');
    rules.push(variantRule(key, list.split('|')));
  }
  for (const s of HOME_SECTIONS) rules.push(`html[data-l-hide~="${s.id}"] [data-sec="${s.id}"]{display:none!important}`);
  return rules.join('\n');
}

/** `data-v` value of a variant shown for any of `values` of `key`. */
export const variantAttr = (key: string, values: string[]) => (values.length === 1 ? `${key}:${values[0]}` : `${key}:${values.join('|')}`);

function variantRule(key: string, values: string[]): string {
  const not = values.map((v) => `:not([${attrName(key)}="${v}"])`).join('');
  return `html${not} [data-v="${variantAttr(key, values)}"]{display:none!important}`;
}
