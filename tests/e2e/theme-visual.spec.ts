// Lot B6-5: the automatic visual checks of the theme contract. They run on EVERY build (00-base included, never ignored by the scope: row
// [] in tests/e2e/theme-scope.ts), on every theme, light and dark, 1440 and 390 px wide, and each one fails with the list of what is wrong.
// They catch the owner's recurring defects (ux-analysis/themes-r5/OWNER-FEEDBACK-2026-12-15.md, G4 and the pilot 05 feedback):
//   (a) no empty cell is visible in a grid (FactsGrid, `dl[data-facts-grid]`, any grid marked `data-grid-check`);
//   (b) the head of a panel is flush with the frame: <= 1 px between its top and sides and the inner edge of the frame;
//   (c) the focus ring covers the whole control, the search field AND its button when they are one group;
//   (d) corners: every corner of a painted control is the theme's --radius (0 only inside a [data-joined] group), every tag the
//       --radius-pill (0 when --radius is 0), and with --radius: 0 nothing painted is rounded anywhere;
//   (e) the hover fill of a list item, a row (several links included) or a tile covers all of it;
//   (f) the header is the same on every page type (Shell, B6-4): same links, nav, theme switch;
//   (g) static lint: no literal colour and no px length but 0/1px/2px in src/themes/<id>/ outside tokens.css (tools/lint-theme-values.mjs);
//   (h) lot SB: the hover state of each family (controls, tags, segments, cells, links) covers the whole element, and the keyboard focus
//       draws one whole ring of --focus-ring-width in --focus-ring-color that no container cuts; AA contrast of both states.
// The negative fixtures `95-visual-broken` (a to e), `94-visual-broken-radius` (d: a square control while --radius > 0) and
// `83-visual-broken-states` (h: a partial hover, a one-sided ring, a cut ring, a thin ring), demo builds, make each of those tests fail
// for its own reason.
// docs/themes.md, "Système de design", lists them.
import { readFileSync } from 'node:fs';
import { test, expect, type Page } from './base';
import { SUB } from './helpers';
import { THEME } from './theme';
import { lintTheme, formatLint } from '../../tools/lint-theme-values.mjs';
import { originOf, stubGithub, type Repo } from './code-forge';
import { codeSourceOf } from '../../src/lib/code-browser/source.ts';

const crates: any[] = JSON.parse(readFileSync(new URL('../../src/generated/crates.json', import.meta.url), 'utf8'));
const tzif = crates.find((c) => c.name === 'tzif')!;
// The Code page of hal reads its forge: simulated (tests/e2e/code-forge.ts, as code-browser.spec.ts), a small tree and one file.
const HAL = codeSourceOf(originOf('hal'))!;
const HAL_REPO: Repo = { 'README.md': '# HAL\n', 'hal.gpr': 'project HAL is\nend HAL;\n', 'src/hal.ads': 'package HAL is\n   pragma Pure;\nend HAL;\n', 'src/hal-gpio.ads': 'package HAL.GPIO is\nend HAL.GPIO;\n' };

/** The pages every check a-e and h looks at: the home page, a crate README page, a crate sub-page (socle tabs and facts), the list, a
 *  release page, a Code page and a Licenses page. */
const PAGES = [
  { name: 'home', path: '' },
  { name: 'crate tzif', path: 'crates/tzif.html' },
  { name: 'crate tzif versions', path: 'crates/tzif/versions.html' },
  { name: 'crates list', path: 'crates.html' },
  // lot SB (r2): a release page (the F5 changes, the F2 "Browse code") and a Code page (F2 CodeBrowser; the forge is simulated)
  { name: 'release tzif', path: `crates/tzif/${tzif.versions[0].version}.html` },
  { name: 'code hal', path: 'crates/hal/code.html#path=src/hal.ads', setup: () => stubGithub(HAL.projectPath, HAL.ref, HAL_REPO) },
  // lot F3: the Licenses tab (kit LicenseTree: links, statuses, the tab bar)
  { name: 'crate tzif licenses', path: 'crates/tzif/licenses.html' },
  // lot F4: an Explore page (stat tiles, search tiles, cards, ruled crate rows, target rows, tag chips)
  { name: 'explore spark', path: 'explore/spark.html' },
];
const SCHEMES = ['light', 'dark'] as const;
const WIDTHS = [1440, 390];

async function open(page: Page, path: string, scheme: 'light' | 'dark') {
  await page.addInitScript((t) => localStorage.setItem('alire-theme', t), scheme);
  await page.goto(SUB + path, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
}

/** Shared in-page helpers, installed once per page as window.__v (strings only cross the bridge). */
async function install(page: Page) {
  await page.evaluate(() => {
    const px = (v: string) => parseFloat(v) || 0;
    const shown = (e: Element) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && (e as HTMLElement).checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) !== false;
    };
    const desc = (e: Element) => {
      const id = e.id ? `#${e.id}` : '';
      const slot = e.getAttribute('data-slot') ? `[data-slot=${e.getAttribute('data-slot')}]` : '';
      const cls = (e.getAttribute('class') ?? '').split(/\s+/).filter(Boolean).slice(0, 3).join('.');
      const text = (e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 30);
      return `<${e.tagName.toLowerCase()}${id}${slot}${cls ? '.' + cls : ''}> "${text}"`;
    };
    const transparent = (c: string) => c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c) || /\/\s*0\)$/.test(c);
    const painted = (e: Element) => {
      const s = getComputedStyle(e);
      const border = ['Top', 'Right', 'Bottom', 'Left'].some((k) => px((s as any)[`border${k}Width`]) > 0 && (s as any)[`border${k}Style`] !== 'none' && !transparent((s as any)[`border${k}Color`]));
      return !transparent(s.backgroundColor) || border || (s.boxShadow !== 'none' && !/^(rgba\(0, 0, 0, 0\) 0px 0px 0px 0px(, )?)+$/.test(s.boxShadow));
    };
    /** Resolves a length token (e.g. --radius) to px, in the context of `host` (default: the body). A state token may be remapped by
     *  zone: the caller passes the element it checks, so the token resolves where that element is (lot P0e). */
    const tokenPx = (name: string, host: Element = document.body) => {
      const d = document.createElement('div');
      d.style.position = 'absolute'; d.style.visibility = 'hidden'; d.style.width = `var(${name})`;
      host.appendChild(d);
      const w = d.getBoundingClientRect().width;
      d.remove();
      return w;
    };
    (window as any).__v = { px, shown, desc, transparent, painted, tokenPx };
  });
}

