// Site-wide progressive enhancement. Framework-free (crate pages ship ZERO framework JS).
// Loaded by src/layouts/Base.astro with `defer`. Everything here is optional: no-JS still works.
(function () {
  'use strict';
  var root = document.documentElement;

  // ---- Header wordmark: folds ("alr") once scrolled past 8 px, unfolds ("alire") only at the real top ----
  // Hysteresis: between 1 and 8 px the current state is kept, so jitter near the threshold never reverses the
  // transition; scrollY <= 0 (incl. negative overscroll) is the top.
  function fold() {
    var y = window.scrollY;
    if (y > 8 || y <= 0) root.classList.toggle('wm-folded', y > 8);
  }
  window.addEventListener('scroll', fold, { passive: true });
  fold();

  // ---- Theme control: Light / Dark / System (default). assets/theme-init.js applied the stored choice before first paint ----
  // The choice is persisted in localStorage 'alire-theme' ('light' | 'dark'; System removes the key). On System the theme in force follows
  // prefers-color-scheme live, and a change made in another tab is picked up (storage event). The group is hidden without JS, where
  // the site is on System by itself (CSS media query). Its accessible name states the state: "Theme: System (dark in use)".
  var darkQuery = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  var PREFS = ['light', 'dark', 'system'];
  function pref() { var p = root.getAttribute('data-theme-pref'); return PREFS.indexOf(p) >= 0 ? p : 'system'; }
  function apply(p) {
    var dark = p === 'dark' || (p === 'system' && darkQuery && darkQuery.matches);
    root.setAttribute('data-theme-pref', p);
    root.setAttribute('data-theme', dark ? 'dark' : 'light');
    document.querySelectorAll('[data-theme-menu]').forEach(function (m) {
      var t = m.querySelector('[data-theme-trigger]');
      if (t) t.setAttribute('aria-label', 'Theme: ' + p.charAt(0).toUpperCase() + p.slice(1) + (p === 'system' ? ' (' + (dark ? 'dark' : 'light') + ' in use)' : ''));
      m.querySelectorAll('[data-theme-choice]').forEach(function (b) { b.setAttribute('aria-checked', b.getAttribute('data-theme-choice') === p ? 'true' : 'false'); });
    });
  }
  // A Light / Dark change cross-fades inside a View Transition (the look is in global.css, its timing in tokens.css) when the API exists and
  // reduced motion is not requested; otherwise the change is instant. The stored choice is written first, so a failed transition loses nothing.
  function choose(p) {
    try { if (p === 'system') localStorage.removeItem('alire-theme'); else localStorage.setItem('alire-theme', p); } catch (e) { /* private mode: session-only */ }
    var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (document.startViewTransition && !still) document.startViewTransition(function () { apply(p); });
    else apply(p);
  }
  // Without JS the header says what the site does (follows the system); with JS the icon button replaces that sentence.
  document.querySelectorAll('[data-theme-note]').forEach(function (n) { n.hidden = true; });

  // The control is an APG menu button: the trigger opens a menu of three menuitemradio items (Light, Dark, System). Arrows move (wrapping),
  // Home and End jump, Enter / Space choose (a native click), Escape closes and returns the focus to the trigger, Tab closes, and a click
  // outside closes. The items are not in the Tab order: the menu is entered with the trigger, as the pattern requires.
  function menuItems(m) { return Array.prototype.slice.call(m.querySelectorAll('[role="menuitemradio"]')); }
  function menuOpen(m) { return !m.querySelector('[data-theme-list]').hidden; }
  function openMenu(m, from) {
    var all = menuItems(m), checked = all.filter(function (b) { return b.getAttribute('aria-checked') === 'true'; })[0];
    m.querySelector('[data-theme-list]').hidden = false;
    m.querySelector('[data-theme-trigger]').setAttribute('aria-expanded', 'true');
    (from === 'last' ? all[all.length - 1] : checked || all[0]).focus();
  }
  function closeMenu(m, returnFocus) {
    m.querySelector('[data-theme-list]').hidden = true;
    m.querySelector('[data-theme-trigger]').setAttribute('aria-expanded', 'false');
    if (returnFocus) m.querySelector('[data-theme-trigger]').focus();
  }
  function stepMenu(m, key) {
    var all = menuItems(m), i = all.indexOf(document.activeElement);
    if (key === 'ArrowDown') i = (i + 1) % all.length;
    else if (key === 'ArrowUp') i = i <= 0 ? all.length - 1 : i - 1;
    else if (key === 'Home') i = 0;
    else i = all.length - 1;
    all[i].focus();
  }
  document.querySelectorAll('[data-theme-menu]').forEach(function (m) {
    var trig = m.querySelector('[data-theme-trigger]'), list = m.querySelector('[data-theme-list]');
    m.hidden = false;
    trig.addEventListener('click', function () { if (menuOpen(m)) closeMenu(m, false); else openMenu(m, 'checked'); });
    trig.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      openMenu(m, e.key === 'ArrowUp' ? 'last' : 'checked');
    });
    list.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') { e.preventDefault(); stepMenu(m, e.key); }
      else if (e.key === 'Escape') { e.preventDefault(); closeMenu(m, true); }
      // Tab / Shift+Tab: the focus goes back to the trigger FIRST (the list is hidden only after it has the focus), then the browser's own
      // Tab order runs from the trigger: the next control, or the previous one with Shift. No preventDefault.
      else if (e.key === 'Tab') closeMenu(m, true);
    });
    menuItems(m).forEach(function (b) {
      b.addEventListener('click', function () { choose(b.getAttribute('data-theme-choice')); closeMenu(m, true); });
    });
  });
  document.addEventListener('click', function (e) {
    document.querySelectorAll('[data-theme-menu]').forEach(function (m) { if (menuOpen(m) && !m.contains(e.target)) closeMenu(m, false); });
  });
  // The site header wraps on narrow screens, so its height is read and given to CSS as --site-header-h: the README's sticky bar and anchors clear it.
  var siteHeader = document.querySelector('header');
  if (siteHeader && window.ResizeObserver) {
    new ResizeObserver(function () { document.documentElement.style.setProperty('--site-header-h', siteHeader.offsetHeight + 'px'); }).observe(siteHeader);
  }
  apply(pref());
  if (darkQuery) {
    var follow = function () { if (pref() === 'system') apply('system'); };
    if (darkQuery.addEventListener) darkQuery.addEventListener('change', follow); else if (darkQuery.addListener) darkQuery.addListener(follow);
  }
  window.addEventListener('storage', function (ev) {
    if (ev.key !== 'alire-theme' && ev.key !== null) return;
    var v = null;
    try { v = localStorage.getItem('alire-theme'); } catch (e) { /* ignore */ }
    apply(v === 'light' || v === 'dark' ? v : 'system');
  });

  // ---- Freshness (/status.html only, D-J45): "Built <rel>", "Index synced <rel>" + staleness banner ----
  // The "This build" section of the status page carries the ABSOLUTE times (no-JS text, doc 11:235) in
  // <time data-volatile="synced|built">; this rewrites each to relative text (absolute kept in title) and measures the
  // banner from the built time in the page itself: no fetch. Other pages have neither the times nor the banner element,
  // so this does nothing there (the pending page's own banner is server-rendered from its input age). Thresholds mirror config/thresholds.toml (banner_amber_hours, banner_red_days);
  // tests/unit/freshness.test.mts fails when they diverge. The banner reference is built_at (doc 11:347,
  // criterion 5: "Setting built_at back 40 h ... shows the amber banner"), not the sync or index commit date.
  // A <time> whose datetime is not RFC 3339 UTC seconds is left untouched; no valid built time: no banner.
  var BANNER_AMBER_HOURS = 36;
  var BANNER_RED_DAYS = 7;
  var HOUR = 3600000;
  var DAY = 24 * HOUR;
  function relText(ms) {
    if (ms < 0) return 'in the future';
    if (ms < 90000) return 'just now';
    // the long form, like every other relative date of the site (relPhrase below; UX audit T1)
    function ago(n, unit) { return n + ' ' + unit + (n === 1 ? '' : 's') + ' ago'; }
    if (ms < HOUR) return ago(Math.round(ms / 60000), 'minute');
    if (ms < 2 * DAY) return ago(Math.round(ms / HOUR), 'hour');
    return ago(Math.round(ms / DAY), 'day');
  }
  var RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
  function stamp(v) { return typeof v === 'string' && RFC3339.test(v) && !isNaN(Date.parse(v)) ? Date.parse(v) : NaN; }
  // ---- Relative dates (D-J33): every <time data-relative> from components/Time.astro ----
  // The build emits the ABSOLUTE date (deterministic, D15) with its UTC instant in `title`; here the visible text becomes
  // "3 days ago" (English, Intl.RelativeTimeFormat) and the title is kept. No Intl or an unparsable datetime: untouched.
  // A day (2026-12-05), a UTC instant (…T10:00:00Z) or an instant with an offset (2024-10-24T16:48:08+02:00, the index's git
  // dates). Calendar fields are checked by a round trip (Date.UTC normalises 2026-02-30 to March 2, so the fields must come
  // back unchanged), like src/lib/dates.ts isIsoSeconds/utcTitle; NaN (element left untouched) for anything else.
  var INSTANT = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(?:Z|([+-])(\d{2}):(\d{2})))?$/;
  function instant(v) {
    var m = typeof v === 'string' ? INSTANT.exec(v) : null;
    if (!m) return NaN;
    var y = +m[1], mo = +m[2], d = +m[3], h = +(m[4] || 0), mi = +(m[5] || 0), se = +(m[6] || 0);
    var local = Date.UTC(y, mo - 1, d, h, mi, se);
    var c = new Date(local);
    if (c.getUTCFullYear() !== y || c.getUTCMonth() !== mo - 1 || c.getUTCDate() !== d || c.getUTCHours() !== h || c.getUTCMinutes() !== mi || c.getUTCSeconds() !== se) return NaN;
    if (m[7] === undefined) return local;
    var oh = +m[8], om = +m[9];
    if (oh > 23 || om > 59) return NaN;
    return local - (m[7] === '-' ? -1 : 1) * (oh * 60 + om) * 60000;
  }
  var MONTH = 30.4375 * DAY;
  var RTF = typeof Intl !== 'undefined' && Intl.RelativeTimeFormat ? new Intl.RelativeTimeFormat('en', { numeric: 'always' }) : null;
  function relPhrase(ms) {
    var abs = Math.abs(ms);
    if (abs < 60000) return 'just now';
    var sign = ms < 0 ? 1 : -1; // past = negative
    var n, unit;
    if (abs < HOUR) { n = Math.floor(abs / 60000); unit = 'minute'; }
    else if (abs < DAY) { n = Math.floor(abs / HOUR); unit = 'hour'; }
    else if (abs < 30 * DAY) { n = Math.floor(abs / DAY); unit = 'day'; }
    else if (abs < 365 * DAY) { n = Math.max(1, Math.floor(abs / MONTH)); unit = 'month'; }
    else { n = Math.floor(abs / (365 * DAY)); unit = 'year'; }
    return RTF.format(sign * n, unit);
  }
  (function relativeDates() {
    if (!RTF) return;
    var now = Date.now();
    document.querySelectorAll('time[data-relative]').forEach(function (t) {
      var ms = instant(t.getAttribute('datetime'));
      if (isNaN(ms)) return;
      t.textContent = relPhrase(now - ms);
      // The exact UTC day stays visible next to the relative phrase (owner decision 1; touch and keyboard users have no tooltip):
      // "6 months ago (2026-06-08)". The <time> keeps its datetime and title; the day is a sibling, so it is not part of the <time> text.
      var exact = document.createElement('span');
      exact.className = 'exact-date text-muted-foreground';
      exact.textContent = ' (' + new Date(ms).toISOString().slice(0, 10) + ')';
      t.insertAdjacentElement('afterend', exact);
    });
  })();
  (function freshness() {
    var now = Date.now();
    var built = NaN;
    document.querySelectorAll('[data-freshness] time[data-volatile]').forEach(function (t) {
      var iso = t.getAttribute('datetime');
      var ms = stamp(iso);
      if (isNaN(ms)) return;
      if (t.getAttribute('data-volatile') === 'built') built = ms;
      t.setAttribute('title', iso);
      t.textContent = relText(now - ms);
    });
    var banner = document.getElementById('freshness-banner');
    if (!banner || isNaN(built)) return;
    var age = now - built;
    var level = age >= BANNER_RED_DAYS * DAY ? 'red' : age >= BANNER_AMBER_HOURS * HOUR ? 'amber' : null;
    if (!level) return;
    banner.setAttribute('data-level', level);
    banner.textContent = level === 'red'
      ? 'This site was last rebuilt ' + relText(age) + '. Its data is stale and may no longer match the Alire index.'
      : 'This site was last rebuilt ' + relText(age) + '. Recent index changes may not be shown yet.';
    banner.hidden = false;
  })();

  // ---- Header search: "/" and Cmd+/ / Ctrl+/ focus it; the first interaction loads the live autocomplete ----
  // The header is a plain GET form to crates.html?q= (works with JS off). On the FIRST focus, pointerdown or keydown inside it
  // (the shortcut focuses it, so it counts) we import() the content-hashed _astro/header-search.<hash>.js (file name in the form's data-search-module), which swaps the form for the CrateSearch island
  // (header variant) and carries over the typed text and the focus. Until then no framework JS and no search index is
  // downloaded. If the import fails the plain form keeps working and the form gets data-search-error.
  // Shortcut owner: this file, on every page WITHOUT a page-level island (the home page and /crates.html carry an
  // <astro-island>: there the island's own handler owns "/" and Cmd/Ctrl+/ and this one stays out, so there is one handler).
  var siteScript = document.querySelector('script[src$="assets/site.js"]');
  var searchInput = document.querySelector('[data-site-search]');
  var searchForm = searchInput && searchInput.form;
  // Touch-only screens have no "/" key to press: the placeholder drops the shortcut hint there.
  if (searchInput && window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches) searchInput.placeholder = 'Search crates';
  if (searchForm && siteScript && siteScript.src && searchForm.getAttribute('data-search-module')) {
    // The entry is content-hashed; the build writes its file name into the page; it lives in _astro/ next to assets/ (any mount path works).
    // B7-1: `astro dev` never runs the post-build step that writes the hashed name over the placeholder (src/integrations/header-search.mjs):
    // there the attribute still holds the placeholder, and the entry is the source module, which Vite serves and compiles at
    // /src/lib/header-search.ts (dev serves the site at the root). Build and preview: the hashed chunk next to assets/. Same behaviour in
    // all three, whatever template (socle or theme Shell) wrote the form.
    var moduleName = searchForm.getAttribute('data-search-module');
    var moduleUrl = moduleName === '__HEADER_SEARCH_MODULE__'
      ? new URL('/src/lib/header-search.ts', location.origin).href
      : new URL('../_astro/' + moduleName, siteScript.src).href;
    // The swap replaces the focused input: during an IME composition it would discard the uncommitted text, so it waits for
    // compositionend (the committed value and selection then carry over).
    var composing = false;
    var afterComposition = null;
    searchForm.addEventListener('compositionstart', function () { composing = true; }, true);
    searchForm.addEventListener('compositionend', function () {
      composing = false;
      if (afterComposition) { var run = afterComposition; afterComposition = null; setTimeout(run, 0); }
    }, true);
    var upgrading = false;
    var upgrade = function () {
      if (upgrading) return;
      upgrading = true;
      ['focusin', 'pointerdown', 'keydown'].forEach(function (t) { searchForm.removeEventListener(t, upgrade, true); });
      import(moduleUrl)
        .then(function (m) {
          var swap = function () { m.upgrade(searchForm); };
          if (composing) afterComposition = swap; else swap();
        })
        .catch(function (e) { searchForm.setAttribute('data-search-error', String(e && e.message || e)); });
    };
    ['focusin', 'pointerdown', 'keydown'].forEach(function (t) { searchForm.addEventListener(t, upgrade, true); });
  }
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== '/' || ev.altKey) return;
    if (document.querySelector('astro-island')) return;
    var chord = ev.ctrlKey || ev.metaKey;
    var t = ev.target;
    // Cmd/Ctrl+/ work from anywhere, even inside another field; a bare "/" never hijacks typing.
    if (!chord && t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    var input = document.querySelector('[data-site-search]');
    if (!input) return;
    ev.preventDefault();
    input.focus();
    input.select();
  });

  // ---- "Copy as Markdown" (README section): hidden without JS; fetches the raw copy next to the page, then copies it ----
  // Feedback goes to the adjacent role=status (aria-live polite): success and failure are both announced.
  document.querySelectorAll('button[data-copy-md]').forEach(function (btn) {
    var status = btn.parentNode.querySelector('[data-copy-md-status]');
    var raw = btn.parentNode.querySelector('[data-copy-md-raw]');
    function say(msg) { if (status) status.textContent = msg; }
    if (!navigator.clipboard || !navigator.clipboard.writeText) return; // no Clipboard API (insecure context): the button stays hidden
    btn.hidden = false;
    if (raw) raw.hidden = true; // the plain link to the Markdown is the no-JS fallback of the button
    btn.addEventListener('click', function () {
      say('');
      fetch(btn.getAttribute('data-copy-md'))
        .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.text(); })
        .then(function (text) { return navigator.clipboard.writeText(text); })
        .then(function () { say('Copied the README as Markdown.'); },
              function () { say('Could not copy the README.'); });
    });
  });

  // ---- Copy buttons of the install commands (crate pages, InstallCard.astro): hidden without JS; shown with JS, Clipboard API or not ----
  // The command is in data-copy (the same text as the <code> next to it). Feedback: the button reads "Copied" for 2 s and the card's
  // role=status region announces the result (success and failure).
  // Also the badge Markdown buttons of the crate facts (FactsCard.astro, data-copy-scope): same feedback, the scope holds the status region.
  // B7-3, the kit's CopyButton (data-slot="copy-button"): its label is the [data-copy-label] span, its status region the span right after it
  // (else the scope's), the icon becomes a check while `data-copied` is set (global.css). When the clipboard refuses (no permission), the
  // element named by data-copy-target is selected so the reader copies it by hand.
  // Lot SB-4: without the Clipboard API (an http origin: the browser exposes navigator.clipboard only in a secure context) the button is
  // still shown; a click copies through document.execCommand('copy') on a temporary field outside the viewport (class copy-offscreen, no
  // style=""), then gives the same feedback. When that fails too, the command is selected and the region says to press Ctrl+C / ⌘C.
  function copyByCommand(text) {
    var field = document.createElement('textarea');
    field.className = 'copy-offscreen';
    field.setAttribute('readonly', ''); // no on-screen keyboard on a phone; focused for a moment, then removed (the focus goes back)
    field.tabIndex = -1;
    field.value = text;
    document.body.appendChild(field);
    var ok = false;
    try {
      field.focus({ preventScroll: true });
      field.select();
      field.setSelectionRange(0, text.length);
      ok = document.execCommand('copy') === true;
    } catch (e) { ok = false; }
    field.remove();
    return ok;
  }
  document.querySelectorAll('button[data-copy]').forEach(function (btn) {
    // the visible text: the kit's label span, else the first text node (server-rendered markup may hold comment nodes around it); the
    // sr-only span with the command stays
    var span = btn.querySelector('[data-copy-label]');
    var label = span ? span.firstChild : Array.prototype.filter.call(btn.childNodes, function (n) { return n.nodeType === 3 && n.nodeValue.trim() !== ''; })[0];
    var original = label ? label.nodeValue : 'Copy';
    var next = btn.nextElementSibling;
    var card = btn.closest('[data-install], [data-copy-scope]');
    var status = next && next.hasAttribute('data-copy-status') ? next : card && card.querySelector('[data-copy-status]');
    var timer = null;
    function done(ok, msg) {
      if (label && label.nodeType === 3) label.nodeValue = ok ? 'Copied' : original;
      btn.toggleAttribute('data-copied', ok);
      if (status) status.textContent = msg;
      clearTimeout(timer);
      timer = setTimeout(function () {
        if (label && label.nodeType === 3) label.nodeValue = original;
        btn.removeAttribute('data-copied');
      }, 2000);
    }
    function selectTarget() {
      var id = btn.getAttribute('data-copy-target');
      var el = id && document.getElementById(id);
      if (!el || !window.getSelection) return false;
      var range = document.createRange();
      range.selectNodeContents(el);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      return true;
    }
    function refused() {
      done(false, selectTarget()
        ? 'Could not copy automatically. The text is selected: press ' + (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘C' : 'Ctrl+C') + ' to copy it.'
        : 'Could not copy the command.');
    }
    btn.hidden = false;
    btn.addEventListener('click', function () {
      var cmd = btn.getAttribute('data-copy') || '';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(cmd).then(function () { done(true, 'Copied: ' + cmd); }, refused);
        return;
      }
      var ok = copyByCommand(cmd);
      btn.focus(); // the temporary field took the focus: give it back to the button
      if (ok) done(true, 'Copied: ' + cmd); else refused();
    });
  });

  // (The alr download box, B7-6, has its own script: components/AlrDownload.astro, the rules in src/lib/alr-download.ts, unit-tested.)

  // ---- Email reveal (anti-harvesting friction, not security) ----
  // Encoded at build time as rot18(base64(utf8(reverse(address)))). Decoded only on click.
  function rot18(s) {
    return s.replace(/[A-Za-z0-9]/g, function (c) {
      var code = c.charCodeAt(0);
      if (code >= 48 && code <= 57) return String.fromCharCode(48 + ((code - 48 + 5) % 10));
      var base = code >= 97 ? 97 : 65;
      return String.fromCharCode(base + ((code - base + 13) % 26));
    });
  }
  function decodeEmail(obf) {
    try {
      var bin = atob(rot18(obf));
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var s = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return Array.from(s).reverse().join('');
    } catch (e) { return null; }
  }
  document.querySelectorAll('button[data-email-obf]').forEach(function (btn) {
    btn.hidden = false;
    btn.addEventListener('click', function () {
      var addr = decodeEmail(btn.getAttribute('data-email-obf') || '');
      var out = document.createElement(addr ? 'a' : 'span');
      if (addr) { out.href = 'mailto:' + addr; out.textContent = addr; out.className = 'underline font-mono'; }
      else { out.textContent = '(address unavailable)'; }
      btn.replaceWith(out);
      if (addr) out.focus();
    });
  });
})();
