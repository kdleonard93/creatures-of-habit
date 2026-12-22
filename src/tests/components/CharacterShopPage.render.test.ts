import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import CharacterShopPage from '../../routes/character/shop/+page.svelte';
import { equipmentDefinitions } from '$lib/data/equipment';
import type { CharacterShopState } from '$lib/server/services/equipmentService';

function buildShopData(): CharacterShopState {
	const starterSword = equipmentDefinitions['common-sword'];
	const steelBlade = equipmentDefinitions['uncommon-steel-blade'];
	const vitalityCharm = equipmentDefinitions['common-vitality-charm'];
	const wizardStaff = equipmentDefinitions['uncommon-runed-staff'];

	return {
		creature: {
			id: 'c-1',
			name: 'Ironclad',
			class: 'warrior',
			race: 'human',
			level: 2,
			experience: 40,
			gold: 150
		},
		baseStats: {
			strength: 12,
			dexterity: 10,
			constitution: 12,
			intelligence: 10,
			wisdom: 10,
			charisma: 10
		},
		effectiveStats: {
			strength: 15,
			dexterity: 10,
			constitution: 13,
			intelligence: 10,
			wisdom: 10,
			charisma: 10
		},
		inventory: [
			{
				id: 'eq-1',
				creatureId: 'c-1',
				slot: 'weapon',
				itemId: starterSword.id,
				equipped: 1,
				acquiredAt: '2026-12-21T00:00:00.000Z',
				name: starterSword.name,
				details: starterSword
			}
		],
		catalog: [
			{ ...starterSword, owned: true, equipped: true, classEligible: true, canAfford: false },
			{ ...steelBlade, owned: false, equipped: false, classEligible: true, canAfford: true },
			{ ...vitalityCharm, owned: false, equipped: false, classEligible: true, canAfford: true },
			{ ...wizardStaff, owned: false, equipped: false, classEligible: false, canAfford: false }
		]
	};
}

describe('/character/shop/+page.svelte (rendered)', () => {
	const originalFetch = globalThis.fetch;

	afterEach(() => {
		globalThis.fetch = originalFetch;
		vi.restoreAllMocks();
	});

	it('renders gold balance, equipped loadout, class-filtered catalog, and filters by slot', async () => {
		render(CharacterShopPage, { props: { data: buildShopData() as never } });

		expect(screen.getByTestId('shop-gold-balance')).toHaveTextContent('150');
		expect(screen.getAllByText('Training Sword').length).toBeGreaterThan(0);
		expect(screen.getByText('Tempered Steel Longsword')).toBeInTheDocument();
		expect(screen.getByText('Copper Vitality Charm')).toBeInTheDocument();
		// Wizard-only item hidden while "My class only" is checked by default.
		expect(screen.queryByText('Runed Oak Staff')).not.toBeInTheDocument();

		// Switch slot filter to Accessory.
		await fireEvent.click(screen.getByRole('button', { name: /^accessory$/i }));
		expect(screen.getByText('Copper Vitality Charm')).toBeInTheDocument();
		expect(screen.queryByText('Tempered Steel Longsword')).not.toBeInTheDocument();
	});

	it('buys an item via POST /api/character/equipment/buy and updates Gold and loadout live', async () => {
		const charm = equipmentDefinitions['common-vitality-charm'];
		const starterSword = equipmentDefinitions['common-sword'];

		globalThis.fetch = vi.fn().mockResolvedValue(
			new Response(
				JSON.stringify({
					success: true,
					item: charm,
					gold: 90,
					autoEquipped: true,
					baseStats: buildShopData().baseStats,
					effectiveStats: { ...buildShopData().effectiveStats, constitution: 14 },
					inventory: [
						{
							id: 'eq-1',
							creatureId: 'c-1',
							slot: 'weapon',
							itemId: starterSword.id,
							equipped: 1,
							name: starterSword.name,
							details: starterSword
						},
						{
							id: 'eq-2',
							creatureId: 'c-1',
							slot: 'accessory',
							itemId: charm.id,
							equipped: 1,
							name: charm.name,
							details: charm
						}
					]
				}),
				{ status: 200, headers: { 'Content-Type': 'application/json' } }
			)
		) as unknown as typeof fetch;

		render(CharacterShopPage, { props: { data: buildShopData() as never } });

		await fireEvent.click(screen.getByRole('button', { name: /^accessory$/i }));
		const buyBtn = screen.getByRole('button', { name: /buy/i });
		await fireEvent.click(buyBtn);

		await waitFor(() => {
			expect(screen.getByTestId('shop-gold-balance')).toHaveTextContent('90');
		});
		expect(globalThis.fetch).toHaveBeenCalledWith(
			'/api/character/equipment/buy',
			expect.objectContaining({
				method: 'POST',
				body: JSON.stringify({ itemId: charm.id })
			})
		);
	});
});
