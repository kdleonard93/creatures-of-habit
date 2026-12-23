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

	it('/how-to-play explains the daily habit reward limit', () => {
		render(HowToPlayPage);

		expect(
			screen.queryByText(/Each habit you complete earns experience points/i)
		).not.toBeInTheDocument();
		expect(
			screen.getByText(
				/The first 10 completed habits each local day pay XP and Gold\. Later completions that day still count for streaks and active days, but pay no habit XP or Gold\. Activity milestone Gold is still paid in full\./i
			)
		).toBeInTheDocument();
	});

	it('/how-to-play and /features explain class boss skills briefly', () => {
		const howTo = render(HowToPlayPage);
		expect(screen.getByText(/Every class also has a boss skill/i)).toHaveTextContent(
			/level 1 on the boss card/i
		);
		expect(screen.getByText(/using one never counts as a hit/i)).toBeInTheDocument();
		howTo.unmount();

		render(FeaturesPage);
		expect(screen.getByText(/Each class also has a skill on the boss card/i)).toHaveTextContent(
			/charged by landed hits/i
		);
	});
});
