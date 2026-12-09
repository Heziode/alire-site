// Links to another origin (owner feedback 2026-12-09 #2): every one opens in a new tab, passes neither the opener nor the referrer,
// is never vouched for (nofollow), and says it opens a new tab to assistive technology (a visually hidden hint). ONE definition, used by
// the template component (src/components/ExternalLink.astro) and by the README / long-description renderer (src/lib/markdown.ts).

/** rel of a link the site itself writes (GitHub, the alr releases, ...). */
export const EXTERNAL_REL = 'noopener noreferrer nofollow';
/** rel of a link whose URL comes from an author (manifest, README): the same tokens plus `ugc` (user-generated content). */
export const USER_REL_TOKENS: readonly string[] = ['nofollow', 'ugc', 'noopener', 'noreferrer'];
export const USER_REL = USER_REL_TOKENS.join(' ');
/** Text of the visually hidden hint appended to the link's content (leading space: it follows the visible label). */
export const NEW_TAB_HINT = ' (opens in a new tab)';
/** Marker attribute of the hint element, so text extractors (src/lib/sections.ts) can leave it out. */
export const NEW_TAB_HINT_ATTR = 'data-new-tab-hint';

/** An absolute http(s) URL: the only hrefs that get the new-tab treatment (in-page #fragments, relative site paths and mailto: do not). */
export const isExternalHref = (href: string): boolean => /^https?:\/\//i.test(href);
