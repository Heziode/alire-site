<!-- Kit B6-3 `SearchField`: a field and its button JOINED in one frame. The frame draws the border, the corner (--radius), the control
     shadow (--shadow-control) and the focus ring (focus-within-ring: --focus-ring-width, --ring) while anything inside has the focus, so the
     ring surrounds the field AND the button (B6-5 c). Put an <Input grouped /> (or any input with no frame of its own) inside.
     `button`: the label of the submit button ('' = none); `hideButton`: hide it when the list filters as you type (live).
     Example (Astro or Svelte):
       <SearchField button="Search"><Input grouped name="q" aria-label="Search crates" /></SearchField> -->
<script lang="ts" module>
  /** The frame (exported for islands that build the same markup). */
  export const searchFieldClass = 'border-border bg-background focus-within-ring shadow-xs flex min-w-0 items-stretch overflow-hidden rounded-md border';
  /** The joined button: no corner of its own (the frame clips it), a rule on its left. */
  export const searchButtonClass = 'pressable border-border bg-card text-foreground hover:bg-hover shrink-0 border-l px-4 font-semibold outline-none';
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { cn } from '../../../utils.ts';

  let {
    class: className,
    button = 'Search',
    hideButton = false,
    buttonClass,
    children,
    ...restProps
  }: HTMLAttributes<HTMLDivElement> & { button?: string; hideButton?: boolean; buttonClass?: string; children?: Snippet } = $props();
</script>

<div data-slot="search-field" data-joined class={cn(searchFieldClass, className)} {...restProps}>
  {@render children?.()}
  {#if button && !hideButton}
    <button type="submit" data-slot="search-field-button" class={cn(searchButtonClass, buttonClass)}>{button}</button>
  {/if}
</div>
