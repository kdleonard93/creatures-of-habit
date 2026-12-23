import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import MilestonesCard from '$lib/components/character/MilestonesCard.svelte';
import CharacterDetailsPage from '../../routes/character/details/+page.svelte';
import { ACTIVE_DAY_MILESTONES } from '$lib/shared/milestones';

function pageData(activeDays: number, unlockedKeys: string[]) {
	return {
		creature: {
			id: 'c1',
			userId: 'u1',
			name: 'Aurelia',
			class: 'warrior',
			race: 'human',
			background: null,
			customBackground: null,
			experience: 40,
			level: 2,
			gold: 20,
			createdAt: '2026-01-01 00:00:00'
		},
		stats: {
			id: 's1',
			creatureId: 'c1',
			strength: 10,
			dexterity: 10,
			constitution: 10,
			intelligence: 10,
			wisdom: 10,
			charisma: 10,
			statBoostPoints: 0,
			levelStatPointsSpent: 0,
			createdAt: '2026-01-01 00:00:00',
			updatedAt: '2026-01-01 00:00:00'
		},
		equipment: [],
		inventoryCount: 0,
		activeDays,
		unlockedMilestones: unlockedKeys.map((milestoneKey) => ({
			id: `m-${milestoneKey}`,
			userId: 'u1',
			milestoneKey,
			unlockedAt: '2026-01-01 00:00:00'
		}))
	};
}

describe('MilestonesCard', () => {
	it('shows all eight milestones with zero days and progress to the first', () => {
		render(MilestonesCard, { props: { activeDays: 0, unlockedKeys: [] } });

		expect(screen.getByTestId('active-days-count')).toHaveTextContent('0');
		for (const milestone of ACTIVE_DAY_MILESTONES) {
			expect(screen.getByTestId(`milestone-${milestone.key}`)).toHaveTextContent(milestone.name);
			expect(screen.getByTestId(`milestone-${milestone.key}`)).toHaveAttribute(
				'data-unlocked',
				'false'
			);
		}
		expect(screen.getAllByText('Locked')).toHaveLength(8);
		expect(screen.getByTestId('next-milestone')).toHaveTextContent('3 days to First Steps');
		expect(screen.getByTestId('next-milestone')).toHaveTextContent('25 Gold');
		expect(
			screen.getByLabelText('Progress to next milestone').querySelector('div')?.getAttribute('style')
		).toContain('translateX(-100%)');
		expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '0');
	});

	it('shows unlocked badges, the current count, and progress to the next milestone', () => {
		render(MilestonesCard, {
			props: { activeDays: 8, unlockedKeys: ['active_days_3', 'active_days_7'] }
		});

		expect(screen.getByTestId('active-days-count')).toHaveTextContent('8');
		expect(screen.getByTestId('milestone-active_days_3')).toHaveAttribute(
			'data-unlocked',
			'true'
		);
		expect(screen.getByTestId('milestone-active_days_7')).toHaveAttribute(
			'data-unlocked',
			'true'
		);
		expect(screen.getByTestId('milestone-active_days_14')).toHaveAttribute(
			'data-unlocked',
			'false'
		);
		expect(screen.getAllByText('Unlocked')).toHaveLength(2);
		expect(screen.getAllByText('Locked')).toHaveLength(6);
		expect(screen.getByTestId('next-milestone')).toHaveTextContent('6 days to Fortnight Focus');
		expect(screen.getByTestId('next-milestone')).toHaveTextContent('14 active days');
		expect(
			screen.getByLabelText('Progress to next milestone').querySelector('div')?.getAttribute('style')
		).toContain('translateX(-86%)');
		expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '14');
	});

	it('handles all eight milestones unlocked and uses text labels rather than color alone', () => {
		render(MilestonesCard, {
			props: {
				activeDays: 365,
				unlockedKeys: ACTIVE_DAY_MILESTONES.map((milestone) => milestone.key)
			}
		});

		expect(screen.getByTestId('active-days-count')).toHaveTextContent('365');
		expect(screen.getAllByText('Unlocked')).toHaveLength(8);
		expect(screen.queryByText('Locked')).not.toBeInTheDocument();
		expect(screen.getByTestId('next-milestone')).toHaveTextContent('All eight milestones unlocked');
		expect(
			screen.getByLabelText('Progress to next milestone').querySelector('div')?.getAttribute('style')
		).toContain('translateX(-0%)');
		expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '100');
	});

	it.each([
		[45, 4, 4, '15 days to Steady Explorer'],
		[400, 8, 0, '8 badges ready']
	])(
		'marks passed badges as ready at %i days before they are awarded',
		(activeDays, ready, locked, message) => {
			render(MilestonesCard, { props: { activeDays, unlockedKeys: [] } });

			expect(screen.getByText('0/8 Unlocked')).toBeInTheDocument();
			expect(screen.getAllByText('Ready')).toHaveLength(ready);
			expect(screen.queryAllByText('Locked')).toHaveLength(locked);
			expect(screen.queryByText('Unlocked')).not.toBeInTheDocument();
			const next = screen.getByTestId('next-milestone');
			expect(next).toHaveTextContent(message);
			expect(next).toHaveTextContent('Awarded on your next new active day.');
			expect(next).not.toHaveTextContent('All eight milestones unlocked');
		}
	);

	it('renders the Milestones section on /character/details and keeps a single-column mobile layout', () => {
		const originalWidth = window.innerWidth;
		Object.defineProperty(window, 'innerWidth', { configurable: true, value: 320 });

		render(CharacterDetailsPage, { props: { data: pageData(3, ['active_days_3']) as never } });

		expect(screen.getByText('Milestones')).toBeInTheDocument();
		expect(screen.getByTestId('active-days-count')).toHaveTextContent('3');
		expect(screen.getAllByText('Unlocked')).toHaveLength(1);
		expect(screen.getAllByText('Locked')).toHaveLength(7);
		const card = screen.getByTestId('milestones-card');
		expect(card).toHaveClass('w-full');
		expect(card.querySelector('ul')).toHaveClass('grid-cols-1');
		expect(card.querySelector('li')).toHaveClass('min-w-0');
		expect(card.querySelector('li span')).toHaveClass('break-words');

		Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth });
	});
});
