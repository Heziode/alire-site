<!-- Kit B6-3 `Panel`: a bordered frame (--border-w, --border, corner --radius, surface --card, shadow --shadow-card) whose head is a BAND
     flush with the top and the sides of the frame (B6-5 b: the frame has no padding, the head carries --space-panel-head-*, on
     --panel-head-bg). The body is padded (--space-panel), or, with `ruled`, a list of ruled rows whose last cell sits on the right.
     Rules: src/styles/global.css, "Panel". Props: `title` (the heading text), `level` (2 by default), `ruled`, `id`.
     Example: <Panel title="Most used crates" ruled><ul><li><a href="…">hal</a><span>42</span></li></ul></Panel> -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { cn } from '../../../utils.ts';

  let {
    title,
    level = 2,
    ruled = false,
    id,
    class: className,
    bodyClass,
    children,
    ...restProps
  }: HTMLAttributes<HTMLElement> & { title?: string; level?: 2 | 3 | 4; ruled?: boolean; bodyClass?: string; children?: Snippet } = $props();
  const uid = $props.id();
  const headId = `${id ?? uid}-title`;
</script>

<section data-slot="panel" data-ruled={ruled ? '' : undefined} {id} aria-labelledby={title ? headId : undefined} class={cn('card-frame', className)} {...restProps}>
  {#if title}
    <div data-slot="panel-head">
      <svelte:element this={`h${level}`} id={headId} class="text-sm font-semibold tracking-wider uppercase">{title}</svelte:element>
    </div>
  {/if}
  <div data-slot="panel-body" class={bodyClass}>{@render children?.()}</div>
</section>
