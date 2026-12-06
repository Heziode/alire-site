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

// ---- D-J28: README HTML. The three images of the azip README (crate azip, https://azip.sourceforge.io/): each is a thumbnail inside a link
// to the full-size picture. Synthetic copy, not the live README.
export const AZIP_MD = `# Azip

<p>
<a href="https://azip.sourceforge.io/azip_recomp.png"><img src="https://azip.sourceforge.io/azip_recomp_mini.png" width="120" height="80"></a>
<a href="https://azip.sourceforge.io/azip_tree.png"><img src="https://azip.sourceforge.io/azip_tree_mini.png" alt="Tree view" width="120" height="80"></a>
<a href="https://azip.sourceforge.io/azip_stats.png"><img src="https://azip.sourceforge.io/azip_stats_mini.png" alt="Statistics" width="120" height="80"></a>
</p>

Archive manager.
`;

/** Raw HTML that must be REMOVED, not escaped: no "<script" and no "&lt;script" may remain. */
export const SCRIPT_MD = `# Scripts

Before <script>alert(1)</script> after.

<img src="https://github.com/fixture-owner/x/raw/main/a.png" onerror="alert(2)" alt="pixel">

<style>body { display: none }</style><iframe src="https://evil.example/frame">frame text</iframe>

<p onclick="alert(3)" style="color:red">clickable <a href="javascript:alert(4)">js link</a></p>
`;

/** Relative images, in Markdown and in HTML: on a github.com origin each must become https://github.com/<o>/<r>/raw/<sha>/<path>. */
/** An address split by inline HTML: the Markdown copy must not be published (fail closed). */
export const SPLIT_ADDRESS_MD = '# Split\n\nWrite to alice<span>@</span>corp.org for help.\n';

export const RELATIVE_IMAGES_MD = `# Pictures

![Markdown picture](docs/shot.png)

<img src="img/html.png" alt="HTML picture" width="64">

![Escape](../../outside.png)
`;

// ---- L6: a manifest long-description holding raw HTML (the shape of azip's / gwindows': three thumbnails, each inside a link to the
// full-size picture). Served as `long-description` of the synthetic crate fixture_readme_long_html (no README: the About section shows it).
// Numeric width/height here (the e2e answers every image with a 1x1 PNG, and a 1x1 link target fails WCAG target-size); the real `width="auto"` shape is in tests/unit/long-description.test.mts.
// Must not contain three single quotes in a row (it sits in a TOML literal string).
export const LONG_HTML_MD = `# Azip long description

Archive manager.

<a target="_blank" href="https://azip.sourceforge.io/azip_recomp.png" ><img src="https://azip.sourceforge.io/azip_recomp_mini.png" alt="azip screenshot 1" width="120" height="80"></a>
<a target="_blank" href="https://azip.sourceforge.io/azip_tree.png" ><img src="https://azip.sourceforge.io/azip_tree_mini.png" alt="azip screenshot 2" width="120" height="80"></a>
<a target="_blank" href="https://azip.sourceforge.io/azip_stats.png" ><img src="https://azip.sourceforge.io/azip_stats_mini.png" alt="azip screenshot 3" width="120" height="80"></a>

Before <script>alert(1)</script> after. <a href="javascript:alert(2)" onclick="alert(3)">js link</a>

<img src="docs/shot.png" alt="local shot">

![tracker](https://tracker.example/pixel.gif)

Contact: ${FIXTURE_ADDRESS}
`;