// ---- the checks (each returns the list of failures of one page) -------------------------------------------------------------------------

/** (a) Every row of a checked grid runs from the left to the right edge of the grid's content box; no visible cell is empty. */
const checkGrids = (page: Page) => page.evaluate(() => {
  const { px, shown, desc } = (window as any).__v;
  const out: string[] = [];
  for (const g of document.querySelectorAll('[data-slot="facts-grid"], dl[data-facts-grid], [data-grid-check]')) {
    if (!shown(g)) continue;
    const s = getComputedStyle(g);
    const r = g.getBoundingClientRect();
    const left = r.left + px(s.borderLeftWidth) + px(s.paddingLeft);
    const right = r.right - px(s.borderRightWidth) - px(s.paddingRight);
    const cells = [...g.children].filter(shown);
    const rows = new Map<number, DOMRect[]>();
    for (const c of cells) {
      const b = c.getBoundingClientRect();
      const key = Math.round(b.top);
      rows.set(key, [...(rows.get(key) ?? []), b]);
      if ((c.textContent ?? '').trim() === '' && c.children.length === 0) out.push(`${desc(g)}: an empty cell is shown (${desc(c)})`);
    }
    [...rows.entries()].sort((a, b) => a[0] - b[0]).forEach(([, bs], i) => {
      const end = Math.max(...bs.map((b) => b.right));
      const start = Math.min(...bs.map((b) => b.left));
      if (right - end > 1) out.push(`${desc(g)}: row ${i + 1} stops ${Math.round(right - end)} px before the right edge of the grid: an empty cell shows (the last cell of the row must fill it)`);
      if (start - left > 1) out.push(`${desc(g)}: row ${i + 1} starts ${Math.round(start - left)} px after the left edge of the grid: an empty cell shows`);
    });
  }
  return out;
});

/** (b) The head of every panel touches the inner edge of its frame at the top, left and right (<= 1 px). */
const checkPanels = (page: Page) => page.evaluate(() => {
  const { px, shown, desc } = (window as any).__v;
  const out: string[] = [];
  for (const p of document.querySelectorAll('[data-slot="panel"], .home-panel, [data-panel-check]')) {
    if (!shown(p)) continue;
    const head = p.querySelector('[data-slot="panel-head"]') ?? p.querySelector('h2, h3');
    if (!head || !shown(head)) continue;
    const s = getComputedStyle(p);
    const r = p.getBoundingClientRect();
    const inner = { top: r.top + px(s.borderTopWidth), left: r.left + px(s.borderLeftWidth), right: r.right - px(s.borderRightWidth) };
    const h = head.getBoundingClientRect();
    const gaps = { top: h.top - inner.top, left: h.left - inner.left, right: inner.right - h.right };
    const bad = Object.entries(gaps).filter(([, v]) => Math.abs(v) > 1).map(([k, v]) => `${k} ${Math.round(v)} px`);
    if (bad.length) out.push(`${desc(p)}: its head ${desc(head)} is not flush with the frame (${bad.join(', ')})`);
  }
  return out;
});

/** (c) Each control, focused from the keyboard, gets a focus indicator whose box covers the control, or its whole group (a search field
 *  and its button). The indicator is any outline or box-shadow that appears on the control or an ancestor when it takes the focus. */
