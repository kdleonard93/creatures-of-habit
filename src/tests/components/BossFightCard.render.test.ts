import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/svelte';
import BossFightCard from '$lib/components/quests/BossFightCard.svelte';
import { buildBossSkillView, type BossEncounterView, type BossOverview } from '$lib/shared/boss';

function buildSkill(overrides: Partial<Parameters<typeof buildBossSkillView>[0]> = {}) {
	return buildBossSkillView({
		classType: 'warrior',
		plannedHits: 5,
		bossHealth: 350,
		bossHealthMax: 350,
		hearts: 2,
		heartsMax: 3,
		playerHealthMax: 20,
		landedHits: 1,
		skillUses: 0,
		todayHits: { actual: 0, planned: 5 },
		currentDamage: 102,
		...overrides
	});
}

function buildEncounter(overrides: Partial<BossEncounterView> = {}): BossEncounterView {
	return {
		id: 'enc-1',
		today: '2026-01-05',
		weekStart: '2026-01-05',
		weekEnd: '2026-01-11',
		bossKey: 'ironhorn',
		bossName: 'Ironhorn the Minotaur',
		bossIcon: 'minotaur',
		bossTheme: 'a labyrinth of rusted iron and echoing hoofbeats',
		story: {
			intro: 'Ironhorn waits at the center of the rusted maze.',
			win: 'Ironhorn lowers its horns in respect as the gate swings wide.',
			loss: 'Ironhorn lets out a deep bellow and turns back toward the maze.'
		},
		storySource: 'fallback',
		totalPlannedHits: 5,
		bossHealth: 248,
		bossHealthMax: 350,
		hearts: 2,
		heartsMax: 3,
		playerHealth: 14,
		playerHealthMax: 20,
		status: 'active',
		daysLeft: 4,
		todayHits: { actual: 1, planned: 5 },
		rewards: null,
		skill: buildSkill(),
		...overrides
	};
}

function buildOverview(
	state: BossOverview['state'],
	overrides: Partial<BossOverview> = {}
): BossOverview {
	return {
		state,
		weekStart: '2026-01-05',
		weekEnd: '2026-01-11',
		minPlannedHits: 5,
		preview: state === 'not_enough' ? { totalPlannedHits: 2 } : { totalPlannedHits: 12 },
		encounter: null,
		...overrides
	};
}

