<!-- Kit B6-3 `ThemeToggle`: the Light / Dark / System switch (CDC G6). Static markup driven by public/assets/site.js (it shows the group,
     sets aria-pressed and the accessible name "Theme: …"); hidden without JS, where the note says the site follows the system (decision 23).
     Joined segments in one frame: corner --radius on the outer corners only, hover fill --hover-bg, the pressed one on --active-bg with the
     --active-indicator bar under it. Example: <ThemeToggle /> (one per page, in the Shell's header). -->
<script lang="ts">
  import { cn } from '../../../utils.ts';

  let { class: className }: { class?: string } = $props();
  const CHOICES = [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']] as const;
</script>

<p class="text-muted-foreground text-xs" data-theme-note>Theme: follows your system</p>
<div role="group" aria-label="Theme: System" data-theme-group data-req="G6" data-slot="theme-toggle" data-joined hidden class={cn('border-border inline-flex shrink-0 rounded-md border text-sm', className)}>
  {#each CHOICES as [v, l] (v)}
    <button type="button" data-theme-choice={v} aria-pressed={v === 'system' ? 'true' : 'false'}
      class="focus-ring-inset hover:bg-hover aria-pressed:bg-active aria-pressed:text-foreground aria-pressed:indicator-b min-h-7 px-2.5 py-1 first:rounded-l-md last:rounded-r-md aria-pressed:font-semibold">{l}</button>
  {/each}
</div>