async function checkFocus(page: Page): Promise<string[]> {
  const n = await page.evaluate(() => {
    const { shown } = (window as any).__v;
    const sel = 'input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea, button';
    const list = [...document.querySelectorAll(sel)].filter((e) => shown(e) && !(e as HTMLButtonElement).disabled).slice(0, 24);
    list.forEach((e, i) => e.setAttribute('data-v-focus', String(i)));
    return list.length;
  });
  await page.keyboard.press('Tab'); // keyboard modality: a scripted focus then matches :focus-visible
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const r = await page.evaluate(async (i) => {
      const { px, desc } = (window as any).__v;
      const settle = () => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)));
      const el = document.querySelector(`[data-v-focus="${i}"]`) as HTMLElement | null;
      if (!el) return null;
      // The group: a search field (kit), else the nearest form / role=search that also holds a submit button, else the control.
      const form = el.closest('form, [role="search"]');
      const submit = form?.querySelector('button[type="submit"], button:not([type]), input[type="submit"]');
      const group = el.closest('[data-slot="search-field"]') ?? (el.matches('input, select, textarea') && form && submit && submit !== el ? form : el);
      const chain: Element[] = [];
      for (let e: Element | null = el, k = 0; e && k < 6; e = e.parentElement, k++) chain.push(e);
      const snap = () => chain.map((e) => { const s = getComputedStyle(e); return `${s.outlineStyle}|${s.outlineWidth}|${s.outlineOffset}|${s.boxShadow}`; });
      (document.activeElement as HTMLElement | null)?.blur();
      await settle();
      const before = snap();
      el.focus();
      await settle(); // a control with a transition (transition-all) draws its ring over time
      const after = snap();
      const boxes: { l: number; t: number; r: number; b: number }[] = [];
      chain.forEach((e, k) => {
        if (before[k] === after[k]) return;
        const s = getComputedStyle(e);
        const b = e.getBoundingClientRect();
        if (s.outlineStyle !== 'none' && px(s.outlineWidth) > 0) {
          const g = px(s.outlineOffset) + px(s.outlineWidth);
          boxes.push({ l: b.left - g, t: b.top - g, r: b.right + g, b: b.bottom + g });
        }
        for (const layer of s.boxShadow.split(/,(?![^(]*\))/)) {
          if (/inset/.test(layer) || layer.trim() === 'none') continue;
          const nums = layer.replace(/rgba?\([^)]*\)|#[0-9a-f]+|[a-z]+\([^)]*\)/gi, '').match(/-?\d*\.?\d+px/g)?.map(px) ?? [];
          const [x = 0, y = 0, , spread = 0] = nums;
          if (spread <= 0) continue;
          boxes.push({ l: b.left + x - spread, t: b.top + y - spread, r: b.right + x + spread, b: b.bottom + y + spread });
        }
      });
      const g = group.getBoundingClientRect();
      el.blur();
      if (boxes.length === 0) return `${desc(el)}: no visible focus indicator`;
      const u = boxes.reduce((a, c) => ({ l: Math.min(a.l, c.l), t: Math.min(a.t, c.t), r: Math.max(a.r, c.r), b: Math.max(a.b, c.b) }));
      const miss = { left: u.l - g.left, top: u.t - g.top, right: g.right - u.r, bottom: g.bottom - u.b };
      const bad = Object.entries(miss).filter(([, v]) => v > 1).map(([k, v]) => `${k} ${Math.round(v)} px short`);
      return bad.length ? `${desc(el)}: its focus ring does not cover ${group === el ? 'the control' : `its group ${desc(group)}`} (${bad.join(', ')})` : null;
    }, i);
    if (r) out.push(r);
  }
  return out;
}

/** (d) Corners (review r1, B6-R1-1 and R1-3): EVERY corner of a painted control is --radius; 0 is allowed only inside a joined group of the
 *  kit (`[data-joined]`: SearchField, ThemeToggle), whose own painted frame takes --radius. A tag takes --radius-pill, and 0 when --radius
 *  is 0 (a theme without corners has no rounded tag). With --radius: 0, no painted element of the page has a rounded corner. */
const checkRadius = (page: Page) => page.evaluate(() => {
  const { px, shown, desc, painted, tokenPx } = (window as any).__v;
  const R = tokenPx('--radius');
  const P = tokenPx('--radius-pill');
  const out: string[] = [];
  const corners = (e: Element) => { const s = getComputedStyle(e); return [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius].map(px); };
  const NAMES = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
  const TAG = '.pill, [data-slot="tag"], [data-slot="badge"]';
  const CONTROL = 'button, input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea, [role="button"]';
  const tagR = R === 0 ? 0 : P;
  for (const e of document.querySelectorAll(TAG)) {
    if (!shown(e)) continue;
    const c = corners(e);
    if (c.some((v) => Math.abs(v - tagR) > 0.5)) out.push(R === 0
      ? `${desc(e)}: tag corners ${c.join('/')} px while the theme's --radius is 0 (a tag must be square too)`
      : `${desc(e)}: tag corners ${c.join('/')} px, the token --radius-pill is ${P} px`);
  }
  // Review r2 (B6-R2-1): in a joined group, a child may have square corners on its JOINED sides only. When the frame clips its children
  // (computed overflow not visible) and has --radius, their fills follow its corners: any 0 corner is fine. When it does not clip, the
  // OUTER corners of the first child (left) and of the last child (right) must be --radius.
  const outer = new Map<Element, Set<number>>();
  for (const g of document.querySelectorAll('[data-joined]')) {
    if (!shown(g)) continue;
    const s = getComputedStyle(g);
    const clips = s.overflowX !== 'visible' && s.overflowY !== 'visible';
    const c = corners(g);
    if (painted(g) && c.some((v) => Math.abs(v - R) > 0.5)) out.push(`${desc(g)}: joined group frame corners ${c.join('/')} px, the token --radius is ${R} px`);
    if (clips && c.every((v) => Math.abs(v - R) <= 0.5)) continue;
    // Review r3: the ends are the first and the last CHILD of the group in visual order (painted or not: a transparent field may open the
    // group); only an end child that is a painted control must have --radius on its outer corners.
    const kids = [...g.children].filter((k) => shown(k)).sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    const mark = (k: Element | undefined, ks: number[]) => {
      if (!k || !k.matches(CONTROL) || !painted(k)) return;
      const o = outer.get(k) ?? new Set<number>();
      ks.forEach((x) => o.add(x));
      outer.set(k, o);
    };
    mark(kids[0], [0, 3]);
    mark(kids[kids.length - 1], [1, 2]);
  }
  for (const e of document.querySelectorAll(CONTROL)) {
    if (!shown(e) || e.matches(TAG) || !painted(e)) continue;
    const joined = !!e.parentElement?.closest('[data-joined]');
    const mustR = outer.get(e) ?? new Set<number>();
    const bad = corners(e).map((v, k) => ({ v, k })).filter(({ v, k }) => Math.abs(v - R) > 0.5 && !(joined && !mustR.has(k) && v <= 0.5));
    if (bad.length) out.push(`${desc(e)}: control corner(s) ${bad.map(({ v, k }) => `${NAMES[k]} ${v} px`).join(', ')}, the token --radius is ${R} px${joined ? (mustR.size ? ' (an OUTER corner of a joined group that does not clip its children: it must be --radius)' : ' (in a joined group: 0 allowed on a joined side, nothing else)') : ' (0 is allowed only inside a joined group, [data-joined])'}`);
  }
  if (R === 0) {
    let n = 0;
    for (const e of document.querySelectorAll('body *')) {
      if (n > 4000) break;
      n++;
      if (e.matches(TAG) || !shown(e) || !painted(e)) continue;
      const c = corners(e);
      if (c.some((v) => v > 0.5)) out.push(`${desc(e)}: rounded (${c.join('/')} px) while the theme's --radius is 0`);
    }
  }
  return [...new Set(out)].slice(0, 40);
});

