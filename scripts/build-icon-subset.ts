#!/usr/bin/env tsx
/**
 * Build the small Game Icons subset the app actually renders.
 *
 * Importing `@iconify-json/game-icons` directly pulls the entire collection
 * (~4,000 icons, a 6.4 MB client chunk) into the browser bundle. Instead, the
 * icons listed in ICON_NAMES are extracted into src/lib/assets/game-icons.json.
 *
 * Add a name to ICON_NAMES and re-run `pnpm icons:subset` when the UI needs a
 * new icon. Browse names at https://icon-sets.iconify.design/game-icons/.
 */
import { writeFileSync } from 'node:fs';
import { getIcons } from '@iconify/utils';
import { icons as gameIcons } from '@iconify-json/game-icons';

export const ICON_NAMES = [
	// Stats (quests page, StatBoostPanel)
	'muscle-up',
	'bullseye',
	'hearts',
	'materials-science',
	'brain',
	'three-friends',
	// Classes (src/lib/assets/classIcons.ts)
	'crossed-swords',
	'boxing-glove',
	'wizard-staff',
	'holy-grail',
	'hood',
	'bowman',
	'potion-of-madness',
	'robot-grab',
	// Races (src/lib/assets/raceIcons.ts)
	'bandana',
	'orc-head',
	'woman-elf-face',
	'dwarf-face'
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
