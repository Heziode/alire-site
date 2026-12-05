// Pending page: reveal the staleness banner when the SNAPSHOT is older than 6 h in the READER's clock (P4). The age is
// measured from the snapshot's own fetch time, read from the page's <time id="pending-snapshot"> (no fetch), never
// from the footer's build time: a cached fallback snapshot re-published by a fresh build is still old. The server
// already renders the banner visible when the snapshot was stale at fetch time; this script only ever reveals it.
// Vanilla, same-origin, no HTML-injection sink (only the `hidden` property is written).
(function () {
  'use strict';
  var time = document.getElementById('pending-snapshot');
  var banner = document.getElementById('pending-stale');
  if (!time || !banner) return;
  var iso = time.getAttribute('datetime');
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(iso)) return;
  var at = Date.parse(iso);
  if (isNaN(at)) return;
  if (Date.now() - at > 6 * 60 * 60 * 1000) banner.hidden = false;
})();
