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
  var entries = [].slice.call(root.querySelectorAll('section[data-group] li')).map(function (li) {
    var a = li.querySelector('a');
    // the label is the link's first text node; an address-bearing tag is no link: it has no label here, so no filter matches it
    return { li: li, tag: a && a.firstChild ? String(a.firstChild.nodeValue).trim().toLowerCase() : null };
  });
  var groups = [].slice.call(root.querySelectorAll('section[data-group]'));
  var folds = [].slice.call(root.querySelectorAll('details'));
  var opened = [];

  function anyShown(el) { return el.querySelector('li:not([hidden])') !== null; }

  function apply() {
    var q = input.value.trim().toLowerCase();
    entries.forEach(function (e) { e.li.hidden = q !== '' && (e.tag === null || e.tag.indexOf(q) === -1); });
    folds.forEach(function (d) {
      var hit = q !== '' && anyShown(d);
      d.hidden = q !== '' && !hit;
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
