// No-flash theme bootstrap, an EXTERNAL script (no inline code, so the CSP needs no hash for it). Loaded by src/layouts/Base.astro
// in <head>, synchronously (no defer/async): it runs before the body is painted. The choice is Light, Dark or System (default):
// localStorage 'alire-theme' holds 'light' | 'dark'; anything else, or no storage, is System. It sets
//   data-theme-pref = the choice (light | dark | system), data-theme = the theme in force (light | dark; System follows the OS).
// Without JS <html> carries neither attribute and src/styles/global.css follows prefers-color-scheme (System). assets/site.js owns the
// buttons, the live follow of the OS setting and the other tabs; keep this file tiny and dependency-free.
(function () {
  var d = document.documentElement, p = null;
  try { p = localStorage.getItem('alire-theme'); } catch (e) { /* storage blocked: System */ }
  if (p !== 'light' && p !== 'dark') p = 'system';
  var dark = p === 'dark' || (p === 'system' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  d.setAttribute('data-theme-pref', p);
  d.setAttribute('data-theme', dark ? 'dark' : 'light');
  // JS is on: class `js` on <html> before the first paint, so CSS (global.css, [data-needs-js] / [data-no-js]) shows the JS-only search form
  // and hides the no-JS note without a flash. And the reader's edits of a search box made before its island mounts are flagged
  // (data-dirty): the island then keeps the box's current value, even empty, over ?q= (CrateSearch.svelte, onMount).
  d.classList.add('js');
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t && t.name === 'q' && t.setAttribute) t.setAttribute('data-dirty', '');
  }, true);
})();
