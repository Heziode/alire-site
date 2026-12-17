<!-- Kit F4 `StatTile`: one figure of a page (a count and what it counts), in a bordered tile (--border-w, --border, --radius, --card). The
     value comes first in the reading order ("58 crates"). With `href` the whole tile is a link to the search that lists what it counts: the
     tile takes the cell hover of lot SB (`state-cell`: the wash over the whole tile), focus-ring on focus, and the label ends in an arrow. `sub` is a second, smaller line.
     Rules: src/styles/global.css, "StatTile". Example: <StatTile value="58" label="crates" href="../crates.html?q=%23spark" /> -->
<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import { cn } from '../../../utils.ts';

  let { value, label, sub, href, class: className, ...restProps }: HTMLAttributes<HTMLElement> & { value: string; label: string; sub?: string; href?: string } = $props();
</script>

<svelte:element this={href ? 'a' : 'div'} data-slot="stat-tile" data-tile={href ? '' : undefined} {href} class={cn('card-frame', href && 'card-link focus-ring state-cell', className)} {...restProps}>
  <span data-slot="stat-tile-value">{value}</span>
  <span data-slot="stat-tile-label">{label}{#if href}<span aria-hidden="true">&#160;→</span>{/if}</span>
  {#if sub}<span data-slot="stat-tile-sub">{sub}</span>{/if}
</svelte:element>
