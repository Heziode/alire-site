// Site-wide progressive enhancement. Framework-free (crate pages ship ZERO framework JS).
// Loaded by src/layouts/Base.astro with `defer`. Everything here is optional: no-JS still works.
(function () {
  'use strict';
  var root = document.documentElement;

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