/** (e) Hovering the main (first) link or button of a list item, a table row, a row with several links (review r1, B6-R1-2: the crate rows
 *  of the list and the home page) or a tile (`[data-tile]`, a card that is a link `.card-link`): when a fill appears, it covers the whole
 *  item, row or tile.
 *  Lot SB (review r1 F1): an item whose ONLY link or button is a boxed control or a tag (a chip in its <li>, a "Show email" button next
 *  to a name) is not a row: the owner rule gives that control its own fill (the wash on the control's box). Such an item is still picked
 *  here, with the same bounds (40 per category), but its fill must cover the whole box of that CONTROL (not of the item); every other item
 *  is checked against the item as before. */
const BOXED = '[data-slot="button"]:not(.underline), [data-slot="copy-button"], [data-slot="search-field-button"], .state-control, a[data-slot="tag"], button[data-slot="tag"], a[data-slot="badge"], .pill-link, .state-tag';
async function checkHover(page: Page): Promise<string[]> {
  const items = await page.evaluate((BOXED) => {
    const { shown } = (window as any).__v;
    const ACT = 'a[href], button';
    const ITEM = 'li, tr, [role="row"], [data-tile], .card-link';
    const owned = new Map<Element, Element[]>();
    const list = [...document.querySelectorAll(ITEM)].filter((c) => {
      if (!shown(c) || c.closest('[role="listbox"]')) return false;
      // its OWN links and buttons: not those of an item nested in it (a folder of a tree holds the list of its files; each file's item is
      // checked for itself), lot SB r2
      const own = c.matches(ACT) ? [c] : [...c.querySelectorAll(ACT)].filter((a) => a.parentElement?.closest(ITEM) === c);
      const act = own[0];
      if (!act || !shown(act)) return false;
      const acts = own.filter(shown);
      owned.set(c, acts);
      return true;
    });
    // nav items, then the rows with several links, then the single-link items and the tiles, in document order (40 of each at most)
    const nav = list.filter((c) => c.closest('nav'));
    const multi = list.filter((c) => !c.closest('nav') && !c.matches(ACT) && owned.get(c)!.length > 1);
    const single = list.filter((c) => !nav.includes(c) && !multi.includes(c));
    const pick = [...nav.slice(0, 40), ...multi.slice(0, 40), ...single.slice(0, 40)];
    pick.forEach((c, i) => {
      c.setAttribute('data-v-hover', String(i));
      const acts = owned.get(c)!;
      acts[0]!.setAttribute('data-v-act', `${acts[0]!.getAttribute('data-v-act') ?? ''} ${i}`.trim()); // an element may be the own control of two items (a tile link in its <li>)
      // the reference box is the control's when it is the item's only one and a boxed control or a tag (review r1 F1)
      if (acts.length === 1 && acts[0] !== c && acts[0]!.matches(BOXED)) acts[0]!.setAttribute('data-v-boxed', `${acts[0]!.getAttribute('data-v-boxed') ?? ''} ${i}`.trim());
    });
    return pick.length;
  }, BOXED);
  const out: string[] = [];
  for (let i = 0; i < items; i++) {
    const li = page.locator(`[data-v-hover="${i}"]`);
    await li.scrollIntoViewIfNeeded();
    await page.mouse.move(0, 0);
    const before = await li.evaluate((e) => [e, ...e.querySelectorAll('*')].map((x) => getComputedStyle(x).backgroundColor));
    const target = page.locator(`[data-v-act~="${i}"]`).first();
    const box = await target.boundingBox();
    if (!box) continue;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const r = await li.evaluate(async (e, before) => {
      const { desc, transparent } = (window as any).__v;
      await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)));
      const all = [e, ...e.querySelectorAll('*')];
      const changed = all.filter((x, k) => getComputedStyle(x).backgroundColor !== before[k] && !transparent(getComputedStyle(x).backgroundColor));
      if (changed.length === 0) return null;
      const boxed = document.querySelector(`[data-v-boxed~="${e.getAttribute('data-v-hover')}"]`);
      const L = (boxed ?? e).getBoundingClientRect();
      const u = changed.map((x) => x.getBoundingClientRect()).reduce((a, c) => ({ left: Math.min(a.left, c.left), top: Math.min(a.top, c.top), right: Math.max(a.right, c.right), bottom: Math.max(a.bottom, c.bottom) }), { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });
      const miss = { left: u.left - L.left, top: u.top - L.top, right: L.right - u.right, bottom: L.bottom - u.bottom };
      const bad = Object.entries(miss).filter(([, v]) => v > 1).map(([k, v]) => `${k} ${Math.round(v)} px`);
      return bad.length ? `${desc(e)}: the hover fill covers ${Math.round(u.right - u.left)}x${Math.round(u.bottom - u.top)} of ${boxed ? `its only control ${desc(boxed)}` : 'the item (row, tile)'}'s ${Math.round(L.width)}x${Math.round(L.height)} (uncovered: ${bad.join(', ')})` : null;
    }, before);
    if (r) out.push(r);
  }
  await page.mouse.move(0, 0);
  return out;
}

