import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import CharacterDetailsPage from '../../routes/character/details/+page.svelte';
import { classSkills, describeClassSkill } from '$lib/data/classSkills';
import type { CreatureClassType } from '$lib/types';

function pageData(creatureClass: CreatureClassType) {
	return {
		creature: {
			id: 'c1',
			userId: 'u1',
			name: 'Aurelia',
			class: creatureClass,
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
		activeDays: 0,
		unlockedMilestones: []
	};
}

describe('Character Details boss skill', () => {
	it('shows the real class skill without text-only abilities or skill badges', () => {
		render(CharacterDetailsPage, { props: { data: pageData('warrior') as never } });

		expect(screen.getByText('Boss Skill')).toBeInTheDocument();
		expect(screen.getByText(classSkills.warrior.name)).toBeInTheDocument();
		expect(screen.getByText(describeClassSkill(classSkills.warrior))).toBeInTheDocument();
		expect(screen.getByText(/Available from level 1/)).toBeInTheDocument();

		expect(screen.queryByText('Class Abilities')).not.toBeInTheDocument();
		expect(screen.queryByText("Warrior's Resolve")).not.toBeInTheDocument();
		expect(screen.queryByText('Battle Rhythm')).not.toBeInTheDocument();
		expect(screen.queryByText('Skills')).not.toBeInTheDocument();
		expect(screen.queryByText('Combat Focus')).not.toBeInTheDocument();
		expect(screen.getByText('Racial Abilities')).toBeInTheDocument();
		expect(screen.getByText('Versatile Spirit')).toBeInTheDocument();
	});

	it('shows the right skill for another class', () => {
		render(CharacterDetailsPage, { props: { data: pageData('engineer') as never } });
		expect(screen.getByText(classSkills.engineer.name)).toBeInTheDocument();
		expect(screen.getByText(describeClassSkill(classSkills.engineer))).toBeInTheDocument();
	});
});
