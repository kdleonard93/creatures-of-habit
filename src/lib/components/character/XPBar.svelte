<script lang="ts">
	import { Progress } from '$lib/components/ui/progress';
	import { getLevelProgress } from '$lib/shared/xp/calculations';

	const props = $props<{ experience: number }>();

	const progress = $derived(getLevelProgress(props.experience));
</script>

<div class="w-full space-y-2">
	<div class="flex flex-wrap items-center justify-between gap-2 text-sm">
		<span class="inline-flex items-center gap-1.5 font-semibold text-foreground">
			Level <span class="font-mono text-primary tabular-nums">{progress.currentLevel}</span>
		</span>
		<span class="font-mono text-xs text-muted-foreground tabular-nums">
			{progress.xpProgress} / {progress.nextLevelXp - progress.currentLevelXp} XP
		</span>
	</div>

	<Progress value={progress.progressPercentage} />
</div>
