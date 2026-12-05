// Synthetic READMEs (D-J14: no live crate, no live README): a benign rich one for the a11y / aria proof, and the hostile ones
// of the increment-4 acceptance criteria. Used by tests/unit/readme*.test.mts and, through readmeFixture() in
// tests/fixtures/external/routes.mts, by the fixture site build (e2e, determinism).

/** An address of a synthetic, non-reserved domain: it must never appear in any output as text. */
export const FIXTURE_ADDRESS = 'alice@acme-widgets.io';

export const BENIGN_MD = `# Fixture Project

A short intro with **bold**, *italic*, \`inline code\`, a [relative link](docs/guide.md) and an [anchor link](#usage).

## Usage

\`\`\`ada
with Ada.Text_IO;
procedure Main is
begin
   Ada.Text_IO.Put_Line ("hello");
end Main;
\`\`\`

| Feature | Supported |
|---------|-----------|
| tables  | yes       |
| code    | yes       |

- [x] a checked item
- [ ] an open item

![logo](docs/logo.png)

Contact: ${FIXTURE_ADDRESS}

## Usage
`;

export const HOSTILE_MD = `# Hostile README

<script>alert('raw script')</script>

[js](javascript:alert(1)) [entity](java&#115;cript:alert(2)) [data](data:text/html,<b>x</b>) [vbs](vbscript:msgbox(1))

<svg onload="alert(3)"><script>alert(4)</script></svg>

<img src=x onerror=alert(5)>

<iframe src="https://evil.example/frame"></iframe>

<a href="https://evil.example" id="readme" name="install">raw anchor with a colliding id</a>

![tracker](https://tracker.example/pixel.gif?uid=1)

![proto-relative](//tracker.example/pixel2.gif)

![verified by Alire](https://img.shields.io/badge/verified%20by-Alire-green)

[![clickable badge](https://img.shields.io/x.svg)](https://evil.example/click)

## Readme

## freshness-banner

## Install

[escape](../../../../../evil/x) [rooted](/LICENSE) [backslash](\\\\evil.example\\x) [fragment](#Install)
`;

/** 40 000 nested block quotes: the parser recurses (stack overflow or timeout), the build must not. */
export const NESTED_MD = `${'>'.repeat(40000)} deep`;

export const TEXT_README = `Plain README, not Markdown.\n<script>alert(1)</script> **not bold**\nContact: ${FIXTURE_ADDRESS}\n`;

/** > 512 KB of decoded bytes. */
export const TOO_LARGE = 'x'.repeat(600 * 1024);

// ---- Relative images (D-J23). Real, tiny, decodable files: the e2e page loads them from the site's own origin.
const b64 = (s: string): Buffer => Buffer.from(s, 'base64');
export const PNG_1X1 = b64('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==');
export const GIF_1X1 = b64('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7');
export const WEBP_1X1 = b64('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==');
// the well-known smallest JPEG (1x1, progressive), with its end-of-image marker
export const JPEG_1X1 = Buffer.concat([b64('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='), Buffer.from([0xff, 0xd9])]);

/** chunk(type, data): length + type + data + a zero CRC (the validator checks the structure, not the CRCs). */
const chunk = (type: string, data: Buffer): Buffer => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  return Buffer.concat([len, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]);
};
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const IHDR = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
const IEND = Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
/** A PNG header followed by an HTML document: not a well-formed PNG (no IEND at the end). */
export const POLYGLOT_TRAILING = Buffer.concat([PNG_SIG, chunk('IHDR', IHDR), Buffer.from('<!doctype html><html><script>alert(1)</script></html>')]);
/** A structurally valid PNG whose text chunk carries a script tag. */
export const POLYGLOT_CHUNK = Buffer.concat([PNG_SIG, chunk('IHDR', IHDR), chunk('tEXt', Buffer.from('Comment\0<script>alert(1)</script>')), IEND]);
/** An SVG with a script, whatever it is called. */
export const SVG_SCRIPT = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><rect width="1" height="1"/></svg>');
/** A valid PNG signature, then more than the per-image cap (1 MiB) of zeros. */
export const PNG_OVERSIZED = Buffer.concat([PNG_SIG, Buffer.alloc(1100 * 1024)]);
/** A valid PNG header declaring 60000 x 60000 pixels: a bitmap bomb in a small file. */
export const PNG_BOMB = Buffer.concat([PNG_SIG, chunk('IHDR', Buffer.from([0, 0, 0xea, 0x60, 0, 0, 0xea, 0x60, 8, 6, 0, 0, 0])), IEND]);

