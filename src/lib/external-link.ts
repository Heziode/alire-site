// Links to another origin (owner feedback 2026-12-09 #2): every one opens in a new tab, passes neither the opener nor the referrer,
// is never vouched for (nofollow), and says it opens a new tab to assistive technology (a visually hidden hint). ONE definition, used by
// the template component (src/components/ExternalLink.astro) and by the README / long-description renderer (src/lib/markdown.ts).
import { siteBase } from './badges.ts';

/** rel of a link the site itself writes (GitHub, the alr releases, ...). */
export const EXTERNAL_REL = 'noopener noreferrer nofollow';
/** rel of a link whose URL comes from an author (manifest, README): the same tokens plus `ugc` (user-generated content). */
export const USER_REL_TOKENS: readonly string[] = ['nofollow', 'ugc', 'noopener', 'noreferrer'];
export const USER_REL = USER_REL_TOKENS.join(' ');
/** Text of the visually hidden hint appended to the link's content (leading space: it follows the visible label). */
export const NEW_TAB_HINT = ' (opens in a new tab)';
/** Marker attribute of the hint element, so text extractors (src/lib/sections.ts) can leave it out. */
export const NEW_TAB_HINT_ATTR = 'data-new-tab-hint';

/**
 * A link to ANOTHER origin gets the new-tab treatment: an absolute http(s) URL or a protocol-relative one (//host/...), unless its origin
 * is `siteOrigin` (the site's own origin, from SITE_URL: a README link to the registry itself stays in the tab). In-page #fragments,
 * relative site paths and mailto: are internal. A URL that does not parse counts as external (the conservative side).
 */
export const isExternalHref = (href: string, siteOrigin: string | null = null): boolean => {
  if (!/^(https?:)?\/\//i.test(href)) return false;
  if (siteOrigin === null) return true;
  try {
    return new URL(href, siteOrigin).origin !== siteOrigin;
  } catch {
    return true;
  }
};

/** The site's own origin from SITE_URL (pass process.env.SITE_URL; validated by siteBase, src/lib/badges.ts), null when unset: the ONE
 * source of isExternalHref's `siteOrigin` for ExternalLink.astro and markdown.ts. */
export const siteOrigin = (raw: string | undefined): string | null => {
  const base = siteBase(raw);
  return base === null ? null : new URL(base).origin;
};
