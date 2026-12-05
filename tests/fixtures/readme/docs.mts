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
