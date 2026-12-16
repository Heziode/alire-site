<!-- Vendored by hand from shadcn-svelte 1.8.2 "input" (CLI init could not run: needs a tsconfig $lib alias). Relative imports instead of $lib.
     Lot B6-2: tokens only (rounded-md = --radius, shadow-xs = --shadow-control, focus-ring = --focus-ring-width / --ring). `grouped`: the
     input sits inside a SearchField (src/lib/components/ui/search-field): no border, no shadow and no ring of its own, the GROUP draws
     them, so the focus ring surrounds the field and its button together (B6-5 c). -->
<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';
  import { cn } from '../../../utils.ts';

  let {
    ref = $bindable<HTMLInputElement | null>(null),
    value = $bindable<string>(''),
    class: className,
    grouped = false,
    ...restProps
  }: Omit<HTMLInputAttributes, 'value'> & { ref?: HTMLInputElement | null; value?: string; grouped?: boolean } = $props();
</script>

<input
  bind:this={ref}
  bind:value
  data-slot="input"
  class={cn(
    'placeholder:text-muted-foreground flex h-10 w-full min-w-0 px-3 py-2 text-base outline-none transition-[color,box-shadow] disabled:cursor-not-allowed disabled:opacity-(--disabled-opacity) md:text-sm',
    grouped ? 'h-full flex-1 border-0 bg-transparent' : 'border-border bg-background focus-ring rounded-md border shadow-xs',
    className
  )}
  {...restProps}
/>
