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
    arrange();
    aside();
    new MutationObserver(aside).observe(d, { attributes: true });
    var raf = 0;
    window.addEventListener('resize', function () { cancelAnimationFrame(raf); raf = requestAnimationFrame(aside); });
  });
  // F5-1 the crate aside (and .dz-crate-prim) is `hidden` while none of its blocks shows (the lab renders every variant; production does
  // not emit an empty one, parts/CrateFrame.astro), and the aside is named after the blocks it shows (the names of CrateFrame's list)
  function aside() {
    var shown = function (e) {
      if (getComputedStyle(e).display === 'contents') return Array.prototype.some.call(e.children, shown);
      return e.checkVisibility();
    };
    document.querySelectorAll('.dz-crate-aside, .dz-crate-prim').forEach(function (el) { el.hidden = false; });
    document.querySelectorAll('.dz-crate-aside, .dz-crate-prim').forEach(function (el) {
      var parts = [];
      Array.prototype.forEach.call(el.children, function (c) {
        if (!shown(c)) return;
        var p = c.matches('.dz-install-at') ? 'install' : c.querySelector('[data-facts]') ? 'facts' : c.matches('.dz-rail-tags') ? 'tags'
          : c.querySelector('[data-relations]') ? 'dependencies and dependents'
          : c.matches('[aria-labelledby="rail-versions"]') ? 'earlier versions' : 'people';
        if (parts.indexOf(p) < 0) parts.push(p);
      });
      el.hidden = parts.length === 0;
      if (el.matches('aside')) {
        var name = parts.indexOf('facts') >= 0 || !parts.length ? 'Crate facts' : parts.join(', ').replace(/^./, function (ch) { return ch.toUpperCase(); });
        if (el.getAttribute('aria-label') !== name) el.setAttribute('aria-label', name);
      }
    });
  }
  window.__dzAside = aside;
  // S3-4 / S3-9: the home blocks are moved in the DOM into the lab's order (--o-<id> on <html>), so the tab order is the visual order, and
  // the first two consecutive visible half-width blocks get data-pair="a" / "b" (home.pairRatio); production renders both at build time
  function arrange() {
    var g = document.querySelector('.dz-grid');
    if (!g) return;
    var items = Array.prototype.filter.call(g.children, function (e) { return e.hasAttribute('data-sec'); });
    items.forEach(function (e, i) { if (!e.hasAttribute('data-i')) e.setAttribute('data-i', String(i)); });
    var at = function (e) { var v = d.style.getPropertyValue('--o-' + e.getAttribute('data-sec')); return v === '' ? +e.getAttribute('data-i') : +v; };
    items.sort(function (a, b) { return at(a) - at(b); }).forEach(function (e) { g.appendChild(e); });
    var hide = ' ' + (d.getAttribute('data-l-hide') || '') + ' ', full = ' ' + (d.getAttribute('data-l-full') || '') + ' ';
    // a block on but hidden by the theme's CSS (R5-2: the quickstart block where the hero holds "Start a project") is not visible either
    var vis = items.filter(function (e) { return hide.indexOf(' ' + e.getAttribute('data-sec') + ' ') < 0 && getComputedStyle(e).display !== 'none'; });
    var half = function (e) { return e && full.indexOf(' ' + e.getAttribute('data-sec') + ' ') < 0; };
    items.forEach(function (e) { e.removeAttribute('data-pair'); });
    for (var i = 0; i < vis.length - 1; i++) if (half(vis[i]) && half(vis[i + 1])) { vis[i].setAttribute('data-pair', 'a'); vis[i + 1].setAttribute('data-pair', 'b'); break; }
  }
  window.__dzArrange = arrange;
  window.__dzBoot = function (next) { s = next; skin(); };
  skin();
  // the socle's light/dark switch rewrites data-theme: follow it with the skin of that mode's theme
  new MutationObserver(skin).observe(d, { attributes: true, attributeFilter: ['data-theme'] });
})();
