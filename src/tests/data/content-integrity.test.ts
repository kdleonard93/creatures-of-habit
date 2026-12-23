import { describe, it, expect } from 'vitest';
import { CreatureClass, CreatureRace, type CreatureClassType, type CreatureStats } from '$lib/types';
import { raceDefinitions } from '$lib/data/races';
import { classDefinitions } from '$lib/data/classes';
import { classSkills, describeClassSkill } from '$lib/data/classSkills';
import { equipmentDefinitions } from '$lib/data/equipment';
import { bossCatalog, getBossDefinition, pickBossAvoiding } from '$lib/data/bosses';
import { raceIcons } from '$lib/assets/raceIcons';
import { classIcons } from '$lib/assets/classIcons';
import gameIconsSubset from '$lib/assets/game-icons.json';
import { getSvg } from '$lib/utils/icons';

const VALID_STAT_KEYS = new Set<keyof CreatureStats>([
	'strength',
	'dexterity',
	'constitution',
	'intelligence',
	'wisdom',
	'charisma'
]);

const VALID_EQUIPMENT_SLOTS = new Set(['weapon', 'armor', 'accessory']);

const STAT_ICON_SLUGS = [
	'muscle-up',
	'bullseye',
	'hearts',
	'materials-science',
	'brain',
	'three-friends'
];

