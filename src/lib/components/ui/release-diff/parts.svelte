<!-- Kit F5 (internal to ReleaseDiff): text parts of scripts/lib/diff-view.mts. Text is escaped by Svelte; an address is only ever present
     obfuscated, in data-email-obf, revealed by assets/site.js (the same markup as components/crate/Parts.astro). `text`: a raw manifest
     string, split here by the shared detector (toParts); `parts`: already split. -->
<script lang="ts">
  import { toParts, type Part } from '../../../../../scripts/lib/diff-view.mts';

  let { parts = undefined, text = undefined }: { parts?: Part[]; text?: string | null } = $props();
  const list: Part[] = $derived(parts ?? (text ? toParts(text) : []));
</script>

{#each list as p}{#if typeof p === 'string'}{p}{:else}<button type="button" hidden data-email-obf={p.email_obf} class="focus-ring rounded-md border border-border px-1.5 py-0.5 font-sans text-xs hover:border-primary">Show email<span class="sr-only"> (address in this value)</span></button>{/if}{/each}