/** (h) Hover and focus states (lot SB, owner rule P05e, docs/themes.md "États survol / focus"). For a sample of each family of the kit
 *  (at most 4 per family and page): boxed controls (Button, CopyButton, the search button, `state-control`), tags (links / buttons), the
 *  segments of a joined group (ThemeToggle, ViewSwitch), cells (nav items, tabs, table and panel rows, crate rows, tiles) and text links:
 *  - hover: a control, a tag, a segment or a cell gets a fill that covers its WHOLE box (a nav item whose theme gives no fill,
 *    --nav-hover-bg transparent, may thicken its underline instead); a link thickens its underline; the hovered controls and tags of a page
 *    all have the same shadow (--state-hover-shadow); the text keeps AA contrast on the hovered fill (4.5:1, 3:1 large);
 *  - focus (keyboard): a whole ring, an outline (or a spread box-shadow without offset) of exactly --focus-ring-width in
 *    --focus-ring-color, around the element or its group, never cut by an ancestor that clips (overflow, paint containment), with 3:1
 *    against what is behind it. A ring drawn on one side, a ring of another width, a ring a container cuts: failures. */
const FAMILIES: Record<string, string> = {
  control: '[data-slot="button"]:not(.underline), [data-slot="copy-button"], [data-slot="search-field-button"], .state-control',
  tag: 'a[data-slot="tag"], button[data-slot="tag"], a[data-slot="badge"], .pill-link, .state-tag',
  segment: '[data-slot="theme-toggle"] > button:not([aria-pressed="true"]), [data-slot="view-switch-group"] > label:not(:has(:checked))',
  cell: '[data-slot="nav-item"], [data-slot="tab"]:not([aria-current="page"]), [data-crate-tabs] li > a:not([aria-current="page"]), [data-slot="table-row"], [data-slot="panel"][data-ruled] li, .home-panel li, .crate-rows > li, [data-tile], .card-link',
  link: 'a.link, [data-slot="button"].underline, [data-slot="disclosure"] > summary, .prose-md a:not(:has(img))',
};
const PER_FAMILY = 4;

