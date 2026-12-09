<!-- Vendored from shadcn-svelte 1.8.2 (style nova), as in the bake-off stack A; $lib import made relative. -->
<script lang="ts">
	import { cn, type WithElementRef } from "../../../utils.ts";
	import type { HTMLAttributes } from "svelte/elements";

	let {
		ref = $bindable(null),
		class: className,
		children,
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLParagraphElement>> = $props();
</script>

<p
	bind:this={ref}
	data-slot="card-description"
	class={cn("text-muted-foreground text-sm", className)}
	{...restProps}
>
	{@render children?.()}
</p>
