import type { Equipment } from '$lib/types';
import { CreatureClass } from '$lib/types';

export const equipmentDefinitions: Record<string, Equipment> = {
	// =========================================================================
	// Starter Common Equipment (matches classDefinitions.startingEquipment)
	// =========================================================================

	// Warrior Starter
	'common-sword': {
		id: 'common-sword',
		name: 'Training Sword',
		slot: 'weapon',
		tier: 'common',
		price: 25,
		description: 'A balanced iron practice blade built for steady daily drills.',
		bonuses: {
			strength: 1
		},
		classRestrictions: [CreatureClass.WARRIOR]
	},
	'common-armor': {
		id: 'common-armor',
		name: 'Leather Armor',
		slot: 'armor',
		tier: 'common',
		price: 30,
		description: 'Supple stitched hide that softens hard knocks on the road.',
		bonuses: {
			constitution: 1
		}
	},

	// Wizard Starter
	'common-staff': {
		id: 'common-staff',
		name: 'Apprentice Staff',
		slot: 'weapon',
		tier: 'common',
		price: 25,
		description: 'An ashwood focus carved with beginner study sigils.',
		bonuses: {
			intelligence: 1
		},
		classRestrictions: [CreatureClass.WIZARD]
	},
	'common-robes': {
		id: 'common-robes',
		name: 'Silk Robe',
		slot: 'armor',
		tier: 'common',
		price: 30,
		description: 'Light woven vestments that keep the mind calm during long study.',
		bonuses: {
			wisdom: 1
		},
		classRestrictions: [CreatureClass.WIZARD]
	},

	// Brawler Starter
	'common-gloves': {
		id: 'common-gloves',
		name: 'Training Gloves',
		slot: 'weapon',
		tier: 'common',
		price: 25,
		description: 'Reinforced leather wraps that steady every strike.',
		bonuses: {
			strength: 1
		},
		classRestrictions: [CreatureClass.BRAWLER]
	},
	'common-vest': {
		id: 'common-vest',
		name: 'Training Vest',
		slot: 'armor',
		tier: 'common',
		price: 30,
		description: 'Padded canvas built to endure grueling conditioning sessions.',
		bonuses: {
			constitution: 1
		},
		classRestrictions: [CreatureClass.BRAWLER]
	},

	// Cleric Starter
	'common-mace': {
		id: 'common-mace',
		name: 'Rusty Mace',
		slot: 'weapon',
		tier: 'common',
		price: 25,
		description: 'A humble temple mace that still carries a comforting weight.',
		bonuses: {
			wisdom: 1
		},
		classRestrictions: [CreatureClass.CLERIC]
	},
	'common-chainmail': {
		id: 'common-chainmail',
		name: 'Worn Chainmail',
		slot: 'armor',
		tier: 'common',
		price: 30,
		description: 'Well-traveled iron links repaired after countless vigils.',
		bonuses: {
			constitution: 1
		},
		classRestrictions: [CreatureClass.CLERIC]
	},

	// Assassin Starter
	'common-daggers': {
		id: 'common-daggers',
		name: 'Training Daggers',
		slot: 'weapon',
		tier: 'common',
		price: 25,
		description: 'Paired short blades weighted for swift, precise footwork.',
		bonuses: {
			dexterity: 1
		},
		classRestrictions: [CreatureClass.ASSASSIN]
	},
	'common-cloak': {
		id: 'common-cloak',
		name: 'Shadow Cloak',
		slot: 'armor',
		tier: 'common',
		price: 30,
		description: 'A dark hooded mantle that blends easily into evening streets.',
		bonuses: {
			dexterity: 1
		},
		classRestrictions: [CreatureClass.ASSASSIN]
	},

	// Archer Starter
	'common-bow': {
		id: 'common-bow',
		name: 'Practice Bow',
		slot: 'weapon',
		tier: 'common',
		price: 25,
		description: 'A flexible yew bow strung for reliable daily target work.',
		bonuses: {
			dexterity: 1
		},
		classRestrictions: [CreatureClass.ARCHER]
	},
	'common-leather': {
		id: 'common-leather',
		name: 'Ranger Leather',
		slot: 'armor',
		tier: 'common',
		price: 30,
		description: 'Weather-treated scout leathers suited for quiet trails.',
		bonuses: {
			wisdom: 1
		},
		classRestrictions: [CreatureClass.ARCHER]
	},

	// Alchemist Starter
	'common-catalyst': {
		id: 'common-catalyst',
		name: 'Apprentice Catalyst',
		slot: 'weapon',
		tier: 'common',
		price: 25,
		description: 'A brass vial-rod for measuring careful reagent blends.',
		bonuses: {
			intelligence: 1
		},
		classRestrictions: [CreatureClass.ALCHEMIST]
	},
	'common-coat': {
		id: 'common-coat',
		name: 'Thin Lab Coat',
		slot: 'armor',
		tier: 'common',
		price: 30,
		description: 'A pocketed workshop coat dusted with chalk and dried herbs.',
		bonuses: {
			intelligence: 1
		},
		classRestrictions: [CreatureClass.ALCHEMIST]
	},

	// Engineer Starter
	'common-wrench': {
		id: 'common-wrench',
		name: 'Basic Wrench',
		slot: 'weapon',
		tier: 'common',
		price: 25,
		description: 'A dependable steel spanner ready for field repairs and tinkering.',
		bonuses: {
			intelligence: 1
		},
		classRestrictions: [CreatureClass.ENGINEER]
	},
	'common-exosuit': {
		id: 'common-exosuit',
		name: 'Basic Power Frame',
		slot: 'armor',
		tier: 'common',
		price: 35,
		description: 'A spring-assisted harness that eases heavy workshop tasks.',
		bonuses: {
			constitution: 1,
			intelligence: 1
		},
		classRestrictions: [CreatureClass.ENGINEER]
	},

	// =========================================================================
	// Uncommon Tier (Class Weapons & Armors, +2 total stats)
	// =========================================================================

	// Warrior Uncommon
	'uncommon-steel-blade': {
		id: 'uncommon-steel-blade',
		name: 'Tempered Steel Longsword',
		slot: 'weapon',
		tier: 'uncommon',
		price: 115,
		description: 'Forged to hold a crisp edge through disciplined combat routines.',
		bonuses: {
			strength: 2
		},
		classRestrictions: [CreatureClass.WARRIOR]
	},
	'uncommon-vanguard-plate': {
		id: 'uncommon-vanguard-plate',
		name: 'Vanguard Brigandine',
		slot: 'armor',
		tier: 'uncommon',
		price: 125,
		description: 'Riveted steel plates layered over tough canvas for steadfast resolve.',
		bonuses: {
			constitution: 1,
			strength: 1
		},
		classRestrictions: [CreatureClass.WARRIOR]
	},

	// Wizard Uncommon
	'uncommon-runed-staff': {
		id: 'uncommon-runed-staff',
		name: 'Runed Oak Staff',
		slot: 'weapon',
		tier: 'uncommon',
		price: 115,
		description: 'Inlaid with silver focus runes that sharpen mental recall.',
		bonuses: {
			intelligence: 2
		},
		classRestrictions: [CreatureClass.WIZARD]
	},
	'uncommon-scholar-mantle': {
		id: 'uncommon-scholar-mantle',
		name: 'Scholar Mantle',
		slot: 'armor',
		tier: 'uncommon',
		price: 125,
		description: 'Layered academy robes threaded with subtle warding charms.',
		bonuses: {
			wisdom: 1,
			intelligence: 1
		},
		classRestrictions: [CreatureClass.WIZARD]
	},

	// Brawler Uncommon
	'uncommon-iron-knuckles': {
		id: 'uncommon-iron-knuckles',
		name: 'Iron-Bound Wraps',
		slot: 'weapon',
		tier: 'uncommon',
		price: 115,
		description: 'Weighted fist wraps built for fighters who never skip a session.',
		bonuses: {
			strength: 2
		},
		classRestrictions: [CreatureClass.BRAWLER]
	},
	'uncommon-pit-harness': {
		id: 'uncommon-pit-harness',
		name: 'Endurance Harness',
		slot: 'armor',
		tier: 'uncommon',
		price: 125,
		description: 'Reinforced leather shoulder guard offering freedom of movement.',
		bonuses: {
			constitution: 2
		},
		classRestrictions: [CreatureClass.BRAWLER]
	},

	// Cleric Uncommon
	'uncommon-sunlit-mace': {
		id: 'uncommon-sunlit-mace',
		name: 'Sanctified Morning Star',
		slot: 'weapon',
		tier: 'uncommon',
		price: 115,
		description: 'Polished bronze head etched with prayers of calm and steadiness.',
		bonuses: {
			wisdom: 2
		},
		classRestrictions: [CreatureClass.CLERIC]
	},
	'uncommon-acolyte-mail': {
		id: 'uncommon-acolyte-mail',
		name: 'Blessed Scale Mail',
		slot: 'armor',
		tier: 'uncommon',
		price: 125,
		description: 'Bright interlocking scales that inspire trust and calm.',
		bonuses: {
			constitution: 1,
			charisma: 1
		},
		classRestrictions: [CreatureClass.CLERIC]
	},

	// Assassin Uncommon
	'uncommon-twin-stiletto': {
		id: 'uncommon-twin-stiletto',
		name: 'Nightsteel Stilettos',
		slot: 'weapon',
		tier: 'uncommon',
		price: 115,
		description: 'Matte-blackened blades balanced for split-second timing.',
		bonuses: {
			dexterity: 2
		},
		classRestrictions: [CreatureClass.ASSASSIN]
	},
	'uncommon-whisper-shroud': {
		id: 'uncommon-whisper-shroud',
		name: 'Whisperweave Shroud',
		slot: 'armor',
		tier: 'uncommon',
		price: 125,
		description: 'Silent dark linen stitched with hidden compartments for tools.',
		bonuses: {
			dexterity: 1,
			intelligence: 1
		},
		classRestrictions: [CreatureClass.ASSASSIN]
	},

	// Archer Uncommon
	'uncommon-recurve-bow': {
		id: 'uncommon-recurve-bow',
		name: 'Hunter Recurve Bow',
		slot: 'weapon',
		tier: 'uncommon',
		price: 115,
		description: 'Laminated horn limbs delivering crisp draw and flat flight.',
		bonuses: {
			dexterity: 2
		},
		classRestrictions: [CreatureClass.ARCHER]
	},
	'uncommon-trail-jerkin': {
		id: 'uncommon-trail-jerkin',
		name: 'Trailblazer Jerkin',
		slot: 'armor',
		tier: 'uncommon',
		price: 125,
		description: 'Fitted forest hide with reinforced bracers for steady aim.',
		bonuses: {
			wisdom: 1,
			dexterity: 1
		},
		classRestrictions: [CreatureClass.ARCHER]
	},

	// Alchemist Uncommon
	'uncommon-aether-flask': {
		id: 'uncommon-aether-flask',
		name: 'Aether Distiller Rod',
		slot: 'weapon',
		tier: 'uncommon',
		price: 115,
		description: 'A copper-coiled catalyst that stabilizes volatile daily brews.',
		bonuses: {
			intelligence: 2
		},
		classRestrictions: [CreatureClass.ALCHEMIST]
	},
	'uncommon-apothecary-coat': {
		id: 'uncommon-apothecary-coat',
		name: 'Apothecary Greatcoat',
		slot: 'armor',
		tier: 'uncommon',
		price: 125,
		description: 'Acid-resistant waxed wool lined with neat reagent loops.',
		bonuses: {
			intelligence: 1,
			dexterity: 1
		},
		classRestrictions: [CreatureClass.ALCHEMIST]
	},

	// Engineer Uncommon
	'uncommon-torque-spanner': {
		id: 'uncommon-torque-spanner',
		name: 'Clockwork Torque Wrench',
		slot: 'weapon',
		tier: 'uncommon',
		price: 115,
		description: 'Ratcheting brass alloy tool calibrated to exact mechanical tolerances.',
		bonuses: {
			intelligence: 2
		},
		classRestrictions: [CreatureClass.ENGINEER]
	},
	'uncommon-servo-rig': {
		id: 'uncommon-servo-rig',
		name: 'Reinforced Servo Rig',
		slot: 'armor',
		tier: 'uncommon',
		price: 130,
		description: 'Upgraded frame struts with smooth pneumatic dampeners.',
		bonuses: {
			constitution: 2,
			intelligence: 1
		},
		classRestrictions: [CreatureClass.ENGINEER]
	},

	// =========================================================================
	// Rare Tier (Class Weapons & Armors, +3 total stats)
	// =========================================================================

	// Warrior Rare
	'rare-champion-greatsword': {
		id: 'rare-champion-greatsword',
		name: 'Champion Greatsword',
		slot: 'weapon',
		tier: 'rare',
		price: 270,
		description: 'A master-forged blade whose weight rewards relentless training.',
		bonuses: {
			strength: 2,
			constitution: 1
		},
		classRestrictions: [CreatureClass.WARRIOR]
	},
	'rare-bastion-plate': {
		id: 'rare-bastion-plate',
		name: 'Bastion Half-Plate',
		slot: 'armor',
		tier: 'rare',
		price: 290,
		description: 'Fluted steel breastplate built to hold the line against any setback.',
		bonuses: {
			constitution: 2,
			strength: 1
		},
		classRestrictions: [CreatureClass.WARRIOR]
	},

	// Wizard Rare
	'rare-astral-spire': {
		id: 'rare-astral-spire',
		name: 'Astral Conduit Staff',
		slot: 'weapon',
		tier: 'rare',
		price: 270,
		description: 'Crowned with a star-cut crystal that hums with focused insight.',
		bonuses: {
			intelligence: 2,
			wisdom: 1
		},
		classRestrictions: [CreatureClass.WIZARD]
	},
	'rare-archivist-raiment': {
		id: 'rare-archivist-raiment',
		name: 'Archivist Raiment',
		slot: 'armor',
		tier: 'rare',
		price: 290,
		description: 'Embroidered celestial silk prized by senior arcane researchers.',
		bonuses: {
			wisdom: 2,
			intelligence: 1
		},
		classRestrictions: [CreatureClass.WIZARD]
	},

	// Brawler Rare
	'rare-titan-gauntlets': {
		id: 'rare-titan-gauntlets',
		name: 'Titanhide Gauntlets',
		slot: 'weapon',
		tier: 'rare',
		price: 270,
		description: 'Studded ironwood gauntlets crafted for unstoppable momentum.',
		bonuses: {
			strength: 2,
			constitution: 1
		},
		classRestrictions: [CreatureClass.BRAWLER]
	},
	'rare-ironclad-vest': {
		id: 'rare-ironclad-vest',
		name: 'Ironclad Champion Vest',
		slot: 'armor',
		tier: 'rare',
		price: 290,
		description: 'Layered beast-hide and bronze ribs built for marathon grit.',
		bonuses: {
			constitution: 2,
			strength: 1
		},
		classRestrictions: [CreatureClass.BRAWLER]
	},

	// Cleric Rare
	'rare-dawn-scepter': {
		id: 'rare-dawn-scepter',
		name: 'Dawnbreaker Scepter',
		slot: 'weapon',
		tier: 'rare',
		price: 270,
		description: 'Radiates warm light that lifts spirits through tough weeks.',
		bonuses: {
			wisdom: 2,
			charisma: 1
		},
		classRestrictions: [CreatureClass.CLERIC]
	},
	'rare-sanctuary-vestments': {
		id: 'rare-sanctuary-vestments',
		name: 'Sanctuary Mail',
		slot: 'armor',
		tier: 'rare',
		price: 290,
		description: 'Silvered mail beneath ceremonial cloth, sturdy yet serene.',
		bonuses: {
			wisdom: 1,
			constitution: 1,
			charisma: 1
		},
		classRestrictions: [CreatureClass.CLERIC]
	},

	// Assassin Rare
	'rare-eclipse-fangs': {
		id: 'rare-eclipse-fangs',
		name: 'Eclipse Twin Fangs',
		slot: 'weapon',
		tier: 'rare',
		price: 270,
		description: 'Curved shadow-tempered daggers that strike without wasted motion.',
		bonuses: {
			dexterity: 2,
			intelligence: 1
		},
		classRestrictions: [CreatureClass.ASSASSIN]
	},
	'rare-nightwalker-coat': {
		id: 'rare-nightwalker-coat',
		name: 'Nightwalker Coat',
		slot: 'armor',
		tier: 'rare',
		price: 290,
		description: 'Tailored dark leather engineered for agility and stealth.',
		bonuses: {
			dexterity: 2,
			charisma: 1
		},
		classRestrictions: [CreatureClass.ASSASSIN]
	},

	// Archer Rare
	'rare-windrunner-longbow': {
		id: 'rare-windrunner-longbow',
		name: 'Windrunner Longbow',
		slot: 'weapon',
		tier: 'rare',
		price: 270,
		description: 'Carved from high-ridge ash for effortless long-range precision.',
		bonuses: {
			dexterity: 2,
			wisdom: 1
		},
		classRestrictions: [CreatureClass.ARCHER]
	},
	'rare-falconer-brigandine': {
		id: 'rare-falconer-brigandine',
		name: 'Falconer Brigandine',
		slot: 'armor',
		tier: 'rare',
		price: 290,
		description: 'Supple green-dyed leather reinforced for all-weather scouting.',
		bonuses: {
			wisdom: 2,
			dexterity: 1
		},
		classRestrictions: [CreatureClass.ARCHER]
	},

	// Alchemist Rare
	'rare-philosopher-siphon': {
		id: 'rare-philosopher-siphon',
		name: 'Alkahest Siphon',
		slot: 'weapon',
		tier: 'rare',
		price: 270,
		description: 'Precision quartz-and-gold apparatus for high-potency infusions.',
		bonuses: {
			intelligence: 2,
			dexterity: 1
		},
		classRestrictions: [CreatureClass.ALCHEMIST]
	},
	'rare-transmuter-coat': {
		id: 'rare-transmuter-coat',
		name: 'Transmuter Coat',
		slot: 'armor',
		tier: 'rare',
		price: 290,
		description: 'Runed workshop mantle impervious to sparks, fumes, and spills.',
		bonuses: {
			intelligence: 2,
			constitution: 1
		},
		classRestrictions: [CreatureClass.ALCHEMIST]
	},

	// Engineer Rare
	'rare-arc-driver': {
		id: 'rare-arc-driver',
		name: 'Voltaic Arc Driver',
		slot: 'weapon',
		tier: 'rare',
		price: 270,
		description: 'Coil-wound multi-tool delivering calibrated bursts of kinetic force.',
		bonuses: {
			intelligence: 2,
			constitution: 1
		},
		classRestrictions: [CreatureClass.ENGINEER]
	},
	'rare-aegis-chassis': {
		id: 'rare-aegis-chassis',
		name: 'Aegis Mk-III Chassis',
		slot: 'armor',
		tier: 'rare',
		price: 295,
		description: 'Articulated titanium frame balancing durability and smart sensors.',
		bonuses: {
			constitution: 2,
			intelligence: 1
		},
		classRestrictions: [CreatureClass.ENGINEER]
	},

	// =========================================================================
	// Epic Tier (Signature Weapons & Multi-Class Endgame Armors, +4 total stats)
	// =========================================================================

	'epic-sunforged-claymore': {
		id: 'epic-sunforged-claymore',
		name: 'Sunforged Claymore',
		slot: 'weapon',
		tier: 'epic',
		price: 580,
		description: 'A legendary warblade tempered by unbroken discipline.',
		bonuses: {
			strength: 3,
			constitution: 1
		},
		classRestrictions: [CreatureClass.WARRIOR]
	},
	'epic-chronicle-staff': {
		id: 'epic-chronicle-staff',
		name: 'Staff of Endless Lore',
		slot: 'weapon',
		tier: 'epic',
		price: 580,
		description: 'Holds the distilled clarity of a thousand focused mornings.',
		bonuses: {
			intelligence: 3,
			wisdom: 1
		},
		classRestrictions: [CreatureClass.WIZARD]
	},
	'epic-thunder-cestus': {
		id: 'epic-thunder-cestus',
		name: 'Thunderclap Cestus',
		slot: 'weapon',
		tier: 'epic',
		price: 580,
		description: 'Mythril-plated gauntlets that crackle with relentless willpower.',
		bonuses: {
			strength: 3,
			constitution: 1
		},
		classRestrictions: [CreatureClass.BRAWLER]
	},
	'epic-seraph-crozier': {
		id: 'epic-seraph-crozier',
		name: 'Seraphic Crozier',
		slot: 'weapon',
		tier: 'epic',
		price: 580,
		description: 'An heirloom staff of beacon gold revered across every sanctuary.',
		bonuses: {
			wisdom: 2,
			charisma: 2
		},
		classRestrictions: [CreatureClass.CLERIC]
	},
	'epic-phantom-blades': {
		id: 'epic-phantom-blades',
		name: 'Phantom Edge Daggers',
		slot: 'weapon',
		tier: 'epic',
		price: 580,
		description: 'Featherlight void-alloy blades forged for flawless execution.',
		bonuses: {
			dexterity: 3,
			intelligence: 1
		},
		classRestrictions: [CreatureClass.ASSASSIN]
	},
	'epic-starfall-bow': {
		id: 'epic-starfall-bow',
		name: 'Starfall Greatbow',
		slot: 'weapon',
		tier: 'epic',
		price: 580,
		description: 'Strung with silvered sinew that turns patient focus into bullseyes.',
		bonuses: {
			dexterity: 3,
			wisdom: 1
		},
		classRestrictions: [CreatureClass.ARCHER]
	},
	'epic-elixir-crucible': {
		id: 'epic-elixir-crucible',
		name: 'Grand Crucible Staff',
		slot: 'weapon',
		tier: 'epic',
		price: 580,
		description: 'An ornate alchemical focus capable of masterwork transformations.',
		bonuses: {
			intelligence: 3,
			dexterity: 1
		},
		classRestrictions: [CreatureClass.ALCHEMIST]
	},
	'epic-chrono-calibrator': {
		id: 'epic-chrono-calibrator',
		name: 'Chrono-Gear Calibrator',
		slot: 'weapon',
		tier: 'epic',
		price: 580,
		description: 'Masterwork precision instrument tuned to keep every system humming.',
		bonuses: {
			intelligence: 3,
			constitution: 1
		},
		classRestrictions: [CreatureClass.ENGINEER]
	},

	// Epic Paired-Class Armors (4 armors covering all 8 classes)
	'epic-dragonscale-plate': {
		id: 'epic-dragonscale-plate',
		name: 'Dragonscale Warplate',
		slot: 'armor',
		tier: 'epic',
		price: 620,
		description: 'Unbreakable ember-forged scales made for frontline veterans.',
		bonuses: {
			constitution: 2,
			strength: 2
		},
		classRestrictions: [CreatureClass.WARRIOR, CreatureClass.BRAWLER]
	},
	'epic-starlight-vestments': {
		id: 'epic-starlight-vestments',
		name: 'Starlight Sovereign Robes',
		slot: 'armor',
		tier: 'epic',
		price: 620,
		description: 'Woven with astral filaments that amplify clarity and invention.',
		bonuses: {
			intelligence: 2,
			wisdom: 2
		},
		classRestrictions: [CreatureClass.WIZARD, CreatureClass.ALCHEMIST]
	},
	'epic-veilrunner-leathers': {
		id: 'epic-veilrunner-leathers',
		name: 'Veilrunner Shadowmail',
		slot: 'armor',
		tier: 'epic',
		price: 620,
		description: 'Whisper-quiet dragonhide tuned for speed, poise, and sharp senses.',
		bonuses: {
			dexterity: 2,
			wisdom: 1,
			charisma: 1
		},
		classRestrictions: [CreatureClass.ASSASSIN, CreatureClass.ARCHER]
	},
	'epic-citadel-exoplate': {
		id: 'epic-citadel-exoplate',
		name: 'Citadel Aegis Harness',
		slot: 'armor',
		tier: 'epic',
		price: 620,
		description: 'Sanctified alloy plating uniting resilient craftsmanship and grace.',
		bonuses: {
			constitution: 2,
			wisdom: 1,
			charisma: 1
		},
		classRestrictions: [CreatureClass.CLERIC, CreatureClass.ENGINEER]
	},

	// =========================================================================
	// Universal Accessories (all classes eligible, spanning every stat & tier)
	// =========================================================================

	'common-vitality-charm': {
		id: 'common-vitality-charm',
		name: 'Copper Vitality Charm',
		slot: 'accessory',
		tier: 'common',
		price: 60,
		description: 'A warm hammered pendant that steadies breath and stamina.',
		bonuses: {
			constitution: 1
		}
	},
	'common-focus-band': {
		id: 'common-focus-band',
		name: 'Scholar Copper Band',
		slot: 'accessory',
		tier: 'common',
		price: 60,
		description: 'A simple engraved ring that helps cut through daily distractions.',
		bonuses: {
			intelligence: 1
		}
	},
	'common-silver-locket': {
		id: 'common-silver-locket',
		name: 'Traveler Silver Locket',
		slot: 'accessory',
		tier: 'common',
		price: 60,
		description: 'A polished keepsake that brings confidence to every encounter.',
		bonuses: {
			charisma: 1
		}
	},
	'uncommon-iron-signet': {
		id: 'uncommon-iron-signet',
		name: 'Ironheart Signet',
		slot: 'accessory',
		tier: 'uncommon',
		price: 155,
		description: 'A heavy forged ring favored by resolute adventurers.',
		bonuses: {
			strength: 1,
			constitution: 1
		}
	},
	'uncommon-feather-brooch': {
		id: 'uncommon-feather-brooch',
		name: 'Swiftfeather Brooch',
		slot: 'accessory',
		tier: 'uncommon',
		price: 155,
		description: 'A wind-carved clasp that sharpens reflexes and awareness.',
		bonuses: {
			dexterity: 1,
			wisdom: 1
		}
	},
	'uncommon-amber-medallion': {
		id: 'uncommon-amber-medallion',
		name: 'Amber Insight Medallion',
		slot: 'accessory',
		tier: 'uncommon',
		price: 155,
		description: 'Holds a bright drop of sun-amber prized by quick thinkers.',
		bonuses: {
			intelligence: 1,
			charisma: 1
		}
	},
	'rare-compass-pendant': {
		id: 'rare-compass-pendant',
		name: 'Wayfarer Compass Pendant',
		slot: 'accessory',
		tier: 'rare',
		price: 330,
		description: 'Always points toward your next milestone with steady poise.',
		bonuses: {
			wisdom: 2,
			dexterity: 1
		}
	},
	'rare-lionheart-crest': {
		id: 'rare-lionheart-crest',
		name: 'Lionheart Crest',
		slot: 'accessory',
		tier: 'rare',
		price: 330,
		description: 'An emblem of endurance and presence worn by seasoned heroes.',
		bonuses: {
			strength: 1,
			constitution: 1,
			charisma: 1
		}
	},
	'rare-mindstone-ring': {
		id: 'rare-mindstone-ring',
		name: 'Sapphire Mindstone Ring',
		slot: 'accessory',
		tier: 'rare',
		price: 330,
		description: 'A cool blue gem that keeps plans crisp under pressure.',
		bonuses: {
			intelligence: 2,
			wisdom: 1
		}
	},
	'epic-crown-of-habits': {
		id: 'epic-crown-of-habits',
		name: 'Amulet of Unbroken Streaks',
		slot: 'accessory',
		tier: 'epic',
		price: 600,
		description: 'A gleaming relic awarded to masters of daily consistency.',
		bonuses: {
			strength: 1,
			dexterity: 1,
			intelligence: 1,
			wisdom: 1
		}
	}
};

export const equipmentCatalog: Equipment[] = Object.values(equipmentDefinitions);

/** Look up catalog bonuses for equipped rows, in the shape `getEffectiveStats` expects. */
export function getEquipmentBonuses(equipped: Array<{ slot: string; itemId: string }>) {
	return equipped.map(({ slot, itemId }) => ({
		slot,
		bonuses: equipmentDefinitions[itemId]?.bonuses
	}));
}
