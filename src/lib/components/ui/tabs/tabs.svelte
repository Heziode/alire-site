<!-- Kit B6-3 `Tabs`: navigation tabs (links, one page per tab: the crate sub-pages) JOINED to the panel of their content. The current tab
     (aria-current="page") takes the panel's surface and border and opens into it; the row scrolls sideways on a narrow screen and shows a
     shadow at the edge that has more tabs. Rules: src/styles/global.css, "Tabs". Without children, only the row is rendered.
     Props: `label` (the nav's accessible name), `items` [{ label, href, current?, count? }].
     Example: <Tabs label="Crate pages" items={data.tabs.map((t) => ({ ...t }))}><ReadmeCard … /></Tabs> -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { cn } from '../../../utils.ts';

  type Item = { label: string; href: string; current?: boolean; count?: number; id?: string };
  let { label, items, class: className, panelClass, children }: { label: string; items: Item[]; class?: string; panelClass?: string; children?: Snippet } = $props();
</script>

<div data-slot="tabs" class={className}>
  <nav aria-label={label}>
    <ul data-slot="tabs-list" role="list">
      {#each items as t (t.href)}
        <li>
          <a data-slot="tab" href={t.href} aria-current={t.current ? 'page' : undefined} data-tab-link={t.id}>{t.label}{#if t.count !== undefined}<span data-slot="tab-count" class="rounded-tag bg-code px-1.5 font-mono text-xs text-foreground">{t.count}</span>{/if}</a>
        </li>
      {/each}
    </ul>
  </nav>
  {#if children}
    <div data-slot="tabs-panel" class={cn(panelClass)}>{@render children()}</div>
  {/if}
</div>
