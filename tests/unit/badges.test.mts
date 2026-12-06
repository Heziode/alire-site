// D-J37: shields.io badge images on the crate page. Synthetic input only (D-J14).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { badgeImages, siteBase } from '../../src/lib/badges.ts';
import { BADGE_IMAGE_HOST, imgSrcHosts, isBadgeImageSrc, isImageHostAllowed } from '../../src/lib/readme-forges.ts';
import { renderMarkdown, renderReadmeMarkdown } from '../../src/lib/markdown.ts';

const SITE = 'https://site.example/preview/';
const enc = encodeURIComponent;

test('badge images: exact shields.io endpoint URLs built from the absolute JSON URLs, alt text, snippet', () => {
  const b = badgeImages(SITE, 'some_crate')!;
  assert.deepEqual(b.map((x) => [x.kind, x.src, x.alt]), [
    ['version', `https://img.shields.io/endpoint?url=${enc('https://site.example/preview/badges/some_crate.json')}`, 'some_crate latest version badge'],
    ['state', `https://img.shields.io/endpoint?url=${enc('https://site.example/preview/badges/some_crate/state.json')}`, 'some_crate state badge'],
  ]);
  assert.equal(b[0]!.markdown, `[![some_crate latest version badge](${b[0]!.src})](https://site.example/preview/crates/some_crate.html)`);
  assert.ok(b.every((x) => isBadgeImageSrc(x.src)));
});

test('SITE_URL: a missing base gives no image; a base without a trailing slash is normalized; an invalid one is a build error', () => {
  assert.equal(badgeImages(undefined, 'c'), null);
  assert.equal(badgeImages('', 'c'), null);
  assert.equal(siteBase('https://x.example'), 'https://x.example/');
  assert.equal(siteBase('https://x.example/a/b'), 'https://x.example/a/b/');
  for (const bad of ['not a url', 'http://x.example/', 'https://u:p@x.example/', 'https://x.example/?q=1', 'https://x.example/#f']) assert.throws(() => siteBase(bad), /SITE_URL/, bad);
});

test('CSP: img.shields.io is the last img-src host; it is NOT a README image host', () => {
  assert.equal(imgSrcHosts().at(-1), `https://${BADGE_IMAGE_HOST}`);
  assert.equal(imgSrcHosts().filter((h) => h === 'https://img.shields.io').length, 1);
  assert.equal(isImageHostAllowed('img.shields.io'), false);
});

test('isBadgeImageSrc accepts only the endpoint form', () => {
  assert.ok(isBadgeImageSrc(`https://img.shields.io/endpoint?url=${enc('https://x.example/badges/a.json')}`));
  for (const bad of ['https://img.shields.io/x.svg', 'http://img.shields.io/endpoint?url=a', 'https://img.shields.io/endpoint?url=a&b=c', 'https://img.shields.io.evil.example/endpoint?url=a', 'https://img.shields.io/endpoint?url=', '//img.shields.io/endpoint?url=a']) assert.equal(isBadgeImageSrc(bad), false, bad);
});

test('a README or long-description image from img.shields.io (even the endpoint form) stays a link, never an <img>', () => {
  const src = `https://img.shields.io/endpoint?url=${enc('https://x.example/badges/a.json')}`;
  const REL = 'rel="nofollow ugc noopener noreferrer"';
  const want = `<p><a href="${src}" ${REL}>b</a></p>`;
  assert.equal(renderMarkdown(`![b](${src})`), want);
  assert.equal(renderReadmeMarkdown(`![b](${src})`, 'https://github.com/o/r/blob/' + 'a'.repeat(40) + '/'), want);
  assert.equal(renderMarkdown(`<img src="${src}" alt="b">`), `<a href="${src}" ${REL}>b</a>`);
});
