// Relative images of a README (D-J23, increment 4): which repository path a reference means, what bytes are accepted, and where the
// self-hosted copy lives. Pure functions, no I/O. The copy is served from the site's own origin (/readme-assets/<ext>/<sha256>.<ext>):
// a visitor's browser never contacts the forge (G2-D7, tools/check-third-party.mjs).
import { COMMIT, TRUSTED_HOSTS, type Repo } from './readme.mts';

/** Per-image cap, enforced while streaming. */
export const IMAGE_MAX_BYTES = 1024 * 1024;
/** Images fetched and inlined per README; the others stay links. */
export const MAX_IMAGES_PER_README = 20;
/** Decoded pixels above this are refused (a small file that decodes to a huge bitmap). */
export const MAX_PIXELS = 50_000_000;
/** Directory (under the site root) the validated copies are published in. */
export const ASSET_DIR = 'readme-assets';

export type ImageType = 'png' | 'jpeg' | 'gif' | 'webp';
const FILE_EXT: Record<ImageType, string> = { png: 'png', jpeg: 'jpg', gif: 'gif', webp: 'webp' };

/** What a README image ends up as. `inlined` = an <img> of this site; everything else = the current link rendering. */
export type ImageStatus = 'inlined' | 'not_found' | 'too_large' | 'bad_type' | 'bad_path' | 'fetch_failed' | 'too_many' | 'pending';
export const IMAGE_STATUSES: readonly ImageStatus[] = ['inlined', 'not_found', 'too_large', 'bad_type', 'bad_path', 'fetch_failed', 'too_many', 'pending'];

export type ImagePath = { ok: true; path: string } | { ok: false; reason: string };

/**
 * The repository path of a pinned image URL (`url` as produced by pinnedUrl, so already normalized: `..` resolved and refused when it
 * leaves the repository). Refuses a query string or fragment (`a.png?raw=true`, `a.png#x`), an empty / `.` / `..` segment (also
 * percent-encoded), a backslash, a control character, an encoded slash.
 */
export function imagePathOf(url: string, base: string): ImagePath {
  if (!url.startsWith(base)) return { ok: false, reason: 'outside the pinned commit' };
  const rest = url.slice(base.length);
  if (/[?#]/.test(rest)) return { ok: false, reason: 'query string or fragment' };
  const segs: string[] = [];
  for (const raw of rest.split('/')) {
    let s: string;
    try { s = decodeURIComponent(raw); } catch { return { ok: false, reason: 'malformed percent-encoding' }; }
    if (s === '' || s === '.' || s === '..') return { ok: false, reason: 'empty or dot segment' };
    if (/[/\\\u0000-\u001f\u007f]/.test(s)) return { ok: false, reason: 'separator or control character in a segment' };
    if (s.length > 255) return { ok: false, reason: 'segment too long' };
    segs.push(s);
  }
  const path = segs.join('/');
  if (path.length > 1024) return { ok: false, reason: 'path too long' };
  return { ok: true, path };
}

/** `null` when the extension is one of the four accepted formats, else why this path is never fetched (SVG is never inlined). */
export function extensionVerdict(path: string): string | null {
  const m = /\.([A-Za-z0-9]+)$/.exec(path);
  const ext = m?.[1]?.toLowerCase();
  if (ext === 'svg' || ext === 'svgz') return 'SVG is never inlined';
  if (ext && ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)) return null;
  return `extension ${m ? `.${ext}` : '(none)'} is not png, jpg, gif or webp`;
}

/** The raw-file URL of an image, built from parsed components and a path accepted by imagePathOf (each segment re-encoded); null for an invalid commit. */
export function buildImageUrl(repo: Repo, commit: string, path: string): string | null {
  if (!COMMIT.test(commit)) return null;
  return TRUSTED_HOSTS[repo.host]!.rawUrl(repo.owner, repo.repo, commit, path.split('/').map(encodeURIComponent).join('/'));
}

export interface Sniffed { type: ImageType; ext: string; width: number; height: number }
const be16 = (b: Uint8Array, o: number): number => (b[o]! << 8) | b[o + 1]!;
const be32 = (b: Uint8Array, o: number): number => ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0;
const le16 = (b: Uint8Array, o: number): number => b[o]! | (b[o + 1]! << 8);
const le24 = (b: Uint8Array, o: number): number => b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16);
const le32 = (b: Uint8Array, o: number): number => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;
const startsWith = (b: Uint8Array, sig: readonly number[], at = 0): boolean => b.length >= at + sig.length && sig.every((v, i) => b[at + i] === v);
const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG_END = [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
/** An HTML/SVG/script start tag anywhere in the bytes: a polyglot, whatever its header says. */
const MARKUP = /<\s*(?:script|html|svg|iframe|object|embed|body|head|!doctype)\b/i;

type Dims = { width: number; height: number } | string;

function pngDims(b: Uint8Array): Dims {
  if (b.length < 8 + 25 + 12) return 'PNG too short';
  if (be32(b, 8) !== 13 || !startsWith(b, ascii('IHDR'), 12)) return 'PNG without an IHDR chunk';
  if (!startsWith(b, PNG_END, b.length - 12)) return 'PNG without its IEND chunk at the end';
  return { width: be32(b, 16), height: be32(b, 20) };
}
function gifDims(b: Uint8Array): Dims {
  if (b.length < 14) return 'GIF too short';
  if (b[b.length - 1] !== 0x3b) return 'GIF without its trailer';
  return { width: le16(b, 6), height: le16(b, 8) };
}
function jpegDims(b: Uint8Array): Dims {
  if (b.length < 4 || b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) return 'JPEG without its EOI marker at the end';
  let o = 2;
  while (o + 4 <= b.length) {
    if (b[o] !== 0xff) return 'JPEG marker expected';
    const m = b[o + 1]!;
    if (m === 0xff) { o++; continue; }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) { o += 2; continue; }
    if (m === 0xd9 || m === 0xda) return 'JPEG without a frame header';
    const len = be16(b, o + 2);
    if (len < 2 || o + 2 + len > b.length) return 'JPEG segment out of bounds';
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (len < 8) return 'JPEG frame header too short';
      return { height: be16(b, o + 5), width: be16(b, o + 7) };
    }
    o += 2 + len;
  }
  return 'JPEG without a frame header';
}
function webpDims(b: Uint8Array): Dims {
  if (b.length < 30) return 'WebP too short';
  const size = le32(b, 4);
  if (size + 8 !== b.length && size + 9 !== b.length) return 'WebP RIFF size does not match the file';
  const chunk = String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!);
  if (chunk === 'VP8 ') {
    if (!startsWith(b, [0x9d, 0x01, 0x2a], 23)) return 'WebP VP8 without its start code';
    return { width: le16(b, 26) & 0x3fff, height: le16(b, 28) & 0x3fff };
  }
  if (chunk === 'VP8L') {
    if (b[20] !== 0x2f) return 'WebP VP8L without its signature';
    return { width: 1 + (b[21]! | ((b[22]! & 0x3f) << 8)), height: 1 + ((b[22]! >> 6) | (b[23]! << 2) | ((b[24]! & 0x0f) << 10)) };
  }
  if (chunk === 'VP8X') return { width: 1 + le24(b, 24), height: 1 + le24(b, 27) };
  return `WebP chunk ${JSON.stringify(chunk)} is not VP8, VP8L or VP8X`;
}

