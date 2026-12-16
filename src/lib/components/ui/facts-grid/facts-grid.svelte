<!-- Kit B6-3 `FactsGrid`: the facts of a crate as a grid of bordered cells (a <dl>). 1 column on a phone, then 2, 3 and 4 by the width of
     the grid (container query). Owner rule (2026-12-16): NO empty cell is ever visible. The LAST fact fills the rest of its row; a wide
     fact (`<Fact wide>`, the tags) is a full row after the others, the last line of the grid. Rules: src/styles/global.css, "FactsGrid".
     Example: <FactsGrid><Fact term="License">MIT</Fact><Fact term="Used by">3 crates</Fact><Fact term="Tags" wide>…</Fact></FactsGrid> -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { cn } from '../../../utils.ts';

  let { class: className, gridClass, children }: { class?: string; gridClass?: string; children?: Snippet } = $props();
</script>

<div data-slot="facts-grid-host" class={className}>
  <dl data-slot="facts-grid" data-facts-grid class={cn('text-sm', gridClass)}>{@render children?.()}</dl>
</div>
