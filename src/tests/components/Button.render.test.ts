import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import { Button } from '$lib/components/ui/button';

describe('Button UI primitive (rendered)', () => {
	it('applies variant, size, and custom class props to the rendered button', () => {
		render(Button, {
			props: {
				variant: 'destructive',
				size: 'sm',
				class: 'w-full custom-marker'
			}
		});

		const button = screen.getByRole('button');
		expect(button.className).toContain('bg-destructive');
		expect(button.className).toContain('h-9');
		expect(button.className).toContain('w-full');
		expect(button.className).toContain('custom-marker');
	});
});
