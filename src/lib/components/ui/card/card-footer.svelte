<!-- Vendored from shadcn-svelte 1.8.2 (style nova), as in the bake-off stack A; $lib import made relative. -->
<script lang="ts">
	import { cn, type WithElementRef } from "../../../utils.ts";
	import type { HTMLAttributes } from "svelte/elements";

	let {
		ref = $bindable(null),
		class: className,
		children,
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLDivElement>> = $props();
</script>

<div
	bind:this={ref}
	data-slot="card-footer"
	class={cn("bg-muted/50 rounded-b-xl border-t p-(--card-spacing) flex items-center", className)}
	{...restProps}
>
	{@render children?.()}
</div>
