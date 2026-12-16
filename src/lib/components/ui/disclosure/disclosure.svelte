<!-- Kit B6-3 `Disclosure`: "Show N more", a native <details> (works without JS). The summary is a "+" box ("−" when open) and its text in
     the link colour (--link, underline turning --link-hover). Rules: src/styles/global.css, "Disclosure".
     Example: <Disclosure summary="Show 3 more tags"><ul>…</ul></Disclosure> -->
<script lang="ts">
  import type { Snippet } from 'svelte';

  let { summary, open = false, class: className, children }: { summary: string; open?: boolean; class?: string; children?: Snippet } = $props();
</script>

<details data-slot="disclosure" {open} class={className}>
  <summary>{summary}</summary>
  {@render children?.()}
</details>
