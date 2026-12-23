import type { ClassAttributes } from '$lib/types';
import { CreatureClass } from '$lib/types';

export const classDefinitions: Record<string, ClassAttributes> = {
    [CreatureClass.WARRIOR]: {
        name: CreatureClass.WARRIOR,
        description: "Warriors approach habit-building with discipline and strength, excelling at physical and mental challenges alike.",
        startingEquipment: [
            {
                slot: "weapon",
                itemId: "common-sword",
                name: "Training Sword"
            },
            {
                slot: "armor",
                itemId: "common-armor",
                name: "Leather Armor"
            }
        ],
        startingSkills: ["Combat Focus", "Endurance Training"],
        primaryStats: ["strength", "constitution"]
    },
    [CreatureClass.WIZARD]: {
        name: CreatureClass.WIZARD,
        description: "Wizards master habits through study and mental discipline, turning daily practices into powerful routines.",
        startingEquipment: [
            {
                slot: "weapon",
                itemId: "common-staff",
                name: "Apprentice Staff"
            },
            {
                slot: "armor",
                itemId: "common-robes",
                name: "Silk Robe"
            }
        ],
        startingSkills: ["Meditation", "Arcane Studies"],
        primaryStats: ["intelligence", "wisdom"]
    },

    [CreatureClass.BRAWLER]: {
        name: CreatureClass.BRAWLER,
        description: "Brawlers face challenges head-on, using raw strength and determination to build lasting habits.",
        startingEquipment: [
            {
                slot: "weapon",
                itemId: "common-gloves",
                name: "Training Gloves"
            },
            {
                slot: "armor",
                itemId: "common-vest",
                name: "Training Vest"
            }
        ],
        startingSkills: ["Unarmed Combat", "Physical Conditioning"],
        primaryStats: ["strength", "constitution"]
    },

    [CreatureClass.CLERIC]: {
        name: CreatureClass.CLERIC,
        description: "Clerics blend spiritual practice with daily habits, finding strength in routine and helping others on their journey.",
        startingEquipment: [
            {
                slot: "weapon",
                itemId: "common-mace",
                name: "Rusty Mace"
            },
            {
                slot: "armor",
                itemId: "common-chainmail",
                name: "Worn Chainmail"
            }
        ],
        startingSkills: ["Meditation", "Community Support"],
        primaryStats: ["wisdom", "charisma"]
    },

    [CreatureClass.ASSASSIN]: {
        name: CreatureClass.ASSASSIN,
        description: "Assassins excel at precision and timing, breaking bad habits with surgical precision while building new ones in the shadows.",
        startingEquipment: [
            {
                slot: "weapon",
                itemId: "common-daggers",
                name: "Training Daggers"
            },
            {
                slot: "armor",
                itemId: "common-cloak",
                name: "Shadow Cloak"
            }
        ],
        startingSkills: ["Stealth Practice", "Time Management"],
        primaryStats: ["dexterity", "intelligence"]
    },

    [CreatureClass.ARCHER]: {
        name: CreatureClass.ARCHER,
        description: "Archers approach habit-building with focus and precision, setting long-term goals and hitting their targets consistently.",
        startingEquipment: [
            {
                slot: "weapon",
                itemId: "common-bow",
                name: "Practice Bow"
            },
            {
                slot: "armor",
                itemId: "common-leather",
                name: "Ranger Leather"
            }
        ],
        startingSkills: ["Precise Aim", "Goal Setting"],
        primaryStats: ["dexterity", "wisdom"]
    },

    [CreatureClass.ALCHEMIST]: {
        name: CreatureClass.ALCHEMIST,
        description: "Alchemists master the art of transformation, experimenting with different habit combinations to create powerful daily routines.",
        startingEquipment: [
            {
                slot: "weapon",
                itemId: "common-catalyst",
                name: "Apprentice Catalyst"
            },
            {
                slot: "armor",
                itemId: "common-coat",
                name: "Thin Lab Coat"
            }
        ],
        startingSkills: ["Experimentation", "Habit Analysis"],
        primaryStats: ["intelligence", "dexterity"]
    },
    
    [CreatureClass.ENGINEER]: {
        name: CreatureClass.ENGINEER,
        description: "Engineers build robust systems for habit maintenance, using tools and technology to optimize their daily routines.",
        startingEquipment: [
            {
                slot: "weapon",
                itemId: "common-wrench",
                name: "Basic Wrench"
            },
            {
                slot: "armor",
                itemId: "common-exosuit",
                name: "Basic Power Frame"
            }
        ],
        startingSkills: ["System Design", "Efficiency Planning"],
        primaryStats: ["intelligence", "constitution"]
    }
};