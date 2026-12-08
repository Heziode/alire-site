<!-- Vendored from shadcn-svelte 1.8.2 (style nova), as in the bake-off stack A; $lib import made relative. -->
<script lang="ts">
	import { cn, type WithElementRef } from "../../../utils.ts";
	import type { HTMLTableAttributes } from "svelte/elements";

	let {
		ref = $bindable(null),
		class: className,
		children,
		...restProps
	}: WithElementRef<HTMLTableAttributes> = $props();
</script>

<div data-slot="table-container" class="relative w-full overflow-x-auto">
	<table bind:this={ref} data-slot="table" class={cn("w-full caption-bottom text-sm", className)} {...restProps}>
		{@render children?.()}
	</table>
</div>
