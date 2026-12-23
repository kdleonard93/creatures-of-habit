<script lang="ts">
	import { Progress as ProgressPrimitive } from "bits-ui";
	import { cn } from "$lib/utils/helpers.js";

	type $$Props = ProgressPrimitive.Props;

	let className: $$Props["class"] = undefined;
	export let max: $$Props["max"] = 100;
	export let value: $$Props["value"] = undefined;
	export { className as class };
</script>

<ProgressPrimitive.Root
	{value}
	{max}
	class={cn("bg-muted relative h-2.5 w-full overflow-hidden rounded-full", className)}
	{...$$restProps}
>
	<div
		class="xp-gradient h-full w-full flex-1 rounded-full transition-all duration-500 ease-out"
		style={`transform: translateX(-${100 - (100 * (value ?? 0)) / (max ?? 1)}%)`}
	></div>
</ProgressPrimitive.Root>
