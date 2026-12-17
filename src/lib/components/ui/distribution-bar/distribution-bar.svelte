<!-- Kit F4 `DistributionBar`: a share drawn as a bar AND written as text. The bar (an SVG, aria-hidden: no style attribute, CSP) is the
     value over `max`; the text (`text`, e.g. "26 crates") is always there, so the value never depends on the bar alone. Track
     --code-bg, fill --primary. Rules: src/styles/global.css, "DistributionBar". Example: <DistributionBar value={26} max={26} text="26 crates" /> -->
<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import { cn } from '../../../utils.ts';

  let { value, max, text, class: className, ...restProps }: HTMLAttributes<HTMLSpanElement> & { value: number; max: number; text: string } = $props();
  const pct = $derived(max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0);
</script>

<span data-slot="distribution" class={cn(className)} {...restProps}>
  <svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true" focusable="false"><rect data-slot="distribution-track" width="100" height="8" /><rect data-slot="distribution-fill" width={pct} height="8" /></svg>
  <span data-slot="distribution-text">{text}</span>
</span>
