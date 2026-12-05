// Pending page: reveal the staleness banner when the snapshot is older than 6 h in the READER's clock.
// The server already renders it visible when the snapshot was stale at build time. Vanilla, same-origin, no innerHTML.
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