export const IMAGES_MD = `# Pictures

![PNG picture](img/pic.png "a titled picture") ![JPEG picture](img/pic.jpg) ![GIF picture](img/pic.gif) ![WebP picture](img/pic.webp)

![](img/decor.png)

[![Linked picture](img/linked.png)](docs/guide.md)

[![](img/unnamed.png)](docs/guide.md)

![Absolute picture](https://img.example/abs.png)

![Vector picture](img/vector.svg)
`;
export const IMAGES_FILES: Record<string, Buffer> = {
  'img/pic.png': PNG_1X1, 'img/pic.jpg': JPEG_1X1, 'img/pic.gif': GIF_1X1, 'img/pic.webp': WEBP_1X1,
  'img/decor.png': PNG_1X1, 'img/linked.png': PNG_1X1, 'img/unnamed.png': PNG_1X1, 'img/vector.svg': SVG_SCRIPT,
};

/** One reference per failure mode; the status each must end in is IMAGES_HOSTILE_STATUS (the key is the path under the commit). */
export const IMAGES_HOSTILE_MD = `# Hostile pictures

![polyglot, trailing html](img/polyglot-trailing.png)
![polyglot, script in a chunk](img/polyglot-chunk.png)
![svg called png](img/disguised.png)
![too big](img/huge.png)
![bitmap bomb](img/bomb.png)
![missing](img/missing.png)
![server error](img/broken.png)
![moved to another host](img/redirect.png)
![svg](img/evil.svg)
![query](img/query.png?raw=true)
![encoded dot-dot](img/sub/%2e%2e/target.png)
![encoded DOT-DOT](img/sub/%2E%2E/target.png)
![half-encoded dot-dot](img/sub/.%2e/target.png)
![other half-encoded dot-dot](img/sub/%2e./target.png)
![escape](../../outside.png)
![deep escape](a/../../../outside.png)
![rooted](/rooted.png)
![scheme-relative](//tracker.example/x.png)
![data](data:image/png;base64,AAAA)
`;
export const IMAGES_HOSTILE_STATUS: Record<string, string> = {
  'img/polyglot-trailing.png': 'bad_type', 'img/polyglot-chunk.png': 'bad_type', 'img/disguised.png': 'bad_type', 'img/huge.png': 'too_large',
  'img/bomb.png': 'bad_type', 'img/missing.png': 'not_found', 'img/broken.png': 'fetch_failed', 'img/redirect.png': 'fetch_failed',
  'img/evil.svg': 'bad_type', 'img/query.png?raw=true': 'bad_path',
  // a dot segment hidden by percent-encoding: refused AS WRITTEN, before a URL parser turns it into img/target.png (served, valid)
  'img/sub/%2e%2e/target.png': 'bad_path', 'img/sub/%2E%2E/target.png': 'bad_path', 'img/sub/.%2e/target.png': 'bad_path', 'img/sub/%2e./target.png': 'bad_path',
};
export const IMAGES_HOSTILE_FILES: Record<string, Buffer> = {
  'img/polyglot-trailing.png': POLYGLOT_TRAILING, 'img/polyglot-chunk.png': POLYGLOT_CHUNK, 'img/disguised.png': SVG_SCRIPT,
  'img/huge.png': PNG_OVERSIZED, 'img/bomb.png': PNG_BOMB, 'img/evil.svg': SVG_SCRIPT,
  // what the encoded dot-dot references would normalize to: a VALID picture, so fetching it would show (and inline it)
  'img/target.png': PNG_1X1,
};

/** MAX_IMAGES_PER_README + 5 distinct valid pictures. */
export const MANY_COUNT = 25;
export const IMAGES_MANY_MD = Array.from({ length: MANY_COUNT }, (_, i) => `![picture ${i}](img/p${String(i).padStart(2, '0')}.png)`).join('\n\n') + '\n';
export const IMAGES_MANY_FILES: Record<string, Buffer> = Object.fromEntries(Array.from({ length: MANY_COUNT }, (_, i) => [`img/p${String(i).padStart(2, '0')}.png`, PNG_1X1]));
