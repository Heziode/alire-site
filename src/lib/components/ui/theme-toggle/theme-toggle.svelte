<!-- Kit `ThemeToggle` (lot HC, CDC G6): ONE icon button shows the choice in force (Light / Dark / System) and opens a menu of three
     `menuitemradio` items (WAI-ARIA APG menu button). Static markup driven by public/assets/site.js: the script shows the wrapper, sets
     aria-expanded, the accessible name ("Theme: System (dark in use)"), aria-checked, and runs the keyboard model (arrows, Home, End, Escape,
     Tab closes). Hidden without JS, where the note says the site follows the system (decision 23). The icon follows <html data-theme-pref>
     in CSS (global.css), so it needs no script. Example: <ThemeToggle /> (one per page, in the Shell's header). -->
<script lang="ts">
  import { cn } from '../../../utils.ts';

  let { class: className }: { class?: string } = $props();
  const CHOICES = [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']] as const;
</script>

<p class="text-muted-foreground text-xs" data-no-js data-theme-note>Theme: follows your system</p>
<div data-needs-js data-theme-menu data-req="G6" data-slot="theme-toggle" class={cn('relative inline-flex shrink-0', className)}>
  <button type="button" data-theme-trigger data-slot="theme-menu-trigger" aria-haspopup="menu" aria-expanded="false" aria-controls="theme-menu" aria-label="Theme: System"
    class="focus-ring state-control aria-expanded:bg-active text-foreground border-border bg-control inline-flex size-7 items-center justify-center rounded-md border">
    <svg data-icon="light" class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" /></svg>
    <svg data-icon="dark" class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" /></svg>
    <svg data-icon="system" class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><rect width="20" height="14" x="2" y="3" rx="2" /><path d="M8 21h8M12 17v4" /></svg>
  </button>
  <ul id="theme-menu" role="menu" aria-label="Theme" data-theme-list hidden
    class="border-border bg-popover shadow-md absolute top-full right-0 z-50 mt-1 flex min-w-36 flex-col gap-0.5 rounded-md border p-1">
    {#each CHOICES as [v, l] (v)}
      <li role="none">
        <button type="button" role="menuitemradio" aria-checked={v === 'system' ? 'true' : 'false'} tabindex="-1" data-theme-choice={v}
          class="focus-ring state-cell aria-checked:bg-active aria-checked:indicator-l text-foreground flex w-full items-center rounded-sm px-2.5 py-1.5 text-left text-sm aria-checked:font-semibold">{l}</button>
      </li>
    {/each}
  </ul>
</div>
