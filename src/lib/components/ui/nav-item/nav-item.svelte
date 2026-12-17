<!-- Kit B6-3 `NavItem`: one item of a navigation list (<li> + its link). The link FILLS the list item, so its hover fill (--nav-hover-bg,
     transparent in 00-base) covers the whole item (B6-5 e); --nav-item-border / --nav-item-pad-x frame it. Rules: global.css, "NavItem".
     Example: <ul><NavItem href="…/crates.html" current>Crates</NavItem></ul> -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { cn } from '../../../utils.ts';

  let { href, current = false, class: className, children }: { href: string; current?: boolean; class?: string; children?: Snippet } = $props();
</script>

<li data-slot="nav-item">
  <a {href} class={cn('nav-item hover:decoration-link-hover block py-1 hover:underline hover:decoration-(length:--state-link-underline-hover)', className)} aria-current={current ? 'page' : undefined}>{@render children?.()}</a>
</li>