/**
 * The type of `bytes` from its MAGIC BYTES (never the file name or a Content-Type), checked to be a well-formed container of
 * that type (header fields, end marker), with sane dimensions and no markup inside. Anything else is `{ reason }` (-> bad_type).
 */
export function sniffImage(bytes: Uint8Array): Sniffed | { reason: string } {
  let type: ImageType;
  let dims: Dims;
  if (startsWith(bytes, PNG_SIG)) { type = 'png'; dims = pngDims(bytes); }
  else if (startsWith(bytes, [0xff, 0xd8, 0xff])) { type = 'jpeg'; dims = jpegDims(bytes); }
  else if (startsWith(bytes, ascii('GIF87a')) || startsWith(bytes, ascii('GIF89a'))) { type = 'gif'; dims = gifDims(bytes); }
  else if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) { type = 'webp'; dims = webpDims(bytes); }
  else return { reason: 'not a PNG, JPEG, GIF or WebP (magic bytes)' };
  if (typeof dims === 'string') return { reason: dims };
  if (dims.width < 1 || dims.height < 1) return { reason: 'zero dimension' };
  if (dims.width * dims.height > MAX_PIXELS) return { reason: `${dims.width}x${dims.height} pixels is over ${MAX_PIXELS}` };
  if (MARKUP.test(Buffer.from(bytes).toString('latin1'))) return { reason: 'markup inside the image' };
  return { type, ext: FILE_EXT[type], width: dims.width, height: dims.height };
}

/**
 * Public path of the copy of `sha256` (hex): content-addressed, so two READMEs with the same picture share one file. One directory per
 * format (`png/<sha256>.png`): the `_headers` rules that give each format its exact Content-Type then need only a TRAILING splat
 * (`/readme-assets/png/*`), the one pattern form both Cloudflare Pages and Netlify are assumed to share (scripts/write-headers.mjs).
 * `assetFile` is relative to ASSET_DIR.
 */
export const assetFile = (sha256: string, ext: string): string => `${ext}/${sha256}.${ext}`;
export const assetPath = (sha256: string, ext: string): string => `/${ASSET_DIR}/${assetFile(sha256, ext)}`;
