<!-- Kit B6-3 `Tag`: a label (a tag, a maintainer, a count). The pill of the socle (`pill`): corner --radius-pill, mono text at the meta size,
     on --code-bg. With `href` it is a link: bordered; hover = the strong wash + the hover shadow (lot SB, `pill-link`), focus-ring on focus.
     Example: <Tag href={`${base}tags/spark.html`}>#spark</Tag>  ·  <Tag>pre-release</Tag> -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAnchorAttributes } from 'svelte/elements';
  import { cn } from '../../../utils.ts';

  let { href, class: className, children, ...restProps }: HTMLAnchorAttributes & { children?: Snippet } = $props();
</script>

<svelte:element
  this={href ? 'a' : 'span'}
  data-slot="tag"
  {href}
  class={cn('pill bg-code text-foreground', href ? 'pill-link focus-ring' : 'border-border border', className)}
  {...restProps}
>
  {@render children?.()}
</svelte:element>
