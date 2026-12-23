import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import { buildBossSkillView, type BossOverview } from '$lib/shared/boss';
import QuestsPage from '../../routes/quests/+page.svelte';
import { get } from 'svelte/store';
import { focusMode } from '$lib/client/focusMode';
import { resetTimeZoneSyncState, syncBrowserTimeZone } from '$lib/client/timezone';

describe('/quests/+page.svelte (rendered)', () => {
	const originalFetch = globalThis.fetch;

	beforeEach(() => {
		resetTimeZoneSyncState();
		window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
	});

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
			expect(statusBanner).toHaveTextContent('Stat check passed');
			expect(statusBanner).toHaveTextContent(
				'Your measured step finds solid masonry <and> keeps your boots dry.'
			);
			expect(screen.getByText('A lantern fork splits the road ahead.')).toBeInTheDocument();
		});
		// Answering a non-final question consumes nextQuestion directly without refetching /daily or /progress.
		const calledUrls = vi.mocked(globalThis.fetch).mock.calls.map(([url]) => String(url));
		expect(calledUrls.filter((u) => u === '/api/quests/daily')).toHaveLength(1);
		expect(calledUrls.filter((u) => u === '/api/quests/q-1/progress')).toHaveLength(1);
	});

	it('finishes timezone synchronization before requesting /api/quests/daily', async () => {
		const callOrder: string[] = [];
		let resolveTimezone!: (res: Response) => void;
		const timezonePromise = new Promise<Response>((resolve) => {
			resolveTimezone = resolve;
		});

		globalThis.fetch = vi.fn().mockImplementation((url: string) => {
			callOrder.push(url);
			if (url === '/api/user/timezone') {
				return timezonePromise;
			}
			if (url === '/api/quests/daily') {
				return Promise.resolve(
					new Response(
						JSON.stringify({
							id: 'q-tz',
							title: 'Timezone-Aligned Quest',
							description: 'Synced before load.',
							narrative: 'The sun rises on the right local day.',
							difficulty: 'easy',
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
			}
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

		render(QuestsPage, { props: { data: { userTimezone: null } } });

		await waitFor(() => {
			expect(callOrder).toEqual(['/api/user/timezone']);
		});

		resolveTimezone(new Response(JSON.stringify({ ok: true }), { status: 200 }));

		await waitFor(() => {
			expect(screen.getByText('Timezone-Aligned Quest')).toBeInTheDocument();
		});
		expect(callOrder[0]).toBe('/api/user/timezone');
		expect(callOrder[1]).toBe('/api/quests/daily');
	});

	it('reloads quest progress after an ambiguous/409 answer failure so the player is not stuck', async () => {
		let serverCurrentQuestion = 0;

		globalThis.fetch = vi.fn().mockImplementation((url: string) => {
			if (url === '/api/quests/daily') {
				return Promise.resolve(
					new Response(
						JSON.stringify({
							id: 'q-recover',
							title: 'Recovery Trial',
							description: 'Test resync.',
							narrative: 'Story.',
							difficulty: 'easy',
							status: 'active',
							currentQuestion: serverCurrentQuestion,
							totalQuestions: 5,
							correctAnswers: serverCurrentQuestion,
							statChecksPassed: serverCurrentQuestion,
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
			}
			if (url === '/api/quests/q-recover/progress') {
				return Promise.resolve(
					new Response(
						JSON.stringify({
							currentQuestion: serverCurrentQuestion,
							totalQuestions: 5,
							correctAnswers: serverCurrentQuestion,
							questions: [
								{
									id: 'qq-1',
									questionNumber: 1,
									questionText: 'Stale Question 1',
									choiceA: 'Pick A1',
									choiceB: 'Pick B1',
									requiredStat: 'strength',
									difficultyThreshold: 10
								},
								{
									id: 'qq-2',
									questionNumber: 2,
									questionText: 'Recovered Question 2',
									choiceA: 'Pick A2',
									choiceB: 'Pick B2',
									requiredStat: 'wisdom',
									difficultyThreshold: 10
								}
							]
						}),
						{ status: 200 }
					)
				);
			}
			if (url === '/api/quests/q-recover/answer') {
				// Simulate server already committed Q1 before response was lost / 409 conflict
				serverCurrentQuestion = 1;
				return Promise.resolve(
					new Response(JSON.stringify({ error: 'Question has already been answered' }), {
						status: 409,
						headers: { 'content-type': 'application/json' }
					})
				);
			}
			return Promise.resolve(new Response('{}', { status: 404 }));
		}) as unknown as typeof fetch;

		render(QuestsPage);

		await waitFor(() => {
			expect(screen.getByText('Stale Question 1')).toBeInTheDocument();
		});

		await fireEvent.click(screen.getByRole('button', { name: /Pick A1/ }));

		await waitFor(() => {
			expect(screen.getByText('Recovered Question 2')).toBeInTheDocument();
		});
	});

	it('reloads quest progress when an HTTP 200 answer response fails JSON decoding', async () => {
		let serverCurrentQuestion = 0;

		globalThis.fetch = vi.fn().mockImplementation((url: string) => {
			if (url === '/api/quests/daily') {
				return Promise.resolve(
					new Response(
						JSON.stringify({
							id: 'q-decode',
							title: 'Decode Trial',
							description: 'Test 200 body failure recovery.',
							narrative: 'Story.',
							difficulty: 'easy',
							status: 'active',
							currentQuestion: serverCurrentQuestion,
							totalQuestions: 5,
							correctAnswers: serverCurrentQuestion,
							statChecksPassed: serverCurrentQuestion,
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
			}
			if (url === '/api/quests/q-decode/progress') {
				return Promise.resolve(
					new Response(
						JSON.stringify({
							currentQuestion: serverCurrentQuestion,
							totalQuestions: 5,
							correctAnswers: serverCurrentQuestion,
							questions: [
								{
									id: 'qq-1',
									questionNumber: 1,
									questionText: 'Initial Question 1',
									choiceA: 'Choose A1',
									choiceB: 'Choose B1',
									requiredStat: 'strength',
									difficultyThreshold: 10
								},
								{
									id: 'qq-2',
									questionNumber: 2,
									questionText: 'Resynced Question 2',
									choiceA: 'Choose A2',
									choiceB: 'Choose B2',
									requiredStat: 'wisdom',
									difficultyThreshold: 10
								}
							]
						}),
						{ status: 200 }
					)
				);
			}
			if (url === '/api/quests/q-decode/answer') {
				// Server committed Q1 and returned HTTP 200 headers, but the body was truncated.
				serverCurrentQuestion = 1;
				return Promise.resolve(new Response('{ truncated', { status: 200 }));
			}
			return Promise.resolve(new Response('{}', { status: 404 }));
		}) as unknown as typeof fetch;

		render(QuestsPage);

		await waitFor(() => {
			expect(screen.getByText('Initial Question 1')).toBeInTheDocument();
		});

		await fireEvent.click(screen.getByRole('button', { name: /Choose A1/ }));

		await waitFor(() => {
			expect(screen.getByText('Resynced Question 2')).toBeInTheDocument();
		});
	});

	it('renders a single QuestTimer and hides the redundant creature stats card when quest is completed', async () => {
		globalThis.fetch = vi.fn().mockImplementation((url: string) => {
			const path = url.split('?')[0];
			if (path === '/api/user/timezone') return Promise.resolve(Response.json({ success: true }));
			if (path === '/api/quests/boss') {
				return Promise.resolve(Response.json({
					state: 'not_enough',
					weekStart: '2026-01-05',
					weekEnd: '2026-01-11',
					minPlannedHits: 5,
					preview: { totalPlannedHits: 0 },
					encounter: null
				}));
			}
			if (url === '/api/quests/daily') {
				return Promise.resolve(
					new Response(
						JSON.stringify({
							id: 'q-done',
							title: 'Completed Trial',
							description: 'Already finished today.',
							narrative: 'The vault stands open.',
							difficulty: 'medium',
							status: 'completed',
							currentQuestion: 5,
							totalQuestions: 5,
							correctAnswers: 4,
							statChecksPassed: 5,
							expRewardBase: 50,
							expRewardBonus: 100
						}),
						{ status: 200 }
					)
				);
			}
			return Promise.resolve(
				new Response(
					JSON.stringify({
						strength: 12,
						dexterity: 10,
						constitution: 10,
						intelligence: 10,
						wisdom: 10,
						charisma: 10,
						statBoostPoints: 2,
						availableLevelPoints: 0,
						totalAvailablePoints: 2,
						level: 2,
						baseStatCap: 17
					}),
					{ status: 200 }
				)
			);
		}) as unknown as typeof fetch;

		render(QuestsPage);

		await waitFor(() => {
			expect(screen.getByText('Completed Trial')).toBeInTheDocument();
		});

		expect(screen.getByText('5/5 stat checks passed')).toBeInTheDocument();
		expect(screen.getAllByText(/Next quest in/i)).toHaveLength(1);
		expect(await screen.findByText('Stat Points')).toBeInTheDocument();
		expect(screen.queryByText('Your Creature Stats')).not.toBeInTheDocument();
	});

	it('renders the weekly boss section and starts a fight from the button', async () => {
		const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
			const path = url.split('?')[0];
			if (path === '/api/user/timezone') {
				return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
			}
			if (path === '/api/quests/boss') {
				return Promise.resolve(Response.json({
					state: 'not_started',
					weekStart: '2026-01-05',
					weekEnd: '2026-01-11',
					minPlannedHits: 5,
					preview: { totalPlannedHits: 12 },
					encounter: null
				}));
			}
			if (url === '/api/quests/daily') {
				return Promise.resolve(
					new Response(
						JSON.stringify({
							id: 'q-boss',
							title: 'Boss Week Quest',
							description: 'Test quest.',
							narrative: 'Story.',
							difficulty: 'easy',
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
			}
			if (url === '/api/character/stat-boost-points') {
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
			}
			if (path === '/api/quests/boss/start' && init?.method === 'POST') {
				return Promise.resolve(
					new Response(
						JSON.stringify({
							success: true,
							encounter: {
								id: 'enc-1',
								weekStart: '2026-01-05',
								weekEnd: '2026-01-11',
								bossKey: 'ironhorn',
								bossName: 'Ironhorn the Minotaur',
								bossIcon: 'minotaur',
								bossTheme: 'a labyrinth of rusted iron and echoing hoofbeats',
								story: {
									intro: 'Ironhorn waits at the center of the rusted maze.',
									win: 'The gate swings wide.',
									loss: 'The maze stays quiet.'
								},
								storySource: 'fallback',
								totalPlannedHits: 5,
								bossHealth: 350,
								bossHealthMax: 350,
								hearts: 3,
								heartsMax: 3,
								playerHealth: 14,
								playerHealthMax: 20,
								status: 'active',
								createdAt: '2026-01-05 12:00:00',
								endedAt: null,
								daysLeft: 2,
								todayHits: { actual: 0, planned: 5 },
								totalActualHits: 0,
								rewards: null
							}
						}),
						{ status: 200 }
					)
				);
			}
			return Promise.resolve(new Response('{}', { status: 404 }));
		}) as unknown as typeof fetch;
		globalThis.fetch = fetchMock;

		render(QuestsPage, {
			props: {
				data: {
					userTimezone: 'UTC',
					boss: {
						state: 'not_started',
						weekStart: '2026-01-05',
						weekEnd: '2026-01-11',
						minPlannedHits: 5,
						preview: { totalPlannedHits: 12 },
						encounter: null
					}
				}
			}
		});

		const startButton = await screen.findByRole('button', { name: 'Start Weekly Boss Fight' });
		await fireEvent.click(startButton);

		await waitFor(() => {
			expect(screen.getByText('Ironhorn the Minotaur')).toBeInTheDocument();
		});
		expect(screen.getByText('Boss health')).toBeInTheDocument();
		expect(screen.getByText('14 / 20 HP')).toBeInTheDocument();
		expect(screen.getByText(/You can miss 2 more/)).toBeInTheDocument();
		expect(fetchMock).toHaveBeenCalledWith(
			expect.stringContaining('/api/quests/boss/start?'),
			expect.objectContaining({ method: 'POST' })
		);
	});

	it('ignores an earlier delayed boss response after a start and leaves daily quest progress alone', async () => {
		resetTimeZoneSyncState();
		const activeEncounter = {
			id: 'enc-race',
			weekStart: '2026-01-05',
			weekEnd: '2026-01-11',
			bossKey: 'ironhorn',
			bossName: 'Ironhorn the Minotaur',
			bossIcon: 'minotaur',
			bossTheme: 'a labyrinth of rusted iron and echoing hoofbeats',
			story: { intro: 'Ironhorn waits.', win: 'Gate opens.', loss: 'Maze stays quiet.' },
			storySource: 'fallback',
			totalPlannedHits: 5,
			bossHealth: 350,
			bossHealthMax: 350,
			hearts: 3,
			heartsMax: 3,
			playerHealth: 14,
			playerHealthMax: 20,
			status: 'active',
			daysLeft: 1,
			todayHits: { actual: 0, planned: 5 },
			rewards: null
		};
		const staleBoss = {
			state: 'not_started' as const,
			weekStart: '2026-01-05',
			weekEnd: '2026-01-11',
			minPlannedHits: 5,
			preview: { totalPlannedHits: 5 },
			encounter: null
		};
		const questPayload = {
			id: 'q-race',
			title: 'Boss Week Quest',
			description: 'Test quest.',
			narrative: 'Story.',
			difficulty: 'easy',
			status: 'available',
			currentQuestion: 0,
			totalQuestions: 5,
			correctAnswers: 0,
			statChecksPassed: 0,
			expRewardBase: 50,
			expRewardBonus: 100
		};
		const statsPayload = {
			strength: 10,
			dexterity: 10,
			constitution: 10,
			intelligence: 10,
			wisdom: 10,
			charisma: 10,
			statBoostPoints: 0,
			availableLevelPoints: 0
		};
		let resolveFirstBoss!: (response: Response) => void;
		let dailyCalls = 0;
		const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
			const path = url.split('?')[0];
			if (path === '/api/user/timezone') return Promise.resolve(Response.json({ ok: true }));
			if (url === '/api/quests/daily') {
				dailyCalls++;
				return Promise.resolve(Response.json(questPayload));
			}
			if (path === '/api/quests/boss') {
				return new Promise<Response>((resolve) => {
					resolveFirstBoss = resolve;
				});
			}
			if (url === '/api/character/stat-boost-points') return Promise.resolve(Response.json(statsPayload));
			if (path === '/api/quests/boss/start' && init?.method === 'POST') {
				return Promise.resolve(Response.json({ success: true, encounter: activeEncounter }));
			}
			return Promise.resolve(new Response('{}', { status: 404 }));
		}) as unknown as typeof fetch;
		globalThis.fetch = fetchMock;

		render(QuestsPage, {
			props: { data: { userTimezone: 'UTC', boss: staleBoss } }
		});
		await fireEvent.click(await screen.findByRole('button', { name: 'Start Weekly Boss Fight' }));
		await waitFor(() => expect(screen.getByText('Ironhorn the Minotaur')).toBeInTheDocument());
		expect(dailyCalls).toBe(1);

		resolveFirstBoss(Response.json(staleBoss));
		await new Promise((resolve) => setTimeout(resolve, 0));
		await waitFor(() => {
			expect(screen.getByText('Ironhorn the Minotaur')).toBeInTheDocument();
			expect(screen.queryByRole('button', { name: 'Start Weekly Boss Fight' })).toBeNull();
		});
	});

	describe('focus mode', () => {
		const question = (n: number) => ({
			id: `fq-${n}`,
			questionNumber: n,
			questionText: `Focus question ${n}`,
			choiceA: `Pick A${n}`,
			choiceB: `Pick B${n}`,
			requiredStat: 'strength',
			difficultyThreshold: 10
		});
		const boss: BossOverview = {
			state: 'not_started',
			weekStart: '2026-01-05',
			weekEnd: '2026-01-11',
			minPlannedHits: 5,
			preview: { totalPlannedHits: 12 },
			encounter: null
		};

		function mockQuest(status: 'available' | 'active', points = 0, finalAnswer = false) {
			const quest = {
				id: 'q-focus',
				title: 'Focus Trial',
				description: 'One thing at a time.',
				narrative: 'Story.',
				difficulty: 'easy',
				status,
				currentQuestion: 0,
				totalQuestions: 5,
				correctAnswers: 0,
				statChecksPassed: 0,
				expRewardBase: 50,
				expRewardBonus: 100
			};
			const responses: Record<string, unknown> = {
				'/api/user/timezone': { success: true },
				'/api/quests/daily': quest,
				'/api/quests/boss': boss,
				'/api/character/stat-boost-points': {
					strength: 17,
					dexterity: 10,
					constitution: 10,
					intelligence: 10,
					wisdom: 10,
					charisma: 10,
					statBoostPoints: points,
					availableLevelPoints: 0
				},
				'/api/quests/q-focus/progress': {
					currentQuestion: 0,
					totalQuestions: 5,
					correctAnswers: 0,
					questions: [question(1), question(2)]
				},
				'/api/quests/q-focus/activate': {
					quest: { ...quest, status: 'active' },
					firstQuestion: question(1)
				},
				'/api/quests/q-focus/answer': finalAnswer
					? { correct: true, currentQuestion: 5, questComplete: true, rewards: { exp: 50 } }
					: { correct: true, currentQuestion: 1, questComplete: false, nextQuestion: question(2) }
			};
			globalThis.fetch = vi.fn().mockImplementation((url: string) => {
				const body = responses[url.split('?')[0]];
				return Promise.resolve(body ? Response.json(body) : new Response('{}', { status: 404 }));
			}) as unknown as typeof fetch;
			return render(QuestsPage, { props: { data: { userTimezone: 'UTC', boss } } });
		}

		it('starts with only the question in view, and moves to the top of each new one', async () => {
			mockQuest('available');
			await fireEvent.click(await screen.findByRole('button', { name: 'Start Quest' }));

			expect(await screen.findByText('Focus question 1')).toBeInTheDocument();
			expect(screen.queryByText('Weekly Boss Fight')).toBeNull();
			expect(screen.queryByRole('heading', { name: 'Daily Quest' })).toBeNull();
			expect(get(focusMode)).toBe(true);
			await waitFor(() =>
				expect(screen.getByRole('heading', { name: 'Question 1 of 5' })).toHaveFocus()
			);
			expect(window.scrollTo).toHaveBeenCalledTimes(1);
			expect(window.scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: 'instant' });

			const announcer = screen.getByRole('status');
			expect(announcer.textContent).toBe('');
			await fireEvent.click(screen.getByRole('button', { name: /Pick A1/ }));
			expect(await screen.findByText('Focus question 2')).toBeInTheDocument();
			expect(screen.getByRole('status')).toBe(announcer);
			expect(announcer).toHaveTextContent('Question 1 passed!');
			await waitFor(() =>
				expect(screen.getByRole('heading', { name: 'Question 2 of 5' })).toHaveFocus()
			);
			expect(window.scrollTo).toHaveBeenCalledTimes(2);
		});

		it('resumes an active quest, and keeps its place through exit and continue', async () => {
			mockQuest('active');
			expect(await screen.findByText('Focus question 1')).toBeInTheDocument();
			await fireEvent.click(screen.getByRole('button', { name: 'Exit' }));

			expect(screen.queryByText('Focus question 1')).toBeNull();
			expect(screen.getByText('Weekly Boss Fight')).toBeInTheDocument();
			expect(get(focusMode)).toBe(false);
			await waitFor(() =>
				expect(screen.getByRole('heading', { name: 'Daily Quest' })).toHaveFocus()
			);

			await fireEvent.click(screen.getByRole('button', { name: 'Continue Quest' }));
			expect(await screen.findByText('Focus question 1')).toBeInTheDocument();
			expect(get(focusMode)).toBe(true);
		});

		it('returns to the results and the boss after the last answer', async () => {
			mockQuest('active', 0, true);
			await screen.findByText('Focus question 1');
			const announcer = screen.getByRole('status');
			await fireEvent.click(screen.getByRole('button', { name: /Pick A1/ }));
			expect(await screen.findByText('Rewards earned:')).toBeInTheDocument();
			expect(screen.getByRole('status')).toBe(announcer);
			expect(announcer).toHaveTextContent('Question 1 passed!');
			expect(screen.getByText('Weekly Boss Fight')).toBeInTheDocument();
			expect(get(focusMode)).toBe(false);
		});

		it('opens stats in a sheet without leaving the question', async () => {
			// jsdom has no Web Animations, which the sheet's transition needs.
			Element.prototype.animate = vi.fn(() => ({ cancel: vi.fn(), finished: Promise.resolve() })) as never;
			mockQuest('active', 2);
			await screen.findByText('Focus question 1');
			await fireEvent.click(screen.getByRole('button', { name: /Stats\s+2 to spend/ }));
			const sheet = await screen.findByRole('dialog');
			expect(sheet).toHaveTextContent('Your Creature Stats');
			expect(sheet).toHaveTextContent('17');
			expect(screen.getByText('Focus question 1')).toBeInTheDocument();
		});

		it('gives the header and footer back when leaving the page mid-quest', async () => {
			const { unmount } = mockQuest('active');
			await screen.findByText('Focus question 1');
			expect(get(focusMode)).toBe(true);
			unmount();
			expect(get(focusMode)).toBe(false);
		});
	});

	describe('boss loading', () => {
		const activeBoss: BossOverview = {
			state: 'active',
			weekStart: '2026-01-05',
			weekEnd: '2026-01-11',
			minPlannedHits: 5,
			preview: null,
			encounter: {
				id: 'enc-load',
				today: '2026-01-05',
				weekStart: '2026-01-05',
				weekEnd: '2026-01-11',
				bossKey: 'ironhorn',
				bossName: 'Ironhorn the Minotaur',
				bossIcon: 'minotaur',
				bossTheme: 'a labyrinth',
				story: { intro: 'Ironhorn waits.', win: 'Gate opens.', loss: 'Maze stays quiet.' },
				storySource: 'fallback',
				totalPlannedHits: 5,
				bossHealth: 248,
				bossHealthMax: 350,
				hearts: 3,
				heartsMax: 3,
				playerHealth: 14,
				playerHealthMax: 20,
				status: 'active',
				daysLeft: 0,
				todayHits: { actual: 0, planned: 0 },
				rewards: null,
				skill: null
			}
		};
		const lostBoss: BossOverview = {
			...activeBoss,
			state: 'not_started',
			preview: { totalPlannedHits: 35 },
			encounter: { ...activeBoss.encounter!, status: 'lost', rewards: { xp: 50, gold: 25 } }
		};

		function mockApi(handlers: Record<string, () => Response>) {
			const calls: string[] = [];
			globalThis.fetch = vi.fn().mockImplementation((url: string) => {
				calls.push(url);
				const handler = handlers[url.split('?')[0]];
				return Promise.resolve(handler ? handler() : new Response('{}', { status: 404 }));
			}) as unknown as typeof fetch;
			return calls;
		}
		const failed = () => Response.json({ error: 'Internal server error' }, { status: 500 });
		const countStats = (calls: string[]) =>
			calls.filter((url) => url === '/api/character/stat-boost-points').length;

		it('shows a settled fight when the daily quest fails, and reloads stats for the payout', async () => {
			resetTimeZoneSyncState();
			const calls = mockApi({
				'/api/user/timezone': () => Response.json({ ok: true }),
				'/api/quests/daily': failed,
				'/api/quests/boss': () => Response.json(lostBoss)
			});
			render(QuestsPage, { props: { data: { userTimezone: 'UTC', boss: activeBoss } } });
			expect(await screen.findByText('Defeat')).toBeInTheDocument();
			expect(await screen.findByText('Error loading quest')).toBeInTheDocument();
			await waitFor(() => expect(countStats(calls)).toBe(2));
		});

		it('offers a retry when only the boss fails to load', async () => {
			resetTimeZoneSyncState();
			let fail = true;
			mockApi({
				'/api/user/timezone': () => Response.json({ ok: true }),
				'/api/quests/boss': () => (fail ? failed() : Response.json(lostBoss))
			});
			render(QuestsPage, { props: { data: { userTimezone: 'UTC', boss: activeBoss } } });
			const retry = await screen.findByRole('button', { name: 'Reload boss fight' });
			fail = false;
			await fireEvent.click(retry);
			expect(await screen.findByText('Defeat')).toBeInTheDocument();
			expect(screen.queryByRole('button', { name: 'Reload boss fight' })).toBeNull();
		});

		it('never settles or starts a fight when the time zone could not be saved', async () => {
			resetTimeZoneSyncState();
			let saved = false;
			const calls = mockApi({
				'/api/user/timezone': () => (saved ? Response.json({ success: true }) : failed()),
				'/api/quests/boss': () => Response.json(activeBoss),
				'/api/quests/boss/start': () => Response.json({ success: true })
			});
			render(QuestsPage, {
				props: { data: { userTimezone: 'Asia/Tokyo', boss: lostBoss } }
			});
			const retry = await screen.findByRole('button', { name: 'Reload boss fight' });
			await fireEvent.click(screen.getByRole('button', { name: 'Start Weekly Boss Fight' }));
			await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
			expect(calls.filter((url) => url.startsWith('/api/quests/boss'))).toEqual([]);

			saved = true;
			await fireEvent.click(retry);
			expect(await screen.findByText('Active')).toBeInTheDocument();
		});

		it('saves the time zone again when an earlier sync no longer matches the page data', async () => {
			resetTimeZoneSyncState();
			const calls = mockApi({
				'/api/user/timezone': () => Response.json({ success: true }),
				'/api/quests/boss': () => Response.json(activeBoss)
			});
			await syncBrowserTimeZone('Asia/Tokyo');
			calls.length = 0;
			render(QuestsPage, {
				props: { data: { userTimezone: 'Asia/Tokyo', boss: lostBoss } }
			});
			expect(await screen.findByText('Active')).toBeInTheDocument();
			expect(calls.indexOf('/api/user/timezone')).toBeGreaterThanOrEqual(0);
			expect(calls.indexOf('/api/user/timezone')).toBeLessThan(
				calls.findIndex((url) => url.startsWith('/api/quests/boss'))
			);
		});

		it('loads the boss after its server snapshot failed', async () => {
			resetTimeZoneSyncState();
			mockApi({
				'/api/user/timezone': () => Response.json({ ok: true }),
				'/api/quests/boss': () => Response.json(activeBoss)
			});
			render(QuestsPage, { props: { data: { userTimezone: 'UTC', boss: null } } });
			expect(await screen.findByText('Active')).toBeInTheDocument();
		});

		it('refreshes the plan when a start is rejected for too few habits', async () => {
			resetTimeZoneSyncState();
			let rejected = false;
			const tooFew: BossOverview = {
				...lostBoss,
				state: 'not_enough',
				preview: { totalPlannedHits: 4 },
				encounter: null
			};
			mockApi({
				'/api/user/timezone': () => Response.json({ ok: true }),
				'/api/quests/boss': () => Response.json(rejected ? tooFew : lostBoss),
				'/api/quests/boss/start': () => {
					rejected = true;
					return Response.json({ error: 'Not enough' }, { status: 400 });
				}
			});
			render(QuestsPage, { props: { data: { userTimezone: 'UTC', boss: lostBoss } } });
			await fireEvent.click(
				await screen.findByRole('button', { name: 'Start Weekly Boss Fight' })
			);
			expect(await screen.findByText(/This week has 4 planned hits/)).toBeInTheDocument();
			expect(await screen.findByRole('alert')).toHaveTextContent('Not enough');
			expect(screen.queryByRole('button', { name: 'Start Weekly Boss Fight' })).toBeNull();
		});

		it('reloads the boss when a start conflicts with another tab', async () => {
			resetTimeZoneSyncState();
			let started = false;
			mockApi({
				'/api/user/timezone': () => Response.json({ ok: true }),
				'/api/quests/boss': () => Response.json(started ? activeBoss : lostBoss),
				'/api/quests/boss/start': () => {
					started = true;
					return Response.json({ error: 'Already started' }, { status: 409 });
				}
			});
			render(QuestsPage, { props: { data: { userTimezone: 'UTC', boss: lostBoss } } });
			await fireEvent.click(
				await screen.findByRole('button', { name: 'Start Weekly Boss Fight' })
			);
			expect(await screen.findByText('Active')).toBeInTheDocument();
			expect(screen.queryByRole('button', { name: 'Start Weekly Boss Fight' })).toBeNull();
		});

		const readySkill = buildBossSkillView({
			classType: 'warrior',
			plannedHits: 5,
			bossHealth: 248,
			bossHealthMax: 350,
			hearts: 3,
			heartsMax: 3,
			playerHealthMax: 20,
			landedHits: 2,
			skillUses: 0,
			todayHits: { actual: 1, planned: 5 },
			currentDamage: 102
		});
		const skillBoss: BossOverview = {
			...activeBoss,
			encounter: { ...activeBoss.encounter!, skill: readySkill }
		};
		const questPayload = {
			id: 'q-skill',
			title: 'Boss Skill Quest',
			description: 'Test quest.',
			narrative: 'Story.',
			difficulty: 'easy',
			status: 'available',
			currentQuestion: 0,
			totalQuestions: 5,
			correctAnswers: 0,
			statChecksPassed: 0,
			expRewardBase: 50,
			expRewardBonus: 100
		};
		const statsPayload = {
			strength: 10,
			dexterity: 10,
			constitution: 10,
			intelligence: 10,
			wisdom: 10,
			charisma: 10,
			statBoostPoints: 0,
			availableLevelPoints: 0
		};

		it('posts today and the seen uses when using a boss skill and updates the card', async () => {
			resetTimeZoneSyncState();
			const updatedSkill = buildBossSkillView({
				classType: 'warrior',
				plannedHits: 5,
				bossHealth: 233,
				bossHealthMax: 350,
				hearts: 3,
				heartsMax: 3,
				playerHealthMax: 20,
				landedHits: 2,
				skillUses: 1,
				todayHits: { actual: 1, planned: 5 },
				currentDamage: 102
			});
			const updatedEncounter = {
				...skillBoss.encounter!,
				bossHealth: 233,
				skill: updatedSkill
			};
			const calls: Array<{ url: string; init?: RequestInit }> = [];
			globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
				calls.push({ url, init });
				const path = url.split('?')[0];
				if (path === '/api/user/timezone') return Promise.resolve(Response.json({ ok: true }));
				if (path === '/api/quests/boss') return Promise.resolve(Response.json(skillBoss));
				if (url === '/api/quests/daily') return Promise.resolve(Response.json(questPayload));
				if (url === '/api/character/stat-boost-points') {
					return Promise.resolve(Response.json(statsPayload));
				}
				if (path === '/api/quests/boss/skill' && init?.method === 'POST') {
					return Promise.resolve(
						Response.json({
							success: true,
							skillKey: 'finishing_blow',
							skillName: 'Finishing Blow',
							damage: 15,
							missesRestored: 0,
							healthRestored: 0,
							empoweredHitsAdded: 0,
							remainingHealth: 233,
							result: null,
							rewards: null,
							encounter: updatedEncounter
						})
					);
				}
				return Promise.resolve(new Response('{}', { status: 404 }));
			}) as unknown as typeof fetch;

			render(QuestsPage, {
				props: { data: { userTimezone: 'UTC', boss: skillBoss } }
			});
			await fireEvent.click(await screen.findByRole('button', { name: 'Use Skill' }));
			await waitFor(() => {
				expect(screen.getByText('Uses left: 1 / 2')).toBeInTheDocument();
			});
			const skillCall = calls.find((call) => call.url === '/api/quests/boss/skill');
			expect(skillCall?.init?.method).toBe('POST');
			const body = JSON.parse(String(skillCall?.init?.body)) as {
				today: string;
				uses: number;
				encounterId: string;
				expectedDamage: number;
				expectedRestoredMisses: number;
				expectedRestoredHealth: number;
			};
			expect(body.uses).toBe(0);
			expect(body.today).toBe(skillBoss.encounter?.today);
			expect(body.encounterId).toBe(skillBoss.encounter?.id);
			expect(body.expectedDamage).toBe(readySkill.strikeDamage);
			expect(body.expectedRestoredMisses).toBe(readySkill.restoredMisses);
			expect(body.expectedRestoredHealth).toBe(readySkill.restoredHealth);
			expect(screen.getByText('233 / 350')).toBeInTheDocument();
		});

		it('reloads the boss when a skill use conflicts and refreshes stats after a skill win', async () => {
			resetTimeZoneSyncState();
			let bossLoads = 0;
			const calls: string[] = [];
			globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
				calls.push(url);
				const path = url.split('?')[0];
				if (path === '/api/user/timezone') return Promise.resolve(Response.json({ ok: true }));
				if (path === '/api/quests/boss') {
					bossLoads++;
					return Promise.resolve(Response.json(bossLoads === 1 ? skillBoss : lostBoss));
				}
				if (url === '/api/quests/daily') return Promise.resolve(Response.json(questPayload));
				if (url === '/api/character/stat-boost-points') {
					return Promise.resolve(Response.json(statsPayload));
				}
				if (path === '/api/quests/boss/skill' && init?.method === 'POST') {
					return Promise.resolve(
						Response.json({ error: 'The fight changed. Reload and try again.' }, { status: 409 })
					);
				}
				return Promise.resolve(new Response('{}', { status: 404 }));
			}) as unknown as typeof fetch;
			render(QuestsPage, {
				props: { data: { userTimezone: 'UTC', boss: skillBoss } }
			});
			await waitFor(() =>
				expect(screen.getByRole('button', { name: 'Use Skill' })).not.toBeDisabled()
			);
			await fireEvent.click(screen.getByRole('button', { name: 'Use Skill' }));
			expect(await screen.findByText('Defeat')).toBeInTheDocument();
			expect(bossLoads).toBeGreaterThanOrEqual(2);

			resetTimeZoneSyncState();
			calls.length = 0;
			const wonEncounter = {
				...skillBoss.encounter!,
				status: 'won' as const,
				bossHealth: 0,
				rewards: { xp: 150, gold: 100 },
				skill: null
			};
			globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
				calls.push(url);
				const path = url.split('?')[0];
				if (path === '/api/user/timezone') return Promise.resolve(Response.json({ ok: true }));
				if (path === '/api/quests/boss') return Promise.resolve(Response.json(skillBoss));
				if (url === '/api/quests/daily') return Promise.resolve(Response.json(questPayload));
				if (url === '/api/character/stat-boost-points') {
					return Promise.resolve(Response.json(statsPayload));
				}
				if (path === '/api/quests/boss/skill' && init?.method === 'POST') {
					return Promise.resolve(
						Response.json({
							success: true,
							skillKey: 'finishing_blow',
							skillName: 'Finishing Blow',
							damage: 350,
							missesRestored: 0,
							healthRestored: 0,
							empoweredHitsAdded: 0,
							remainingHealth: 0,
							result: 'won',
							rewards: { xp: 150, gold: 100 },
							encounter: wonEncounter
						})
					);
				}
				return Promise.resolve(new Response('{}', { status: 404 }));
			}) as unknown as typeof fetch;
			render(QuestsPage, {
				props: { data: { userTimezone: 'UTC', boss: skillBoss } }
			});
			await fireEvent.click(await screen.findByRole('button', { name: 'Use Skill' }));
			expect(await screen.findByText('Victory')).toBeInTheDocument();
			expect(screen.getByText(/150 XP, 100 Gold/)).toBeInTheDocument();
			await waitFor(() =>
				expect(calls.filter((url) => url === '/api/character/stat-boost-points')).toHaveLength(2)
			);
		});

		it('reloads the boss after an ambiguous skill response without retrying the mutation', async () => {
			resetTimeZoneSyncState();
			let bossLoads = 0;
			const calls: Array<{ url: string; method?: string }> = [];
			const wonBoss: BossOverview = {
				state: 'won',
				weekStart: '2026-01-05',
				weekEnd: '2026-01-11',
				minPlannedHits: 5,
				preview: null,
				encounter: {
					...skillBoss.encounter!,
					status: 'won',
					bossHealth: 0,
					rewards: { xp: 150, gold: 100 },
					skill: null
				}
			};
			globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
				calls.push({ url, method: init?.method });
				const path = url.split('?')[0];
				if (path === '/api/user/timezone') return Promise.resolve(Response.json({ ok: true }));
				if (path === '/api/quests/boss') {
					bossLoads++;
					return Promise.resolve(Response.json(bossLoads === 1 ? skillBoss : wonBoss));
				}
				if (url === '/api/quests/daily') return Promise.resolve(Response.json(questPayload));
				if (url === '/api/character/stat-boost-points') {
					return Promise.resolve(Response.json(statsPayload));
				}
				if (path === '/api/quests/boss/skill' && init?.method === 'POST') {
					return Promise.reject(new Error('network down'));
				}
				return Promise.resolve(new Response('{}', { status: 404 }));
			}) as unknown as typeof fetch;
			render(QuestsPage, {
				props: { data: { userTimezone: 'UTC', boss: skillBoss } }
			});
			await waitFor(() =>
				expect(screen.getByRole('button', { name: 'Use Skill' })).not.toBeDisabled()
			);
			await fireEvent.click(screen.getByRole('button', { name: 'Use Skill' }));
			expect(await screen.findByText('Victory')).toBeInTheDocument();
			expect(screen.getByText(/150 XP, 100 Gold/)).toBeInTheDocument();
			expect(
				calls.filter((call) => call.url === '/api/quests/boss/skill' && call.method === 'POST')
			).toHaveLength(1);
			expect(bossLoads).toBeGreaterThanOrEqual(2);
		});
	});
});
