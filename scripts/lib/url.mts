// One gate for every manifest-supplied URL that may become an <a href> (SPEC-DIGEST §6, §9).
// Raw values stay in the data; consumers that render a link must use the *_href companions.

/**
 * Returns an openable absolute http(s) URL, or null. Accepts: http/https, a bare host ("adabots.net"
 * -> https), and VCS-prefixed URLs ("git+https://..." -> https, trailing ".git" dropped as for `repository`).
 * Everything else (javascript:, data:, ftp:, whitespace/control chars, relative paths) -> null.
 */
export function safeUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw === '' || /[\s\u0000-\u001f\u007f<>"'`\\]/.test(raw)) return null;
  const s = raw.replace(/^(?:git|hg|svn)\+/i, '');
  let candidate: string;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    if (!/^https?:\/\//i.test(s)) return null;
    candidate = s;
  } else if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#].*)?$/i.test(s)) {
    candidate = `https://${s}`;
  } else return null;
  try {
    const u = new URL(candidate);
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname) return null;
  } catch { return null; }
  return candidate.replace(/\.git(?=$|[?#])/, '');
}
