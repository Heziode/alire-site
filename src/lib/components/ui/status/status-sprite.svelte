<!-- Kit B7-5 `StatusSprite`: the five result icons (drawn, one stroke), referenced by every `Status` of the page (<use href="#status-…">).
     Render it ONCE per page that shows a Status, before or after them (the socle's Builds page does). Decorative: hidden from the tree. -->
<svg data-slot="status-sprite" aria-hidden="true" focusable="false" width="0" height="0" class="absolute size-0 overflow-hidden">
  <defs>
    <symbol id="status-ok" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6.25" /><path d="M5.2 8.3l1.9 1.9 3.7-3.9" /></symbol>
    <symbol id="status-fail" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><circle cx="8" cy="8" r="6.25" /><path d="M5.9 5.9l4.2 4.2M10.1 5.9l-4.2 4.2" /></symbol>
    <symbol id="status-warn" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M8 1.9l6.3 11.4H1.7z" /><path d="M8 6.4v3.1M8 11.4v.1" /></symbol>
    <symbol id="status-untested" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><circle cx="8" cy="8" r="6.25" stroke-dasharray="2.2 2.7" /></symbol>
    <symbol id="status-unknown" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6.25" /><path d="M8 4.8V8l2.2 1.5" /></symbol>
  </defs>
</svg>