async function checkStates(page: Page): Promise<string[]> {
  const n = await page.evaluate(({ FAMILIES, PER_FAMILY }) => {
    const { shown } = (window as any).__v;
    const cv = document.createElement('canvas');
    cv.width = cv.height = 1;
    const cx = cv.getContext('2d', { willReadFrequently: true })!;
    /** Any CSS colour → [r, g, b, a 0..1] (the canvas parses color-mix results, color(srgb …), rgb(), hex). */
    const rgba = (c: string): number[] => {
      cx.clearRect(0, 0, 1, 1);
      cx.fillStyle = 'rgba(0,0,0,0)';
      cx.fillStyle = c;
      cx.fillRect(0, 0, 1, 1);
      const d = cx.getImageData(0, 0, 1, 1).data;
      return [d[0]!, d[1]!, d[2]!, d[3]! / 255];
    };
    const over = (top: number[], under: number[]) => [0, 1, 2].map((k) => top[k]! * top[3]! + under[k]! * (1 - top[3]!)).concat(1);
    /** The opaque colour behind an element's content: its background composited over its ancestors' (white under the page). */
    const behind = (e: Element | null): number[] => {
      const layers: number[][] = [];
      for (let x = e; x; x = x.parentElement) layers.push(rgba(getComputedStyle(x).backgroundColor));
      return layers.reverse().reduce((acc, l) => over(l, acc), [255, 255, 255, 1]);
    };
    const lum = (c: number[]) => {
      const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(c[0]!) + 0.7152 * f(c[1]!) + 0.0722 * f(c[2]!);
    };
    const contrast = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
    (window as any).__v = { ...(window as any).__v, rgba, behind, contrast };
    let i = 0;
    for (const [fam, sel] of Object.entries(FAMILIES)) {
      const list = [...document.querySelectorAll(sel)].filter((e) => shown(e) && !e.closest('[role="listbox"], [hidden]') && !e.hasAttribute('data-v-state'));
      for (const e of list.slice(0, PER_FAMILY)) { e.setAttribute('data-v-state', String(i++)); e.setAttribute('data-v-family', fam); }
    }
    return i;
  }, { FAMILIES, PER_FAMILY });
  const out: string[] = [];
  const hoverShadows = new Map<string, string>();
  await page.keyboard.press('Tab'); // keyboard modality: a scripted focus then matches :focus-visible
  for (let i = 0; i < n; i++) {
    const el = page.locator(`[data-v-state="${i}"]`);
    await el.scrollIntoViewIfNeeded();
    await page.mouse.move(0, 0);
    // the element hovered: the element itself when it is the control, else its first link or button (a row, a cell, a nav item)
    const before = await el.evaluate((e) => {
      const t = e.matches('a[href], button, label, summary') ? e : e.querySelector('a[href], button') ?? e;
      t.setAttribute('data-v-target', '');
      const s = getComputedStyle(t);
      return { bg: [e, ...e.querySelectorAll('*')].map((x) => getComputedStyle(x).backgroundColor), line: s.textDecorationLine, thick: s.textDecorationThickness };
    });
    const target = page.locator(`[data-v-state="${i}"][data-v-target], [data-v-state="${i}"] [data-v-target]`).first();
    // Bring it under the pointer: centred in the window, again once the layout has settled (a row of content-visibility: auto, if a theme uses it, gets its
    // real height when it comes into view); an element at the bottom of a sticky column taller than the window is reached at the end of
    // the page, where the column stops sticking. An element the pointer cannot reach is a failure, never skipped.
    const reach = await target.evaluate(async (t) => {
      const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const hit = () => { const r = t.getBoundingClientRect(); const p = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!p && (p === t || t.contains(p)); };
      for (let k = 0; k < 3 && !hit(); k++) { t.scrollIntoView({ block: 'center', inline: 'nearest' }); await frame(); }
      if (!hit()) { window.scrollTo(0, document.documentElement.scrollHeight); await frame(); }
      return hit() ? null : (window as any).__v.desc(t);
    });
    if (reach) { out.push(`${reach}: the pointer cannot reach it (covered or out of the window at every scroll position tried)`); continue; }
    // Playwright's hover waits for a stable box and checks that the element itself receives the pointer at that point
    const hovered = await target.hover({ timeout: 5000 }).then(() => true, () => false);
    if (!hovered) { out.push(`${await target.evaluate((t) => (window as any).__v.desc(t))}: the pointer cannot reach it (Playwright hover failed)`); continue; }
    const hover = await el.evaluate(async (e, before) => {
      const { desc, transparent, px, rgba, behind, contrast } = (window as any).__v;
      await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)));
      const fam = e.getAttribute('data-v-family')!;
      const t = (e.matches('[data-v-target]') ? e : e.querySelector('[data-v-target]'))!;
      const all = [e, ...e.querySelectorAll('*')];
      const changed = all.filter((x, k) => getComputedStyle(x).backgroundColor !== before.bg[k] && !transparent(getComputedStyle(x).backgroundColor));
      const s = getComputedStyle(t);
      const thick = (v: string) => (v === 'auto' || v === 'from-font' ? 1 : px(v));
      const underlined = /underline/.test(s.textDecorationLine);
      const thicker = underlined && (!/underline/.test(before.line) || thick(s.textDecorationThickness) > thick(before.thick) + 0.4);
      const fails: string[] = [];
      if (fam === 'link') {
        if (!thicker) fails.push(`${desc(t)} (link): hovering does not thicken its underline (${before.line} ${before.thick} -> ${s.textDecorationLine} ${s.textDecorationThickness})${t.matches(':hover') ? '' : ` [not hovered; under its centre: ${(() => { const r = t.getBoundingClientRect(); const p = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return p ? desc(p) : 'nothing'; })()}; hovered: ${[...document.querySelectorAll(':hover')].map((x) => x.tagName).join('>')}]`}`);
      } else if (changed.length === 0) {
        if (!(e.matches('[data-slot="nav-item"]') && thicker)) {
          const r = t.getBoundingClientRect();
          const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          fails.push(`${desc(e)} (${fam}): no hover fill (the family's state is the wash, --state-hover-wash)${t.matches(':hover') ? '' : ` [not hovered: the pointer is over ${top ? desc(top) : 'nothing'}]`}`);
        }
      } else {
        const L = e.getBoundingClientRect();
        const u = changed.map((x) => x.getBoundingClientRect()).reduce((a, c) => ({ left: Math.min(a.left, c.left), top: Math.min(a.top, c.top), right: Math.max(a.right, c.right), bottom: Math.max(a.bottom, c.bottom) }), { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });
        const miss = { left: u.left - L.left, top: u.top - L.top, right: L.right - u.right, bottom: L.bottom - u.bottom };
        const bad = Object.entries(miss).filter(([, v]) => v > 1).map(([k, v]) => `${k} ${Math.round(v)} px`);
        if (bad.length) fails.push(`${desc(e)} (${fam}): the hover fill covers ${Math.round(u.right - u.left)}x${Math.round(u.bottom - u.top)} of its ${Math.round(L.width)}x${Math.round(L.height)} (uncovered: ${bad.join(', ')}): a partial hover`);
      }
      // AA contrast of the hovered text on what is behind it (4.5:1; 3:1 for large text: 24 px, or 18.66 px bold)
      const hasText = (x: Element) => [...x.childNodes].some((c) => c.nodeType === 3 && (c.textContent ?? '').trim() !== '');
      const text = hasText(t) ? t : [...t.querySelectorAll('*')].find((c) => hasText(c) && !c.closest('.sr-only'));
      if (text) {
        const ts = getComputedStyle(text);
        const ratio = contrast(rgba(ts.color).slice(0, 3).concat(1), behind(text));
        const large = px(ts.fontSize) >= 24 || (px(ts.fontSize) >= 18.66 && Number(ts.fontWeight) >= 700);
        if (ratio < (large ? 3 : 4.5) - 0.005) fails.push(`${desc(t)} (${fam}): hovered text contrast ${ratio.toFixed(2)}:1, below AA (${large ? 3 : 4.5}:1)`);
      }
      // the shadow of a hovered control or tag, without its transparent layers (compared across the page)
      const shadow = (fam === 'control' || fam === 'tag')
        ? getComputedStyle(e).boxShadow.split(/,(?![^(]*\))/).map((l) => l.trim()).filter((l) => l !== 'none' && rgba((l.match(/rgba?\([^)]*\)|color\([^)]*\)|#[0-9a-f]+/i) ?? ['transparent'])[0])[3] > 0).join(', ') || 'none'
        : null;
      return { fails, shadow, name: desc(e) };
    }, before);
    out.push(...hover.fails);
    if (hover.shadow !== null && !hoverShadows.has(hover.shadow)) hoverShadows.set(hover.shadow, hover.name);
    await page.mouse.move(0, 0);
    // focus from the keyboard (modality set above): the ring
    const focus = await el.evaluate(async (e) => {
      const { px, desc, rgba, behind, contrast, tokenPx } = (window as any).__v;
      const settle = () => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)));
      const fam = e.getAttribute('data-v-family')!;
      const t = (e.matches('label') ? e.querySelector('input') : e.matches('[data-v-target]') ? e : e.querySelector('[data-v-target]')) as HTMLElement | null;
      if (!t) return [];
      // The ring is drawn by t, so its state tokens resolve in t's context (a zone may remap them: the header's purple, a yellow ring).
      // The probe sits in t, or beside it when t cannot hold children (input); it is display:none and removed at once.
      const host: Element = t.matches('input, img, select, textarea') ? t.parentElement! : t;
      const W = tokenPx('--focus-ring-width', host);
      const probe = document.createElement('i');
      probe.style.display = 'none';
      probe.style.color = 'var(--focus-ring-color)';
      host.appendChild(probe);
      const C = rgba(getComputedStyle(probe).color);
      probe.remove();
      const chain: Element[] = [];
      for (let x: Element | null = t, k = 0; x && k < 6; x = x.parentElement, k++) chain.push(x);
      const snap = () => chain.map((x) => { const s = getComputedStyle(x); return [`${s.outlineStyle}|${s.outlineWidth}|${s.outlineOffset}|${s.outlineColor}|${s.boxShadow}`, `${s.borderTopWidth}|${s.borderRightWidth}|${s.borderBottomWidth}|${s.borderLeftWidth}|${s.borderBottomColor}`]; });
      (document.activeElement as HTMLElement | null)?.blur();
      await settle();
      const b0 = snap();
      t.focus();
      await settle();
      const b1 = snap();
      type Ring = { el: Element; outer: DOMRect; inset: boolean; width: number; color: number[] };
      const rings: Ring[] = [];
      const partial: string[] = [];
      chain.forEach((x, k) => {
        const s = getComputedStyle(x);
        if (b0[k]![1] !== b1[k]![1]) partial.push(`${desc(x)} borders ${s.borderTopWidth} ${s.borderRightWidth} ${s.borderBottomWidth} ${s.borderLeftWidth}`);
        if (b0[k]![0] === b1[k]![0]) return;
        const r = x.getBoundingClientRect();
        if (s.outlineStyle !== 'none' && px(s.outlineWidth) > 0) {
          const o = px(s.outlineOffset), w = px(s.outlineWidth);
          rings.push({ el: x, outer: new DOMRect(r.left - o - w, r.top - o - w, r.width + 2 * (o + w), r.height + 2 * (o + w)), inset: o + w <= 0.5, width: w, color: rgba(s.outlineColor) });
        }
        for (const layer of s.boxShadow.split(/,(?![^(]*\))/)) {
          if (layer.trim() === 'none') continue;
          const color = layer.match(/rgba?\([^)]*\)|color\([^)]*\)|#[0-9a-f]+/i)?.[0] ?? 'transparent';
          if (rgba(color)[3] === 0) continue;
          const nums = layer.replace(/rgba?\([^)]*\)|color\([^)]*\)|#[0-9a-f]+/gi, '').match(/-?\d*\.?\d+px/g)?.map(px) ?? [];
          const [x0 = 0, y0 = 0, blur = 0, spread = 0] = nums;
          const inset = /inset/.test(layer);
          if (x0 === 0 && y0 === 0 && blur === 0 && spread > 0) {
            rings.push({ el: x, outer: inset ? r : new DOMRect(r.left - spread, r.top - spread, r.width + 2 * spread, r.height + 2 * spread), inset, width: spread, color: rgba(color) });
          } else partial.push(`${desc(x)} box-shadow "${layer.trim()}"`);
        }
      });
      t.blur();
      if (rings.length === 0) return [`${desc(t)} (${fam}): no whole focus ring${partial.length ? ` (only ${partial.join('; ')}: a ring on some sides is partial)` : ''}`];
      const fails: string[] = [];
      const T = t.getBoundingClientRect();
      for (const g of rings) {
        if (Math.abs(g.width - W) > 0.5) fails.push(`${desc(t)} (${fam}): focus ring ${g.width} px wide, the token --focus-ring-width is ${W} px`);
        if (g.color.slice(0, 3).some((v, k) => Math.abs(v - C[k]!) > 2)) fails.push(`${desc(t)} (${fam}): focus ring colour rgb(${g.color.slice(0, 3).join(', ')}), the token --focus-ring-color is rgb(${C.slice(0, 3).join(', ')})`);
        const cover = { left: g.outer.left - T.left, top: g.outer.top - T.top, right: T.right - g.outer.right, bottom: T.bottom - g.outer.bottom };
        const short = Object.entries(cover).filter(([, v]) => v > 1).map(([k, v]) => `${k} ${Math.round(v)} px`);
        if (short.length) fails.push(`${desc(t)} (${fam}): its focus ring does not surround it (${short.join(', ')} short)`);
        // an ancestor that clips (overflow other than visible, paint containment, content-visibility) must not cut the ring
        for (let a = g.el.parentElement; a && a !== document.body; a = a.parentElement) {
          const s = getComputedStyle(a);
          const paint = /paint|strict|content/.test(s.contain) || s.contentVisibility === 'auto';
          const cx = paint || s.overflowX !== 'visible';
          const cy = paint || s.overflowY !== 'visible';
          if (!cx && !cy) continue;
          const A = a.getBoundingClientRect();
          const inner = { left: A.left + px(s.borderLeftWidth), top: A.top + px(s.borderTopWidth), right: A.right - px(s.borderRightWidth), bottom: A.bottom - px(s.borderBottomWidth) };
          const cut = { left: cx ? inner.left - g.outer.left : 0, right: cx ? g.outer.right - inner.right : 0, top: cy ? inner.top - g.outer.top : 0, bottom: cy ? g.outer.bottom - inner.bottom : 0 };
          const lost = Object.entries(cut).filter(([, v]) => v > 1).map(([k, v]) => `${k} ${Math.round(v)} px`);
          if (lost.length) { fails.push(`${desc(t)} (${fam}): its focus ring is cut by ${desc(a)}, which clips (${lost.join(', ')} lost): a partial ring`); break; }
        }
        // the ring against what is behind it (3:1, WCAG 1.4.11): the element's own surface for a ring inside, its parent's outside
        const ratio = contrast(g.color.slice(0, 3).concat(1), behind(g.inset ? g.el : g.el.parentElement));
        if (ratio < 3 - 0.005) fails.push(`${desc(t)} (${fam}): focus ring contrast ${ratio.toFixed(2)}:1 against its background, below 3:1`);
      }
      return [...new Set(fails)];
    });
    out.push(...focus);
  }
  if (hoverShadows.size > 1) out.push(`the hovered controls and tags do not share one shadow (--state-hover-shadow): ${[...hoverShadows].map(([s, e]) => `${e}: ${s}`).join(' | ')}`);
  return out;
}

