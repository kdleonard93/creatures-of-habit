export interface BossDefinition {
	key: string;
	name: string;
	icon: string;
	theme: string;
	intro: string;
	win: string;
	loss: string;
}

/** Static weekly boss catalog. The catalog sets name and icon; code sets every number. */
export const bossCatalog: readonly BossDefinition[] = [
	{
		key: 'emberwing',
		name: 'Emberwing the Ash Drake',
		icon: 'dragon-head',
		theme: 'molten skies and scorched mountain passes',
		intro: 'Emberwing descends on singed wings, each breath stirring embers across the ridge. The drake settles onto the crags to wait for a challenger with steady habits.',
		win: 'With one final steady blow, Emberwing folds its wings and retreats into the clouds. The ridge cools, and the path ahead is yours.',
		loss: 'Emberwing snorts a warm plume and leaves you standing. Every step you took still hardened your resolve for the next challenge.'
	},
	{
		key: 'ironhorn',
		name: 'Ironhorn the Minotaur',
		icon: 'minotaur',
		theme: 'a labyrinth of rusted iron and echoing hoofbeats',
		intro: 'Ironhorn waits at the center of the rusted maze, brass horns gleaming in torchlight. Each stamp of a hoof sends a hollow ring through the corridors.',
		win: 'Ironhorn lowers its horns in respect as the iron gate swings wide. You walk out of the maze with the torchlight at your back.',
		loss: 'Ironhorn lets out a deep bellow and turns back toward the maze. Your footsteps have already mapped more of the corridors than before.'
	},
	{
		key: 'grimtooth',
		name: 'Grimtooth the Goblin King',
		icon: 'goblin-head',
		theme: 'a rickety warren of stolen trinkets and torchlit war drums',
		intro: 'Grimtooth sprawls across a throne of mismatched treasures while goblin drums rattle in the dark. The little king grins, eager to see what you can string together this week.',
		win: 'Grimtooth tumbles off the pile of trinkets, cackling as the drums fall silent. The warren is quiet, and the stolen treasures are no longer his.',
		loss: 'Grimtooth waves a tiny scepter as the drums fade. Even a goblin king respects someone who keeps showing up day after day.'
	},
	{
		key: 'stormtail',
		name: 'Stormtail the Wyvern',
		icon: 'wyvern',
		theme: 'thunderheads and wind-torn cliffside eyries',
		intro: 'Stormtail circles above the cliff, tracing lazy loops through the storm clouds. Lightning glints off its tail as the wind tests your footing.',
		win: 'Stormtail banks away with a thunderous cry as the clouds break open. Sunlight spills across the cliffside, clear and bright.',
		loss: 'Stormtail wheels back into the thunderheads, leaving the wind at your back. You have weathered worse squalls and learned where to plant your feet.'
	},
	{
		key: 'manymaw',
		name: 'Manymaw the Hydra',
		icon: 'hydra',
		theme: 'a misty marsh where every severed shadow stirs again',
		intro: 'Manymaw rises from the marsh mist, several heads weaving in slow patterns. The reeds rustle as each head watches a different path through the water.',
		win: 'The hydra sinks back beneath the still water, its last ripple fading. The marsh opens before you, calm and passable.',
		loss: 'Manymaw slips back into the fog with a low hiss. The marsh keeps its secrets, but every crossing made you more sure-footed.'
	},
	{
		key: 'stoneeye',
		name: 'Stone-Eye the Cyclops',
		icon: 'cyclops',
		theme: 'a boulder-strewn pass watched by one unblinking eye',
		intro: 'Stone-Eye squats among the boulders of the pass, one great eye scanning the trail. A huge club rests beside the rocks, waiting to be lifted.',
		win: 'Stone-Eye blinks once, then steps aside and rolls the biggest boulder from the trail. The pass is open, and the valley beyond is yours to cross.',
		loss: 'Stone-Eye grunts and returns its gaze to the road. The boulders stay put for now, but you know the way around them better than yesterday.'
	},
	{
		key: 'boulderstep',
		name: 'Boulderstep the Hill Giant',
		icon: 'giant',
		theme: 'a highland trail scattered with fallen boulders',
		intro: 'Boulderstep lumbers down the highland trail, each stride shaking loose pebbles from the slope. The giant carries a mossy boulder like a handcart.',
		win: 'Boulderstep sets the boulder down with a satisfied nod and stomps off toward the far hills. The trail ahead is wide and walkable again.',
		loss: 'Boulderstep scratches its head and wanders off along the ridge. The path is still there, and you now know exactly where the loose stones lie.'
	},
	{
		key: 'mirequeen',
		name: 'The Mire Queen',
		icon: 'medusa-head',
		theme: 'a silent grove of pale stone statues',
		intro: 'The Mire Queen waits at the heart of the statue grove, serpents drifting around her shoulders. The pale figures around her stand perfectly still, listening.',
		win: 'The Mire Queen closes her eyes and the serpents settle into silence. Warm light returns to the grove, and the stone figures seem to breathe again.',
		loss: 'The Mire Queen turns away into the mist, serpents hissing softly. The grove stays quiet, and the path back is easier to find than before.'
	}
];

export const bossDefinitions: Record<string, BossDefinition> = Object.fromEntries(
	bossCatalog.map((boss) => [boss.key, boss])
);

export function getBossDefinition(key: string): BossDefinition | undefined {
	return bossDefinitions[key];
}

/** Pick a boss, never repeating the player's most recent boss key. */
export function pickBossAvoiding(
	previousBossKey: string | null | undefined,
	random: () => number = Math.random
): BossDefinition {
	const pool = bossCatalog.filter((boss) => boss.key !== previousBossKey);
	const choices = pool.length > 0 ? pool : bossCatalog;
	const index = Math.floor(random() * choices.length);
	return choices[Math.min(choices.length - 1, Math.max(0, index))];
}
