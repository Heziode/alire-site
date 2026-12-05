// Pending page: reveal the staleness banner when the data is older than 6 h in the READER's clock. The snapshot is
// fetched during the site build, so its age is the age of the build: read from the footer's built time (the page
// itself, no fetch). The server already shows a separate notice when the live refresh failed. Vanilla, same-origin,
// no innerHTML.
(function () {
  'use strict';
  var time = document.querySelector('[data-freshness] time[data-volatile="built"]');
  var banner = document.getElementById('pending-stale');
  if (!time || !banner) return;
  var iso = time.getAttribute('datetime');
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(iso)) return;
  var at = Date.parse(iso);
  if (isNaN(at)) return;
  if (Date.now() - at > 6 * 60 * 60 * 1000) banner.hidden = false;
})();