const CHECKS = [
  { id: 'a', title: 'no empty cell is visible in a grid', run: checkGrids },
  { id: 'b', title: 'the head of a panel is flush with its frame', run: checkPanels },
  { id: 'c', title: 'the focus ring covers the whole control (search field and button included)', run: checkFocus },
  { id: 'd', title: 'corners: controls = --radius, tags = --radius-pill, nothing rounded when --radius is 0', run: checkRadius },
  { id: 'e', title: 'the hover fill of a list item, a row or a tile covers all of it', run: checkHover },
  { id: 'h', title: 'hover and focus states: the whole element, one ring of --focus-ring-width, never cut, AA contrast', run: checkStates },
] as const;

for (const scheme of SCHEMES) {
  for (const width of WIDTHS) {
    test.describe(`visual checks, ${scheme}, ${width} px`, () => {
      test.use({ viewport: { width, height: 900 }, colorScheme: scheme });
      for (const c of CHECKS) {
        test(`(${c.id}) ${c.title}`, async ({ page }) => {
          test.slow();
          const failures: string[] = [];
          for (const p of PAGES) {
            (p as { setup?: () => void }).setup?.();
            await open(page, p.path, scheme);
            await install(page);
            for (const f of await c.run(page)) failures.push(`[${p.name}] ${f}`);
          }
          expect(failures, `B6-5 (${c.id}) ${c.title}, theme ${THEME}, ${scheme} ${width} px:\n${failures.join('\n')}`).toEqual([]);
        });
      }
    });
  }
}

