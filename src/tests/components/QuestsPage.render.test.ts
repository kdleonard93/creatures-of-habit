import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import QuestsPage from '../../routes/quests/+page.svelte';

describe('/quests/+page.svelte (rendered)', () => {
	const originalFetch = globalThis.fetch;

	afterEach(() => {
		globalThis.fetch = originalFetch;
		vi.restoreAllMocks();
	});

	it('shows the writing loading state while the daily quest is being fetched', async () => {
		let resolveDaily!: (res: Response) => void;
		const pendingDaily = new Promise<Response>((resolve) => {
			resolveDaily = resolve;
		});

		globalThis.fetch = vi.fn().mockImplementation((url: string) => {
			if (url === '/api/quests/daily') return pendingDaily;
			return Promise.resolve(
				new Response(
					JSON.stringify({
						strength: 10,
						dexterity: 10,
						constitution: 10,
						intelligence: 10,
						wisdom: 10,
						charisma: 10,
						statBoostPoints: 0,
						availableLevelPoints: 0
					}),
					{ status: 200 }
				)
			);
		}) as unknown as typeof fetch;

		render(QuestsPage);

		expect(screen.getByText('Your quest is being written...')).toBeInTheDocument();

		resolveDaily(
			new Response(
				JSON.stringify({
					id: 'q-1',
					title: 'Echoes of the Prism Vault',
					description: 'Explore the glowing caverns.',
					narrative: 'You step into the glittering hall.',
					difficulty: 'medium',
					status: 'available',
					currentQuestion: 0,
					totalQuestions: 5,
					correctAnswers: 0,
					statChecksPassed: 0,
					expRewardBase: 50,
					expRewardBonus: 100
				}),
				{ status: 200 }
			)
		);

		await waitFor(() => {
			expect(screen.getByText('Echoes of the Prism Vault')).toBeInTheDocument();
		});
	});

	it('surfaces the server 429 rate-limit message instead of a generic error', async () => {
		globalThis.fetch = vi.fn().mockResolvedValue(
			new Response(
				JSON.stringify({ message: 'Too many quest requests. Try again in 15 minutes.' }),
				{ status: 429, headers: { 'content-type': 'application/json' } }
			)
		) as unknown as typeof fetch;

		render(QuestsPage);

		await waitFor(() => {
			expect(
				screen.getByText('Too many quest requests. Try again in 15 minutes.')
			).toBeInTheDocument();
		});
	});

	it('renders the AI story outcome safely after answering a question', async () => {
		let currentQuestion = 0;

		globalThis.fetch = vi.fn().mockImplementation((url: string) => {
			if (url === '/api/quests/daily') {
				return Promise.resolve(
					new Response(
						JSON.stringify({
							id: 'q-1',
							title: 'Lanterns Over the Causeway',
							description: 'Cross the mist-bound bridge.',
							narrative: 'Pale lanterns bob above the stones.',
							difficulty: 'easy',
							status: 'active',
							currentQuestion,
							totalQuestions: 5,
							correctAnswers: currentQuestion,
							statChecksPassed: currentQuestion,
							expRewardBase: 50,
							expRewardBonus: 100
						}),
						{ status: 200 }
					)
				);
			}
			if (url === '/api/character/stat-boost-points') {
				return Promise.resolve(
					new Response(
						JSON.stringify({
							strength: 12,
							dexterity: 14,
							constitution: 11,
							intelligence: 13,
							wisdom: 12,
							charisma: 10,
							statBoostPoints: 0,
							availableLevelPoints: 0
						}),
						{ status: 200 }
					)
				);
			}
			if (url === '/api/quests/q-1/progress') {
				return Promise.resolve(
					new Response(
						JSON.stringify({
							currentQuestion,
							totalQuestions: 5,
							correctAnswers: currentQuestion,
							questions: [
								{
									id: 'qq-1',
									questionNumber: 1,
									questionText: 'A mossy plank creaks above dark water.',
									choiceA: 'Step along the stone curb.',
									choiceB: 'Sprint across the wet planks.',
									requiredStat: 'dexterity',
									difficultyThreshold: 12
								},
								{
									id: 'qq-2',
									questionNumber: 2,
									questionText: 'A lantern fork splits the road ahead.',
									choiceA: 'Inspect the carved stone glyphs.',
									choiceB: 'Follow the drifting marsh light.',
									requiredStat: 'intelligence',
									difficultyThreshold: 12
								}
							]
						}),
						{ status: 200 }
					)
				);
			}
			if (url === '/api/quests/q-1/answer') {
				currentQuestion = 1;
				return Promise.resolve(
					new Response(
						JSON.stringify({
							correct: true,
							passedStatCheck: true,
							outcome: 'Your measured step finds solid masonry <and> keeps your boots dry.',
							questComplete: false,
							rewards: null,
							nextQuestion: {
								id: 'qq-2',
								questionNumber: 2,
								questionText: 'A lantern fork splits the road ahead.',
								choiceA: 'Inspect the carved stone glyphs.',
								choiceB: 'Follow the drifting marsh light.',
								requiredStat: 'intelligence',
								difficultyThreshold: 12
							}
						}),
						{ status: 200 }
					)
				);
			}
			return Promise.resolve(new Response('{}', { status: 404 }));
		}) as unknown as typeof fetch;

		render(QuestsPage);

		await waitFor(() => {
			expect(screen.getByText('A mossy plank creaks above dark water.')).toBeInTheDocument();
		});

		await fireEvent.click(screen.getByRole('button', { name: /Step along the stone curb\./ }));

		await waitFor(() => {
			const statusBanner = screen.getByRole('status');
			expect(statusBanner).toHaveTextContent('Question 1 passed!');
			expect(statusBanner).toHaveTextContent(
				'Your measured step finds solid masonry <and> keeps your boots dry.'
			);
			expect(screen.getByText('A lantern fork splits the road ahead.')).toBeInTheDocument();
		});
	});
});
