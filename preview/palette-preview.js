// PREVIEW ONLY (PUBLIC_PALETTE_PREVIEW=1 builds). Loaded synchronously in <head> by src/layouts/Base.astro, so the stored
// palette is on <html> before first paint (no flash). External file: no inline script, CSP stays 'self'.
(function () {
  'use strict';
  var KEY = 'alire-palette';
  var IDS = ['p0', 'p1', 'p2', 'p3', 'p0a'];
  var root = document.documentElement;
  var id = null;
  try { id = localStorage.getItem(KEY); } catch (e) { /* private mode: session-only */ }
  if (IDS.indexOf(id) < 0) id = 'p0';
  root.setAttribute('data-palette', id);

  function wire() {
    var sel = document.querySelector('[data-palette-select]');
    if (!sel) return;
    sel.value = id;
    sel.addEventListener('change', function () {
      if (IDS.indexOf(sel.value) < 0) return;
      id = sel.value;
      root.setAttribute('data-palette', id);
      try { localStorage.setItem(KEY, id); } catch (e) { /* session-only */ }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
})();