describe('RPG content catalog integrity', () => {
	const allRaces = Object.values(CreatureRace);
	const allClasses = Object.values(CreatureClass);
	const validClassSet = new Set<string>(allClasses);

	it('defines a complete, valid catalog entry and icon for every CreatureRace', () => {
		expect(Object.keys(raceDefinitions).sort()).toEqual([...allRaces].sort());

		for (const raceKey of allRaces) {
			const def = raceDefinitions[raceKey];
			expect(def, `missing race definition for ${raceKey}`).toBeDefined();
			expect(def.name).toBe(raceKey);
			expect(def.description.trim().length).toBeGreaterThan(0);

			const bonusEntries = Object.entries(def.statBonuses);
			expect(bonusEntries.length).toBeGreaterThan(0);
			for (const [statKey, value] of bonusEntries) {
				expect(VALID_STAT_KEYS.has(statKey as keyof CreatureStats)).toBe(true);
				expect(Number.isInteger(value)).toBe(true);
				expect(value).toBeGreaterThan(0);
			}

			expect(def.abilities.length).toBeGreaterThan(0);
			for (const ability of def.abilities) {
				expect(ability.name.trim().length).toBeGreaterThan(0);
				expect(ability.description.trim().length).toBeGreaterThan(0);
			}

			expect(def.backgroundOptions.length).toBeGreaterThan(0);
			for (const bg of def.backgroundOptions) {
				expect(bg.title.trim().length).toBeGreaterThan(0);
				expect(bg.description.trim().length).toBeGreaterThan(0);
			}

			const iconSvg = raceIcons[raceKey];
			expect(iconSvg, `missing SVG icon for race ${raceKey}`).toContain('<svg');
		}
	});

	it('defines a complete, valid catalog entry, starting equipment, and icon for every CreatureClass', () => {
		expect(Object.keys(classDefinitions).sort()).toEqual([...allClasses].sort());

		for (const classKey of allClasses) {
			const def = classDefinitions[classKey];
			expect(def, `missing class definition for ${classKey}`).toBeDefined();
			expect(def.name).toBe(classKey);
			expect(def.description.trim().length).toBeGreaterThan(0);

			expect(def.primaryStats.length).toBeGreaterThan(0);
			const uniquePrimaryStats = new Set(def.primaryStats);
			expect(uniquePrimaryStats.size).toBe(def.primaryStats.length);
			for (const stat of def.primaryStats) {
				expect(VALID_STAT_KEYS.has(stat)).toBe(true);
			}

			expect(def.startingSkills.length).toBeGreaterThan(0);
			for (const skill of def.startingSkills) {
				expect(skill.trim().length).toBeGreaterThan(0);
			}

			const usedSlots = new Set<string>();
			for (const startingItem of def.startingEquipment) {
				const item = equipmentDefinitions[startingItem.itemId];
				expect(
					item,
					`class ${classKey} references missing startingEquipment itemId "${startingItem.itemId}"`
				).toBeDefined();
				expect(startingItem.slot).toBe(item.slot);
				expect(startingItem.name).toBe(item.name);
				expect(
					usedSlots.has(startingItem.slot),
					`class ${classKey} has duplicate starting equipment slot "${startingItem.slot}"`
				).toBe(false);
				usedSlots.add(startingItem.slot);

				if (item.classRestrictions) {
					expect(
						item.classRestrictions.includes(classKey as CreatureClassType),
						`starting item "${item.id}" restricts out its own class "${classKey}"`
					).toBe(true);
				}
			}

			const iconSvg = classIcons[classKey];
			expect(iconSvg, `missing SVG icon for class ${classKey}`).toContain('<svg');
		}
	});

	it('defines one complete, valid boss skill for every CreatureClass', () => {
		expect(Object.keys(classSkills).sort()).toEqual([...allClasses].sort());
		const seenKeys = new Set<string>();
		const seenNames = new Set<string>();
		const validConditions = new Set([
			'boss_health_at_or_below',
			'boss_health_above',
			'misses_at_or_below_half',
			'today_perfect'
		]);
		for (const classKey of allClasses) {
			const skill = classSkills[classKey];
			expect(skill, `missing boss skill for ${classKey}`).toBeDefined();
			expect(skill.key.trim().length).toBeGreaterThan(0);
			expect(seenKeys.has(skill.key), `duplicate skill key "${skill.key}"`).toBe(false);
			seenKeys.add(skill.key);
			expect(skill.name.trim().length).toBeGreaterThan(0);
			expect(seenNames.has(skill.name), `duplicate skill name "${skill.name}"`).toBe(false);
			seenNames.add(skill.name);
			expect(skill.chargePercent).toBe(classKey === 'engineer' ? 20 : 25);
			expect(skill.maxUses).toBe(classKey === 'engineer' ? 3 : 2);
			expect(Number.isInteger(skill.restorePercent)).toBe(true);
			expect(skill.restorePercent).toBeGreaterThan(0);
			if (skill.strikePercent !== null) {
				expect(skill.strikePercent).toBeGreaterThan(0);
			}
			if (skill.empower) {
				expect(skill.empower.percent).toBe(50);
				expect(skill.empower.hitsDivisor).toBe(10);
			}
			expect(Boolean(skill.strikePercent !== null || skill.empower)).toBe(true);
			if (skill.bonus) {
				expect(validConditions.has(skill.bonus.condition.type)).toBe(true);
				expect(
					Boolean(skill.bonus.restorePercent !== undefined || skill.bonus.strikePercent !== undefined)
				).toBe(true);
			}
			const description = describeClassSkill(skill);
			const missesDescription = describeClassSkill(skill, { useMisses: true });
			expect(description.trim().length).toBeGreaterThan(0);
			expect(description).toContain(`${skill.restorePercent}%`);
			expect(description).toContain('as whole misses (rounded up), converted to health');
			expect(missesDescription).toContain('as whole misses (rounded up)');
			expect(missesDescription).not.toContain('converted to health');
			if (skill.strikePercent !== null) expect(description).toContain(`${skill.strikePercent}%`);
			if (skill.bonus?.restorePercent !== undefined) {
				expect(description).toContain(`${skill.bonus.restorePercent}%`);
			}
			if (skill.bonus?.strikePercent !== undefined) {
				expect(description).toContain(`${skill.bonus.strikePercent}%`);
			}
			if (skill.empower) expect(description).toContain(`${skill.empower.percent}%`);
			if (skill.bonus) {
				switch (skill.bonus.condition.type) {
					case 'boss_health_at_or_below':
					case 'boss_health_above':
						expect(description).toContain(`${skill.bonus.condition.percent}%`);
						break;
					case 'misses_at_or_below_half':
						expect(description).toContain('half or fewer of your misses');
						break;
					case 'today_perfect':
						expect(description).toContain("today's planned hits");
						break;
				}
			}
		}
	});

	it('validates every equipment catalog entry has consistent IDs, slots, tiers, prices, descriptions, bonuses, and class coverage', () => {
		const VALID_TIERS = new Set(['common', 'uncommon', 'rare', 'epic']);
		const entries = Object.entries(equipmentDefinitions);
		expect(entries.length).toBeGreaterThan(0);

		for (const [key, item] of entries) {
			expect(item.id).toBe(key);
			expect(item.name.trim().length).toBeGreaterThan(0);
			expect(VALID_EQUIPMENT_SLOTS.has(item.slot)).toBe(true);
			expect(VALID_TIERS.has(item.tier)).toBe(true);
			expect(Number.isInteger(item.price)).toBe(true);
			expect(item.price).toBeGreaterThan(0);
			expect(item.description.trim().length).toBeGreaterThan(0);

			expect(item.bonuses, `equipment "${key}" is missing bonuses`).toBeDefined();
			const bonusEntries = Object.entries(item.bonuses ?? {});
			expect(bonusEntries.length).toBeGreaterThan(0);
			for (const [statKey, value] of bonusEntries) {
				expect(VALID_STAT_KEYS.has(statKey as keyof CreatureStats)).toBe(true);
				expect(Number.isInteger(value)).toBe(true);
				expect(value).toBeGreaterThan(0);
			}

			if (item.classRestrictions) {
				expect(item.classRestrictions.length).toBeGreaterThan(0);
				const uniqueRestrictions = new Set(item.classRestrictions);
				expect(uniqueRestrictions.size).toBe(item.classRestrictions.length);
				for (const restrictedClass of item.classRestrictions) {
					expect(validClassSet.has(restrictedClass)).toBe(true);
				}
			}
		}

		// Every class must have meaningful progression options across weapon, armor, and accessory slots.
		for (const classKey of allClasses) {
			const eligible = entries
				.map(([, item]) => item)
				.filter((item) => !item.classRestrictions || item.classRestrictions.includes(classKey));
			expect(eligible.filter((i) => i.slot === 'weapon').length).toBeGreaterThanOrEqual(4);
			expect(eligible.filter((i) => i.slot === 'armor').length).toBeGreaterThanOrEqual(4);
			expect(eligible.filter((i) => i.slot === 'accessory').length).toBeGreaterThanOrEqual(5);
		}
	});

	it('defines at least 6 valid weekly bosses with bundled icons and never repeats the previous boss', () => {
		expect(bossCatalog.length).toBeGreaterThanOrEqual(6);
		const seenKeys = new Set<string>();
		const seenNames = new Set<string>();
		for (const boss of bossCatalog) {
			expect(boss.key.trim().length).toBeGreaterThan(0);
			expect(seenKeys.has(boss.key), `duplicate boss key "${boss.key}"`).toBe(false);
			seenKeys.add(boss.key);
			expect(boss.name.trim().length).toBeGreaterThan(0);
			expect(seenNames.has(boss.name), `duplicate boss name "${boss.name}"`).toBe(false);
			seenNames.add(boss.name);
			expect(boss.theme.trim().length).toBeGreaterThan(0);
			expect(boss.intro.trim().length).toBeGreaterThan(0);
			expect(boss.win.trim().length).toBeGreaterThan(0);
			expect(boss.loss.trim().length).toBeGreaterThan(0);
			expect(getBossDefinition(boss.key)).toEqual(boss);
			expect(getSvg(boss.icon), `missing boss icon "${boss.icon}"`).toContain('<svg');
		}

		for (const previous of bossCatalog) {
			for (let roll = 0; roll < 10; roll++) {
				expect(pickBossAvoiding(previous.key, () => roll / 10).key).not.toBe(previous.key);
			}
		}
	});

	it('bundles all required stat icons and valid SVG data in game-icons.json', () => {
		for (const slug of STAT_ICON_SLUGS) {
			expect(getSvg(slug), `missing bundled stat icon "${slug}"`).toContain('<svg');
		}

		const bundledKeys = Object.keys(gameIconsSubset.icons);
		expect(bundledKeys.length).toBeGreaterThanOrEqual(
			STAT_ICON_SLUGS.length + allRaces.length + allClasses.length + bossCatalog.length
		);
		for (const slug of bundledKeys) {
			expect(getSvg(slug), `bundled icon "${slug}" failed to render`).toContain('<svg');
		}
	});
});
