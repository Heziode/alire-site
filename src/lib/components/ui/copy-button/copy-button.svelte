<!-- Kit B7-3 `CopyButton`: copies `text` to the clipboard. An icon and a visible label ("Copy"); the accessible name is completed by `name`
     (default: the text itself, so every button of a page has its own name). Static markup driven by public/assets/site.js (no island):
     - hidden without JS (CDC C4: `data-needs-js`, html:not(.js) in global.css; with JS it is laid out from the first paint, so the
       command next to it never narrows when assets/site.js runs late: no layout shift); the text next to it stays selectable (give its element `select-all`: one click selects it whole,
       without JS). Without the Clipboard API (an http origin) it is shown and copies through document.execCommand('copy') (lot SB-4);
     - a click copies: the label reads "Copied" and the icon becomes a check for 2 s (at least 1.5 s), and the status region (`aria-live`)
       announces it. The region is the button's own (rendered right after it) unless `status={false}`: then the `[data-copy-status]` of its
       `[data-install]` / `[data-copy-scope]` ancestor (one region for several buttons);
     - the clipboard refused (no permission), or the execCommand fallback failed: the element whose id is `target` is selected and the
       region says how to copy it by hand (Ctrl+C / ⌘C).
     Example: <code id="cmd-1" class="select-all">alr with hal</code> <CopyButton text="alr with hal" target="cmd-1" /> -->
<script lang="ts">
  import { cn } from '../../../utils.ts';
  import { buttonVariants, type ButtonSize, type ButtonVariant } from '../button/button.svelte';

  let {
    text,
    label = 'Copy',
    name = undefined,
    target = undefined,
    status = true,
    variant = 'outline',
    size = 'sm',
    class: className = undefined,
  }: {
    text: string;
    label?: string;
    name?: string;
    target?: string;
    status?: boolean;
    variant?: ButtonVariant;
    size?: ButtonSize;
    class?: string;
  } = $props();
</script>

<button
  type="button"
  data-needs-js
  data-slot="copy-button"
  data-copy={text}
  data-copy-target={target}
  class={cn(buttonVariants({ variant, size }), className)}
><svg data-icon="copy" aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8" height="8" rx="1" /><path d="M10.5 5.5v-3a1 1 0 0 0-1-1h-7a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h3" /></svg><svg data-icon="check" aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3.2 3L13 4.5" /></svg><span data-copy-label>{label}</span><span class="sr-only">{name ? ` ${name}` : ` “${text}”`}</span></button>{#if status}<span class="sr-only" role="status" aria-live="polite" data-copy-status></span>{/if}