describe('BossFightCard (rendered)', () => {
	it('renders the not-started state with a keyboard-focusable start button', async () => {
		const onStart = vi.fn();
		render(BossFightCard, {
			props: { boss: buildOverview('not_started'), onStart }
		});

		expect(screen.getByText('Weekly Boss Fight')).toBeInTheDocument();
		expect(screen.getByText(/12 planned hits/)).toBeInTheDocument();
		const button = screen.getByRole('button', { name: 'Start Weekly Boss Fight' });
		expect(button.tagName).toBe('BUTTON');
		expect(button).not.toBeDisabled();
		button.focus();
		expect(document.activeElement).toBe(button);
		await fireEvent.click(button);
		expect(onStart).toHaveBeenCalledTimes(1);
	});

	it('disables the start button while starting', () => {
		render(BossFightCard, {
			props: { boss: buildOverview('not_started'), starting: true }
		});
		expect(screen.getByRole('button', { name: 'Starting...' })).toBeDisabled();
	});

	it('renders the not-enough-habits state with the count and no start button', () => {
		render(BossFightCard, {
			props: { boss: buildOverview('not_enough') }
		});
		expect(
			screen.getByText(/at least 5 planned hits from today through Sunday/)
		).toBeInTheDocument();
		expect(screen.getByText(/This week has 2 planned hits/)).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: /Start Weekly Boss Fight/ })).toBeNull();
	});

	it('renders active boss health, player health, days left, and today hits with text values', () => {
		render(BossFightCard, {
			props: {
				boss: buildOverview('active', { encounter: buildEncounter(), preview: null })
			}
		});

		expect(screen.getByText('Active')).toBeInTheDocument();
		expect(screen.getByText('Ironhorn the Minotaur')).toBeInTheDocument();
		expect(screen.getByText('248 / 350')).toBeInTheDocument();
		expect(screen.getByText('14 / 20 HP')).toBeInTheDocument();
		expect(screen.getByText(/You can miss 1 more/)).toBeInTheDocument();
		expect(screen.getByText('Days left: 4')).toBeInTheDocument();
		expect(screen.getByText("Today's hits: 1 / 5")).toBeInTheDocument();
		expect(screen.getByLabelText('Boss health')).toBeInTheDocument();
		expect(screen.getByLabelText('Health remaining')).toBeInTheDocument();
	});

	it('shows only the misses left for a fight saved before health was tracked', () => {
		render(BossFightCard, {
			props: {
				boss: buildOverview('active', {
					encounter: buildEncounter({
						playerHealth: 0,
						playerHealthMax: 0,
						skill: buildSkill({ playerHealthMax: 0, landedHits: 2, bossHealth: 350 })
					}),
					preview: null
				})
			}
		});
		expect(screen.queryByText(/ HP/)).toBeNull();
		expect(screen.queryByLabelText('Health remaining')).toBeNull();
		expect(screen.getByText('Misses left: 1')).toBeInTheDocument();
		expect(screen.getByText(/You can miss 1 more/)).toBeInTheDocument();
		expect(screen.getByTestId('boss-skill-effect')).toHaveTextContent(/miss/i);
		expect(screen.getByTestId('boss-skill-effect')).not.toHaveTextContent(/health/i);
		expect(
			screen.getByText(/Restore 3% of planned hits as whole misses \(rounded up\)\./)
		).toBeInTheDocument();
	});

	it('shows the real skill, charge progress, uses left, and a keyboard-focusable use button', async () => {
		const onUseSkill = vi.fn();
		const skill = buildSkill({ landedHits: 2 });
		render(BossFightCard, {
			props: {
				boss: buildOverview('active', {
					encounter: buildEncounter({ skill }),
					preview: null
				}),
				onUseSkill
			}
		});

		expect(screen.getByText('Finishing Blow')).toBeInTheDocument();
		expect(
			screen.getByText(/Restore 3% of planned hits as whole misses \(rounded up\), converted to health/)
		).toBeInTheDocument();
		expect(screen.getByTestId('boss-skill-effect')).toHaveTextContent('Restore 6 health. Strike for 15 damage.');
		expect(screen.getByTestId('boss-skill-charge')).toHaveTextContent('Charge: 0 / 2 hits');
		expect(screen.getByText('Uses left: 2 / 2')).toBeInTheDocument();
		expect(screen.getByText('Charge ready')).toBeInTheDocument();
		const button = screen.getByRole('button', { name: 'Use Skill' });
		expect(button).not.toBeDisabled();
		expect(button).toHaveClass('hover:bg-primary');
		button.focus();
		expect(document.activeElement).toBe(button);
		await fireEvent.click(button);
		expect(onUseSkill).toHaveBeenCalledTimes(1);
	});

	it('disables the skill button with a visible reason when no charge is ready', () => {
		const skill = buildSkill({ landedHits: 1 });
		render(BossFightCard, {
			props: {
				boss: buildOverview('active', {
					encounter: buildEncounter({ skill }),
					preview: null
				})
			}
		});
		expect(screen.getByTestId('boss-skill-charge')).toHaveTextContent('Charge: 1 / 2 hits');
		expect(
			screen.getByText('Not charged yet. Land 1 more planned hit.')
		).toBeInTheDocument();
		const button = screen.getByRole('button', { name: 'Use Skill' });
		expect(button).toBeDisabled();
		expect(button).toHaveAttribute('aria-describedby', 'boss-skill-status');
	});

	it('wraps the skill layout at 320px without relying on color alone', () => {
		const originalWidth = window.innerWidth;
		Object.defineProperty(window, 'innerWidth', { configurable: true, value: 320 });
		render(BossFightCard, {
			props: {
				boss: buildOverview('active', {
					encounter: buildEncounter({ skill: buildSkill({ landedHits: 2 }) }),
					preview: null
				})
			}
		});
		const skillBox = screen.getByTestId('boss-skill');
		expect(skillBox).toHaveClass('min-w-0');
		expect(skillBox.querySelector('.flex-wrap')).not.toBeNull();
		expect(screen.getByText('Charge ready')).toBeInTheDocument();
		expect(screen.getByTestId('boss-skill-effect')).toHaveClass('break-words');
		Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth });
	});

	it('warns when the next missed hit ends the fight', () => {
		render(BossFightCard, {
			props: {
				boss: buildOverview('active', { encounter: buildEncounter({ hearts: 1 }), preview: null })
			}
		});
		expect(screen.getByText(/next missed hit will end the fight/)).toBeInTheDocument();
	});

	it('renders won and lost states with story, rewards, and text result labels', () => {
		const { unmount } = render(BossFightCard, {
			props: {
				boss: buildOverview('won', {
					encounter: buildEncounter({
						status: 'won',
						bossHealth: 0,
						rewards: { xp: 150, gold: 100 }
					})
				})
			}
		});
		expect(screen.getByText('Victory')).toBeInTheDocument();
		expect(
			screen.getByText('Ironhorn lowers its horns in respect as the gate swings wide.')
		).toBeInTheDocument();
		expect(screen.getByText(/150 XP, 100 Gold/)).toBeInTheDocument();
		unmount();

		const lost = render(BossFightCard, {
			props: {
				boss: buildOverview('lost', {
					encounter: buildEncounter({
						status: 'lost',
						bossHealth: 248,
						hearts: 0,
						rewards: { xp: 50, gold: 25 }
					})
				})
			}
		});
		expect(screen.getByText('Defeat')).toBeInTheDocument();
		expect(
			screen.getByText('Ironhorn lets out a deep bellow and turns back toward the maze.')
		).toBeInTheDocument();
		expect(screen.getByText(/50 XP, 25 Gold/)).toBeInTheDocument();
		lost.unmount();

		render(BossFightCard, {
			props: {
				boss: buildOverview('lost', {
					encounter: buildEncounter({
						status: 'lost',
						rewards: { xp: 0, gold: 0 }
					})
				})
			}
		});
		expect(screen.getByText(/0 XP, 0 Gold/)).toBeInTheDocument();
	});

	it('shows a rollover loss alongside the new-week preview and start button', async () => {
		const onStart = vi.fn();
		render(BossFightCard, {
			props: {
				boss: buildOverview('not_started', {
					preview: { totalPlannedHits: 35 },
					encounter: buildEncounter({
						status: 'lost',
						rewards: { xp: 50, gold: 25 }
					})
				}),
				onStart
			}
		});
		expect(screen.getByText('Defeat')).toBeInTheDocument();
		expect(screen.getByText(/50 XP, 25 Gold/)).toBeInTheDocument();
		expect(screen.getByText(/35 planned hits/)).toBeInTheDocument();
		await fireEvent.click(screen.getByRole('button', { name: 'Start Weekly Boss Fight' }));
		expect(onStart).toHaveBeenCalledTimes(1);
	});

	it('announces start errors with an alert', () => {
		render(BossFightCard, {
			props: {
				boss: buildOverview('not_started'),
				error: 'A boss fight has already been started for this week.'
			}
		});
		expect(screen.getByRole('alert')).toHaveTextContent(
			'A boss fight has already been started for this week.'
		);
	});

	it('flags a ready skill on the closed details row, and not an uncharged one', async () => {
		const active = (landedHits: number) => ({
			boss: buildOverview('active', {
				encounter: buildEncounter({ skill: buildSkill({ landedHits }) }),
				preview: null
			})
		});
		const { container, rerender } = render(BossFightCard, { props: active(2) });
		const details = container.querySelector('details');
		expect(details?.open).toBe(false);
		expect(details?.querySelector('summary')).toHaveTextContent('Skill ready');
		await rerender(active(1));
		expect(details?.querySelector('summary')).not.toHaveTextContent('Skill ready');
	});

	it('keeps health and a skill error outside the collapsed details', () => {
		const { container } = render(BossFightCard, {
			props: {
				boss: buildOverview('active', { encounter: buildEncounter(), preview: null }),
				skillError: 'The fight changed.'
			}
		});
		const details = container.querySelector('details');
		expect(details).not.toContainElement(screen.getByLabelText('Boss health'));
		expect(details).not.toContainElement(screen.getByRole('alert'));
	});
});
