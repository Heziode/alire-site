// Theme 20 · daisyUI lab, LAB ONLY (inlined in <head> by pages/Shell.astro after assets/theme-init.js, before the first paint): apply the
// lab's last state so a navigation does not flash the production theme. State written by lab/Lab.svelte in localStorage 'dz-lab-boot':
// { css: string, attrs: {name: value}, skins: {light, dark}, order: {sectionId: n} }. Never shipped in production.
(function () {
  var d = document.documentElement, s = null;
  try { s = JSON.parse(localStorage.getItem('dz-lab-boot') || 'null'); } catch (e) { s = null; }
  function skin() {
    var k = (s && s.skins) || { light: d.getAttribute('data-skin-light'), dark: d.getAttribute('data-skin-dark') };
    var mode = d.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    if (k[mode]) d.setAttribute('data-skin', k[mode]); else d.removeAttribute('data-skin');
  }
  if (s) {
    var st = document.createElement('style');
    st.id = 'dz-lab-theme';
    st.textContent = s.css || '';
    document.head.appendChild(st);
    for (var a in s.attrs || {}) d.setAttribute(a, s.attrs[a]);
    for (var o in s.order || {}) d.style.setProperty('--o-' + o, String(s.order[o]));
  }
  // variants shown for several values of one option (data-v="key:a|b"): their hide rule is built from the page (pages/Shell.astro has
  // the single-value rules)
  document.addEventListener('DOMContentLoaded', function () {
    var seen = {}, css = '';
    document.querySelectorAll('[data-v*="|"]').forEach(function (el) {
      var spec = el.getAttribute('data-v');
      if (seen[spec]) return;
      seen[spec] = 1;
      var i = spec.indexOf(':'), attr = 'data-l-' + spec.slice(0, i).replace(/\./g, '-').replace(/[A-Z]/g, function (c) { return '-' + c.toLowerCase(); });
      var not = spec.slice(i + 1).split('|').map(function (v) { return ':not([' + attr + '="' + v + '"])'; }).join('');
      css += 'html' + not + ' [data-v="' + spec + '"]{display:none!important}\n';
    });
    if (css) { var m = document.createElement('style'); m.id = 'dz-lab-multi'; m.textContent = css; document.head.appendChild(m); }
  });
  window.__dzBoot = function (next) { s = next; skin(); };
  skin();
  // the socle's light/dark switch rewrites data-theme: follow it with the skin of that mode's theme
  new MutationObserver(skin).observe(d, { attributes: true, attributeFilter: ['data-theme'] });
})();
