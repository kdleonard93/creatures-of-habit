<script lang="ts">
	import { PASSWORD_MAX_BYTES, PASSWORD_MIN_LENGTH } from '$lib/shared/validation/password';

	const props = $props<{ password: string }>();

	type StrengthLevel = 'empty' | 'weak' | 'fair' | 'good' | 'strong';

	const utf8Bytes = $derived(new TextEncoder().encode(props.password).length);
	const meetsMinLength = $derived(props.password.length >= PASSWORD_MIN_LENGTH);
	const withinMaxBytes = $derived(utf8Bytes <= PASSWORD_MAX_BYTES);

	const checks = $derived([
		{
			met: meetsMinLength,
			text: `At least ${PASSWORD_MIN_LENGTH} characters (required)`
		},
		{
			met: props.password.length > 0 && withinMaxBytes,
			text: `Up to ${PASSWORD_MAX_BYTES} bytes (required)`
		},
		{
			met: /[A-Z]/.test(props.password) && /[a-z]/.test(props.password),
			text: 'Mix of uppercase and lowercase letters (recommended)'
		},
		{
			met: /[0-9]/.test(props.password) || /[^A-Za-z0-9]/.test(props.password),
			text: 'Includes a number or symbol (recommended)'
		}
	]);

	const passwordStrength = $derived.by<StrengthLevel>(() => {
		if (!props.password) return 'empty';
		if (!meetsMinLength || !withinMaxBytes) return 'weak';

		let bonus = 0;
		if (props.password.length >= 12) bonus += 1;
		if (/[A-Z]/.test(props.password) && /[a-z]/.test(props.password)) bonus += 1;
		if (/[0-9]/.test(props.password)) bonus += 1;
		if (/[^A-Za-z0-9]/.test(props.password)) bonus += 1;

		if (bonus >= 3) return 'strong';
		if (bonus >= 2) return 'good';
		return 'fair';
	});
</script>

<div class="mt-2.5 space-y-2.5">
	<div class="flex gap-1.5">
		{#each Array(4) as _, i}
			<div
				class="h-1.5 flex-1 rounded-full transition-all duration-300"
				class:bg-destructive={passwordStrength === 'weak' && i === 0}
				class:bg-medium={passwordStrength === 'fair' && i <= 1}
				class:bg-accent={passwordStrength === 'good' && i <= 2}
				class:bg-success={passwordStrength === 'strong' && i <= 3}
				class:bg-muted={passwordStrength === 'empty' ||
					(passwordStrength === 'weak' && i > 0) ||
					(passwordStrength === 'fair' && i > 1) ||
					(passwordStrength === 'good' && i > 2)}
			></div>
		{/each}
	</div>
	<div class="space-y-1 text-xs">
		{#each checks as req}
			<div
				class="flex items-center gap-1.5 transition-colors {req.met
					? 'text-success'
					: 'text-muted-foreground'}"
			>
				{#if req.met}
					<svg
						xmlns="http://www.w3.org/2000/svg"
						class="h-3.5 w-3.5 shrink-0"
						viewBox="0 0 20 20"
						fill="currentColor"
					>
						<path
							fill-rule="evenodd"
							d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
							clip-rule="evenodd"
						></path>
					</svg>
				{:else}
					<svg
						xmlns="http://www.w3.org/2000/svg"
						class="h-3.5 w-3.5 shrink-0 opacity-60"
						viewBox="0 0 20 20"
						fill="currentColor"
					>
						<path
							fill-rule="evenodd"
							d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
							clip-rule="evenodd"
						></path>
					</svg>
				{/if}
				<span>{req.text}</span>
			</div>
		{/each}
	</div>
</div>
