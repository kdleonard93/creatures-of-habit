import { type VariantProps, tv } from "tailwind-variants";
export { default as Badge } from "./badge.svelte";

export const badgeVariants = tv({
	base: "focus:ring-ring inline-flex select-none items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2",
	variants: {
		variant: {
			default: "bg-primary/15 text-primary border-primary/30",
			secondary: "bg-secondary text-secondary-foreground border-border/60",
			destructive: "bg-destructive/15 text-destructive border-destructive/30",
			success: "bg-success/15 text-success border-success/30",
			accent: "bg-accent/15 text-accent border-accent/30",
			easy: "bg-easy/15 text-easy border-easy/30",
			medium: "bg-medium/15 text-medium border-medium/30",
			hard: "bg-hard/15 text-hard border-hard/30",
			outline: "text-foreground border-border",
		},
	},
	defaultVariants: {
		variant: "default",
	},
});

export type Variant = VariantProps<typeof badgeVariants>["variant"];