// ---- (f) the same header on every page type (B6-4) -------------------------------------------------------------------------------------

const firstTag = (tzif.tags as string[])[0] ?? 'ada';
const HEADER_PAGES = [
  { name: 'home', path: '' },
  { name: 'crate', path: 'crates/tzif.html' },
  { name: 'crates list', path: 'crates.html' },
  { name: 'release', path: `crates/tzif/${tzif.versions[0].version}.html` },
  { name: 'tags', path: 'tags.html' },
  { name: 'tag', path: `tags/${encodeURIComponent(firstTag)}.html` },
  { name: 'docs', path: 'docs/' },
  { name: '404', path: '404.html' },
];

/** The accessible structure of the site header, outside its search: links (name and resolved URL), named navigations, named groups and
 *  their buttons, in document order. aria-current and the search region (CDC G4/G5: on some pages only) are left out. */
const headerSignature = (page: Page) => page.evaluate(() => {
  const h = document.querySelector('body header') ?? document.querySelector('[role="banner"]');
  if (!h) return ['(no header)'];
  const out: string[] = [];
  const name = (e: Element) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim().replace(/\s+/g, ' ').split(':')[0];
  for (const e of h.querySelectorAll('a[href], nav, [role="group"], button')) {
    if (e.closest('[role="search"], form')) continue;
    if (e.matches('a')) out.push(`link "${name(e)}" -> ${new URL((e as HTMLAnchorElement).getAttribute('href')!, location.href).href}`);
    else if (e.matches('nav')) out.push(`navigation "${e.getAttribute('aria-label') ?? ''}"`);
    else if (e.matches('[role="group"]')) out.push(`group "${name(e)}"`);
    else out.push(`button "${name(e)}"`);
  }
  return out;
});

test('(f) the header is the same on every page type: home, crate, list, release, tags, tag, docs, 404', async ({ page }) => {
  const sigs: { name: string; sig: string[] }[] = [];
  for (const p of HEADER_PAGES) {
    await page.goto(SUB + p.path, { waitUntil: 'networkidle' });
    sigs.push({ name: p.name, sig: await headerSignature(page) });
  }
  const ref = sigs[0]!;
  const diffs = sigs.slice(1).filter((s) => JSON.stringify(s.sig) !== JSON.stringify(ref.sig))
    .map((s) => `[${s.name}] differs from [${ref.name}]:\n  only on ${s.name}: ${s.sig.filter((x) => !ref.sig.includes(x)).join(' | ') || '-'}\n  missing: ${ref.sig.filter((x) => !s.sig.includes(x)).join(' | ') || '-'}`);
  expect(ref.sig.length, 'the home header has links').toBeGreaterThan(5);
  expect(diffs, `B6-5 (f) the header differs between page types, theme ${THEME}:\n${diffs.join('\n')}`).toEqual([]);
});

// ---- (g) static lint of the theme's files ------------------------------------------------------------------------------------------------

test('(g) the theme\'s files hold no literal colour and no px length but 0/1px/2px outside its token files (tokens.css, or the sources it declares in theme.ts `lint`)', async () => {
  const r = await lintTheme(THEME);
  console.log(formatLint(THEME, r).split('\n')[0]);
  expect(r.violations, `B6-5 (g) ${formatLint(THEME, r)}`).toEqual([]);
});
