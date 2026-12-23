import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import FeaturesPage from '../../routes/features/+page.svelte';
import HowToPlayPage from '../../routes/how-to-play/+page.svelte';

describe('milestone marketing copy', () => {
	it('/features no longer lists the achievement system as upcoming', () => {
		render(FeaturesPage);

		expect(screen.queryByText('Achievement System')).not.toBeInTheDocument();
		expect(screen.queryByText(/Unlock badges and achievements/i)).not.toBeInTheDocument();
		expect(screen.getByText(/Activity Milestones/i)).toBeInTheDocument();
	});

	it('/how-to-play explains active-day milestones briefly', () => {
		render(HowToPlayPage);

		expect(screen.getByText('Activity Milestones')).toBeInTheDocument();
		expect(
			screen.getByText(/Every day you complete at least one habit counts as an active day/i)
		).toBeInTheDocument();
		expect(
			screen.getByText(/Reach 3, 7, 14, 30, 60, 100, 180, or 365 active days/i)
		).toBeInTheDocument();
		expect(screen.getByText(/Missing days never takes a milestone away/i)).toBeInTheDocument();
	});
});
