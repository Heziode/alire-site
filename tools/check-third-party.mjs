// No off-origin fetch target in dist/ (doc 11:330-331). Off-origin = absolute (http/https/ws/wss) or protocol-relative
// URL. Plain <a href> may leave the origin; a <link> whose rel tokens are ONLY canonical/alternate never fetches and is
// exempt (criterion 19); any other rel (stylesheet, preload, prefetch, modulepreload, icon, manifest, preconnect, unknown,
// none), alone or combined with canonical, is checked. <meta http-equiv=refresh> to an off-origin URL is flagged.
// Checked: script/img/iframe/embed/source/video/audio/track/input[src], img/source[srcset], link[href] (non-canonical),
// object[data], form[action]; url()/@import in CSS (files, <style>, style=""); fetch/XMLHttpRequest/WebSocket/
// sendBeacon/import() with a literal off-origin URL in JS (files and inline scripts).
// One exemption (D-J28): an <img> inside a rendered README (an element with data-user-content) whose src is an https URL on a forge
// or README badge host (owner feedback 2026-12-09 #3) of src/lib/readme-forges.ts, the same list the CSP img-src is built from.
// Second exemption (D-J37): the crate page's badge <img> (attribute data-badge-img) whose src is exactly
// https://img.shields.io/endpoint?url=<encoded URL> (isBadgeImageSrc); the same src on any other <img> is a violation.
//   usage: node tools/check-third-party.mjs [dist-dir]
import { attr, hasAttr, htmlFiles, isMain, line, parseHtml, readText, rel, runCli, visitNodes, walk } from './lib/common.mjs';
import { isBadgeImageSrc, isImageHostAllowed } from '../src/lib/readme-forges.ts';

const OFF = /^\s*(?:https?:|wss?:)?\/\//i;
const SRC_TAGS = new Set(['script', 'img', 'iframe', 'embed', 'source', 'video', 'audio', 'track', 'input']);
const CSS_URL = /url\(\s*(['"]?)\s*((?:https?:|wss?:)?\/\/[^'")\s]*)\1\s*\)|@import\s+(?:url\(\s*)?(['"])\s*((?:https?:|wss?:)?\/\/[^'"]*)\3/gi;
const JS_FETCH = /\b(?:fetch|sendBeacon|open|WebSocket|EventSource|importScripts|import)\s*\(\s*(?:[^,'"`)]*,\s*)?(['"`])\s*((?:https?:|wss?:)?\/\/[^'"`]*)\1/gi;

/** An https URL, without credentials or port, on a README image host. */
function isForgeImage(src) {
  try {
    const u = new URL(src);
    return u.protocol === 'https:' && u.username === '' && u.password === '' && u.port === '' && isImageHostAllowed(u.hostname);
  } catch { return false; }
}

const lineAt = (text, idx, base = 1) => base + (text.slice(0, idx).match(/\n/g)?.length ?? 0);

function scanCss(text, baseLine, file, violations, where) {
  for (const m of text.matchAll(CSS_URL)) {
    violations.push({ file, line: lineAt(text, m.index, baseLine), rule: 'third-party', message: `off-origin CSS target ${m[2] ?? m[4]} (${where})` });
  }
}
function scanJs(text, baseLine, file, violations, where) {
  for (const m of text.matchAll(JS_FETCH)) {
    violations.push({ file, line: lineAt(text, m.index, baseLine), rule: 'third-party', message: `off-origin network target ${m[2]} (${where})` });
  }
}

export function lint([root]) {
  const violations = [];
  for (const abs of htmlFiles(root)) {
    const file = rel(root, abs);
    const add = (n, what, url) => violations.push({ file, line: line(n), rule: 'third-party', message: `off-origin ${what} ${url}` });
    visitNodes(parseHtml(abs), (n, ancestors) => {
      if (!n.tagName) return;
      const t = n.tagName;
      if (SRC_TAGS.has(t)) {
        const src = attr(n, 'src');
        const inReadme = t === 'img' && ancestors.some((a) => hasAttr(a, 'data-user-content'));
        const isBadge = t === 'img' && hasAttr(n, 'data-badge-img') && !!src && isBadgeImageSrc(src);
        if (src && OFF.test(src) && !(inReadme && isForgeImage(src)) && !isBadge) add(n, `<${t} src>`, src);
      }
      if (t === 'img' || t === 'source') {
        for (const cand of (attr(n, 'srcset') ?? '').split(',')) {
          const u = cand.trim().split(/\s+/)[0];
          if (u && OFF.test(u)) add(n, `<${t} srcset>`, u);
        }
      }
      if (t === 'link') {
        const rels = (attr(n, 'rel') ?? '').toLowerCase().split(/\s+/).filter(Boolean);
        const href = attr(n, 'href');
        const neverFetches = rels.length > 0 && rels.every((r) => r === 'canonical' || r === 'alternate');
        if (href && OFF.test(href) && !neverFetches) add(n, '<link href>', href);
      }
      if (t === 'meta' && (attr(n, 'http-equiv') ?? '').toLowerCase() === 'refresh') {
        const m = /url\s*=\s*['"]?\s*([^'";\s]+)/i.exec(attr(n, 'content') ?? '');
        if (m && OFF.test(m[1])) add(n, '<meta http-equiv=refresh>', m[1]);
      }
      if (t === 'object' && attr(n, 'data') && OFF.test(attr(n, 'data'))) add(n, '<object data>', attr(n, 'data'));
      if (t === 'form' && attr(n, 'action') && OFF.test(attr(n, 'action'))) add(n, '<form action>', attr(n, 'action'));
      const style = attr(n, 'style');
      if (style) scanCss(style, line(n), file, violations, 'style attribute');
      if (t === 'style') for (const c of n.childNodes) if (c.value) scanCss(c.value, line(c), file, violations, '<style>');
      if (t === 'script' && !attr(n, 'src') && !/json|importmap/i.test(attr(n, 'type') ?? '')) {
        for (const c of n.childNodes) if (c.value) scanJs(c.value, line(c), file, violations, 'inline script');
      }
    });
  }
  for (const abs of walk(root, /\.css$/i)) scanCss(readText(abs), 1, rel(root, abs), violations, 'stylesheet');
  for (const abs of walk(root, /\.m?js$/i)) scanJs(readText(abs), 1, rel(root, abs), violations, 'script file');
  return violations;
}

if (isMain(import.meta.url)) process.exit(runCli('check-third-party', lint, [process.argv[2] ?? 'dist']));
