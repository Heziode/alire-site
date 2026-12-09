// /tags.html: progressive enhancement, a filter box over the tags already in the page (no fetch). It hides the entries
// that do not match, opens the "Rare tags" <details> that hold a match (and closes those it opened when the filter is
// cleared), shows an empty state and keeps a live count (aria-live) up to date. Vanilla, same-origin; only the `hidden`
// and `open` properties and textContent are written (no HTML-injection sink).
(function () {
  'use strict';
  var root = document.getElementById('tags-browse');
  var box = document.getElementById('tags-filter');
  var input = document.getElementById('tags-filter-input');
  var status = document.getElementById('tags-status');
  var empty = document.getElementById('tags-empty');
  var strip = document.getElementById('tags-az');
  if (!root || !box || !input || !status || !empty) return;
  var total = Number(status.getAttribute('data-total'));
  // The label of an entry is the text nodes directly under its link or span (Parts output): an address, only ever a
  // button, is never part of it, so an address-bearing tag matches on its visible text and nothing else.
  function labelOf(li) {
    var host = li.firstElementChild;
    if (!host) return '';
    var t = '';
    for (var n = host.firstChild; n; n = n.nextSibling) if (n.nodeType === 3) t += n.nodeValue;
    return t.trim().toLowerCase();
  }
  var entries = [].slice.call(root.querySelectorAll('section[data-group] li')).map(function (li) { return { li: li, tag: labelOf(li) }; });
  var groups = [].slice.call(root.querySelectorAll('section[data-group]'));
  var folds = [].slice.call(root.querySelectorAll('details'));
  var opened = [];

  function anyShown(el) { return el.querySelector('li:not([hidden])') !== null; }

  function apply() {
    var q = input.value.trim().toLowerCase();
    entries.forEach(function (e) { e.li.hidden = q !== '' && (e.tag.indexOf(q) === -1); });
    folds.forEach(function (d) {
      var hit = q !== '' && anyShown(d);
      d.hidden = q !== '' && !hit;
      var c = d.querySelector('[data-n]');
      if (c) c.textContent = q === '' ? c.getAttribute('data-n') : String(d.querySelectorAll('li:not([hidden])').length);
      var i = opened.indexOf(d);
      if (hit && !d.open) { d.open = true; opened.push(d); }
      else if (!hit && i !== -1) { d.open = false; opened.splice(i, 1); }
    });
    groups.forEach(function (g) { g.hidden = q !== '' && !anyShown(g); });
    if (strip) strip.hidden = q !== '';
    var n = 0;
    [].forEach.call(root.querySelectorAll('section[data-group="letter"] li:not([hidden])'), function () { n++; });
    empty.hidden = q === '' || n > 0;
    status.textContent = q === ''
      ? total.toLocaleString('en-US') + ' tags'
      : n.toLocaleString('en-US') + ' of ' + total.toLocaleString('en-US') + (n === 1 ? ' tag matches' : ' tags match');
  }

  box.hidden = false;
  input.addEventListener('input', apply);
  apply();
})();
