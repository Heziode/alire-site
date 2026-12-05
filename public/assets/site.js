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

  // ---- Theme toggle (light default; choice persisted) ----
  function current() { return root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; }
  function paint(btn) { btn.setAttribute('aria-pressed', current() === 'dark' ? 'true' : 'false'); }
  var toggles = document.querySelectorAll('[data-theme-toggle]');
  toggles.forEach(function (btn) {
    paint(btn);
    btn.addEventListener('click', function () {
      var next = current() === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('alire-theme', next); } catch (e) { /* private mode: session-only */ }
      toggles.forEach(paint);
    });
  });

  // ---- Freshness: footer "Index synced <rel> (<sha>) · built <rel>" + staleness banner ----
  // The footer HTML carries the ABSOLUTE times (no-JS text, doc 11:235) in <time data-volatile="synced|built">;
  // this rewrites each to relative text (absolute kept in title) and measures the banner from the built time in
  // the page itself: no fetch. Thresholds mirror config/thresholds.toml (banner_amber_hours, banner_red_days);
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
    if (ms < HOUR) return Math.round(ms / 60000) + ' min ago';
    if (ms < 2 * DAY) return Math.round(ms / HOUR) + ' h ago';
    return Math.round(ms / DAY) + ' d ago';
  }
  var RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
  function stamp(v) { return typeof v === 'string' && RFC3339.test(v) && !isNaN(Date.parse(v)) ? Date.parse(v) : NaN; }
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

  // ---- "/" focuses the header search (the /crates island handles its own shortcut) ----
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== '/' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (document.querySelector('[role="combobox"]')) return;
    var t = ev.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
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
    function say(msg) { if (status) status.textContent = msg; }
    if (!navigator.clipboard || !navigator.clipboard.writeText) return; // no Clipboard API (insecure context): the button stays hidden
    btn.hidden = false;
    btn.addEventListener('click', function () {
      say('');
      fetch(btn.getAttribute('data-copy-md'))
        .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.text(); })
        .then(function (text) { return navigator.clipboard.writeText(text); })
        .then(function () { say('Copied the README as Markdown.'); },
              function () { say('Could not copy the README.'); });
    });
  });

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
