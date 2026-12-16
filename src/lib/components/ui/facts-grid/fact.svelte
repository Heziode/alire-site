<!-- Kit B6-3 `Fact`: one cell of a FactsGrid (a term and its value). `wide`: a full row (the tags), placed last. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  let { term, wide = false, children, ...restProps }: HTMLAttributes<HTMLDivElement> & { term: string; wide?: boolean; children?: Snippet } = $props();
</script>

<div data-fact={wide ? undefined : ''} data-fact-wide={wide ? '' : undefined} {...restProps}>
  <dt class="text-muted-foreground text-xs font-semibold tracking-wider uppercase">{term}</dt>
  <dd>{@render children?.()}</dd>
</div>
