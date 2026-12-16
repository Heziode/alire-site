<!-- Kit B7-5 `Status`: a result as an icon AND a word, in the colour of its state token (never colour alone, WCAG 1.4.1):
     tone ok (--status-ok) · fail (--status-fail) · warn (--status-warn) · untested (--status-untested) · unknown (--status-unknown).
     The icons come from the page's `StatusSprite` (render it once per page). `label` is the word; children follow it (a count, a date).
     Example: <StatusSprite /> … <Status tone="fail" label="Fail" /> -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { cn } from '../../../utils.ts';

  let {
    tone,
    label,
    class: className = undefined,
    children,
  }: { tone: 'ok' | 'fail' | 'warn' | 'untested' | 'unknown'; label: string; class?: string; children?: Snippet } = $props();
</script>

<span data-slot="status" data-tone={tone} class={cn(className)}><svg aria-hidden="true" focusable="false" viewBox="0 0 16 16"><use href={`#status-${tone}`} /></svg>{label}{@render children?.()}</span>
