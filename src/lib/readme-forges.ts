// Which README images may be displayed from where (D-J28). One list, read by the renderer (src/lib/markdown.ts), by the CSP
// (scripts/write-headers.mjs) and by the third-party lint (tools/check-third-party.mjs), so the three can never disagree.

/**
 * Hosts an absolute README image may be loaded from: these exact hostnames only. `a.fsdn.com` (D-J39) is SourceForge's own CDN for project
 * screenshots (gwindows links its pictures there); exactly that host, no other fsdn.com subdomain.
 */
export const IMAGE_HOSTS: readonly string[] = ['github.com', 'gitlab.com', 'codeberg.org', 'sourceforge.net', 'sourceforge.io', 'a.fsdn.com'];
/**
 * Parent domains whose SUBDOMAINS are accepted too (azip.sourceforge.io). A CSP host-source without a wildcard does not match
 * subdomains, so exactly these appear as `https://*.<domain>` in img-src: the list is the minimal expansion that lets a project
 * page on SourceForge show its pictures.
 */
export const IMAGE_SUBDOMAIN_OF: readonly string[] = ['sourceforge.io'];
/**
 * Hosts that only the CSP names: `https://github.com/<o>/<r>/raw/<sha>/<path>` (the form relative images are rewritten to) answers
 * 302 to raw.githubusercontent.com, and a CSP applies to every hop of a redirect. An author's own absolute raw.githubusercontent.com
 * image is NOT allowed (isImageHostAllowed): it stays a link.
 */
export const IMAGE_REDIRECT_HOSTS: readonly string[] = ['raw.githubusercontent.com'];

/**
 * D-J37: the host of the crate page's own badge <img> (the shields.io endpoint badge of src/lib/badges.ts, exact shape isBadgeImageSrc).
 * Since owner feedback 2026-12-09 #3 it is also a README badge host (README_BADGE_HOSTS): one CSP entry serves both.
 */
export const BADGE_IMAGE_HOST = 'img.shields.io';
/** The exact shape of the badge <img src>: https://img.shields.io/endpoint?url=<percent-encoded absolute badge URL>, nothing else. */
export const isBadgeImageSrc = (src: string): boolean => /^https:\/\/img\.shields\.io\/endpoint\?url=[A-Za-z0-9%._~!*'()-]+$/.test(src);

/**
 * Owner feedback 2026-12-09 #3: README badges (build status, SPARK, licence, docs...) are shown as images, not turned into links. These exact
 * hosts are the badge services READMEs of the index use (survey of the README cache: img.shields.io ~80 % of absolute images, then
 * readthedocs.org, badges.gitter.im, api.reuse.software, codecov.io, badgen.net); GitHub Actions badges are on github.com already. The
 * images are loaded from the service, like the forge images (lazy, no referrer) and NOT copied into the site: a badge is live status by
 * design, and an SVG served from this origin would be a same-origin document if opened directly. Exact hostnames, https only.
 */
export const README_BADGE_HOSTS: readonly string[] = [BADGE_IMAGE_HOST, 'badgen.net', 'badges.gitter.im', 'api.reuse.software', 'codecov.io', 'readthedocs.org'];

/** The img-src list of the CSP (everything after `'self' data:`), in a fixed order. */
export const imgSrcHosts = (): string[] => [
  ...IMAGE_HOSTS.map((h) => `https://${h}`),
  ...IMAGE_SUBDOMAIN_OF.map((h) => `https://*.${h}`),
  ...IMAGE_REDIRECT_HOSTS.map((h) => `https://${h}`),
  ...README_BADGE_HOSTS.map((h) => `https://${h}`),
];

/** A hostname (as URL#hostname gives it: lower case, no port) an absolute README / long-description image may be loaded from. */
export function isImageHostAllowed(hostname: string): boolean {
  return IMAGE_HOSTS.includes(hostname) || README_BADGE_HOSTS.includes(hostname) || IMAGE_SUBDOMAIN_OF.some((d) => hostname.endsWith(`.${d}`) && hostname.length > d.length + 1);
}

/**
 * Prefix (ending with "/") under which a relative image of a repository is the RAW file at the pinned commit, or null when the forge
 * has no raw-file URL we can build from owner/repo/commit (SourceForge: the image then stays a link). `owner` / `repo` / `commit`
 * are already validated by the caller (scripts/lib/readme.mts parseRepository, COMMIT).
 */
export function rawImageBase(host: string, owner: string, repo: string, commit: string): string | null {
  switch (host) {
    case 'github.com': return `https://github.com/${owner}/${repo}/raw/${commit}/`;
    case 'gitlab.com': return `https://gitlab.com/${owner}/${repo}/-/raw/${commit}/`;
    case 'codeberg.org': return `https://codeberg.org/${owner}/${repo}/raw/commit/${commit}/`;
    default: return null;
  }
}
