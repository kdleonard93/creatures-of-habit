import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import StatBoostPanel from '$lib/components/quests/StatBoostPanel.svelte';

const baseStats = {
	strength: 10,
	dexterity: 12,
	constitution: 10,
	intelligence: 10,
	wisdom: 10,
	charisma: 10
};

const effectiveStats = {
	strength: 11,
	dexterity: 12,
	constitution: 10,
	intelligence: 10,
	wisdom: 10,
	charisma: 10
};

function makeStats(overrides: Record<string, unknown> = {}) {
	return {
		...effectiveStats,
		baseStats,
		statBoostPoints: 3,
		level: 10,
		baseStatCap: 25,
		levelStatPointsEarned: 2,
		levelStatPointsSpent: 0,
		availableLevelPoints: 2,
		totalAvailablePoints: 5,
		...overrides
	};
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
	fetchMock = vi.fn();
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
	fetchMock.mockReset();
	vi.unstubAllGlobals();
});

function postCall() {
	return fetchMock.mock.calls.find((call) => call[0] === '/api/character/boost-stat');
}

describe('StatBoostPanel (rendered)', () => {
	it('renders one unified stat point total, breakdown, level-scaled cap, and a single +1 button per stat', () => {
		render(StatBoostPanel, { props: { stats: makeStats() } });

		expect(screen.getByText(/Stat points: 5/)).toBeInTheDocument();
		expect(screen.getByText(/Base cap: 25 \(Lvl 10\)/)).toBeInTheDocument();
		expect(screen.getByText(/3 from quests, 2 from leveling/)).toBeInTheDocument();
		expect(screen.getByLabelText('Spend a stat point on Strength')).toBeInTheDocument();
		expect(screen.queryByLabelText(/level point/i)).not.toBeInTheDocument();
	});

	it('posts source "auto" when spending a stat point and calls onBoosted', async () => {
		const onBoosted = vi.fn();
		fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });

		render(StatBoostPanel, { props: { stats: makeStats(), onBoosted } });

		await fireEvent.click(screen.getByLabelText('Spend a stat point on Strength'));

		await waitFor(() => expect(postCall()).toBeTruthy());

		const [, options] = postCall() as [string, { body: string }];
		expect(JSON.parse(options.body)).toEqual({
			stat: 'strength',
			points: 1,
			source: 'auto'
		});
		await waitFor(() => expect(onBoosted).toHaveBeenCalledTimes(1));
	});

	it('shows the server error message when a spend fails', async () => {
		fetchMock.mockResolvedValue({
			ok: false,
			json: async () => ({ error: 'Stat cannot exceed your Level 10 maximum of 25' })
		});

		render(StatBoostPanel, { props: { stats: makeStats() } });

		await fireEvent.click(screen.getByLabelText('Spend a stat point on Strength'));

		expect(await screen.findByRole('alert')).toHaveTextContent(
			'Stat cannot exceed your Level 10 maximum of 25'
		);
	});

	it('disables a stat button once its base value reaches the level-scaled cap', () => {
		render(StatBoostPanel, {
			props: {
				stats: makeStats({
					level: 1,
					baseStatCap: 16,
					baseStats: { ...baseStats, strength: 16, dexterity: 15 }
				})
			}
		});

		expect(screen.getByLabelText('Spend a stat point on Strength')).toBeDisabled();
		expect(screen.getByLabelText('Spend a stat point on Dexterity')).toBeEnabled();
	});

	it('shows a helpful message when all base stats are at the current level cap', () => {
		render(StatBoostPanel, {
			props: {
				stats: makeStats({
					level: 1,
					baseStatCap: 16,
					baseStats: {
						strength: 16,
						dexterity: 16,
						constitution: 16,
						intelligence: 16,
						wisdom: 16,
						charisma: 16
					}
				})
			}
		});

		expect(screen.getByRole('status')).toHaveTextContent(
			/All base stats are at your Level 1 cap \(16\)/
		);
	});

	it('shows empty state when no stat points are available', () => {
		render(StatBoostPanel, {
			props: {
				stats: makeStats({
					statBoostPoints: 0,
					availableLevelPoints: 0,
					totalAvailablePoints: 0
				})
			}
		});

		expect(screen.getByText('No stat points available')).toBeInTheDocument();
	});
});
