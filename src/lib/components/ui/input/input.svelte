<!-- Vendored by hand from shadcn-svelte 1.8.2 "input" (CLI init could not run: needs a tsconfig $lib alias). Relative imports instead of $lib. -->
<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';
  import { cn } from '../../../utils.ts';

  let {
    ref = $bindable<HTMLInputElement | null>(null),
    value = $bindable<string>(''),
    class: className,
    ...restProps
  }: Omit<HTMLInputAttributes, 'value'> & { ref?: HTMLInputElement | null; value?: string } = $props();
</script>

<input
  bind:this={ref}
  bind:value
  data-slot="input"
  class={cn(
    'border-border bg-background placeholder:text-muted-foreground flex h-10 w-full min-w-0 rounded-md border px-3 py-2 text-base shadow-xs outline-none transition-[color,box-shadow] disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
    'focus-visible:ring-2 focus-visible:ring-ring',
    className
  )}
  {...restProps}
/>
