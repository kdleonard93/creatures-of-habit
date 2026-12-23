#!/usr/bin/env tsx
/**
 * Writes the game icons the app uses to src/lib/assets/game-icons.json, so the
 * full collection (6.4 MB) is not bundled. Add a name and run `pnpm icons:subset`.
 */
import { writeFileSync } from 'node:fs';
import { getIcons } from '@iconify/utils';
import { icons as gameIcons } from '@iconify-json/game-icons';

export const ICON_NAMES = [
	// Stats
	'muscle-up',
	'bullseye',
	'hearts',
	'materials-science',
	'brain',
	'three-friends',
	// Classes
	'crossed-swords',
	'boxing-glove',
	'wizard-staff',
	'holy-grail',
	'hood',
	'bowman',
	'potion-of-madness',
	'robot-grab',
	// Races
	'bandana',
	'orc-head',
	'woman-elf-face',
	'dwarf-face',
	// Bosses
	'dragon-head', 'minotaur', 'goblin-head', 'wyvern', 'hydra', 'cyclops', 'giant', 'medusa-head'
];

const subset = getIcons(gameIcons, ICON_NAMES);
if (!subset) {
	throw new Error('No icons extracted');
}

const missing = ICON_NAMES.filter((name) => !subset.icons[name]);
if (missing.length > 0) {
	throw new Error(`Unknown game-icons: ${missing.join(', ')}`);
}

const out = 'src/lib/assets/game-icons.json';
writeFileSync(out, `${JSON.stringify(subset, null, '\t')}\n`);
console.log(`Wrote ${Object.keys(subset.icons).length} icons to ${out}`);
