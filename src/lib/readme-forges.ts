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
 * D-J37: the one host that is NOT a README image host but may serve the crate page's own badge <img> (the shields.io endpoint badge of
 * src/lib/badges.ts). It is in the CSP and in isBadgeImageSrc only: isImageHostAllowed refuses it, so a README / long-description image
 * from img.shields.io stays a link (D-J28), and tools/check-third-party.mjs accepts it only on the badge element.
 */
export const BADGE_IMAGE_HOST = 'img.shields.io';
/** The exact shape of the badge <img src>: https://img.shields.io/endpoint?url=<percent-encoded absolute badge URL>, nothing else. */
export const isBadgeImageSrc = (src: string): boolean => /^https:\/\/img\.shields\.io\/endpoint\?url=[A-Za-z0-9%._~!*'()-]+$/.test(src);

/** The img-src list of the CSP (everything after `'self' data:`), in a fixed order. */
export const imgSrcHosts = (): string[] => [
  ...IMAGE_HOSTS.map((h) => `https://${h}`),
  ...IMAGE_SUBDOMAIN_OF.map((h) => `https://*.${h}`),
  ...IMAGE_REDIRECT_HOSTS.map((h) => `https://${h}`),
  `https://${BADGE_IMAGE_HOST}`,
];

/** A hostname (as URL#hostname gives it: lower case, no port) an absolute image may be loaded from. */
export function isImageHostAllowed(hostname: string): boolean {
  return IMAGE_HOSTS.includes(hostname) || IMAGE_SUBDOMAIN_OF.some((d) => hostname.endsWith(`.${d}`) && hostname.length > d.length + 1);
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
