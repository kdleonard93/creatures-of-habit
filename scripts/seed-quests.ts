#!/usr/bin/env tsx

/**
 * Script to seed quest templates into the database
 */

import { drizzle } from 'drizzle-orm/libsql';
import { createScriptClient } from './lib/dbTarget';
import * as schema from '../src/lib/server/db/schema';

// Target the local database by default. Pass --staging or --remote to seed Turso;
// DB_TARGET alone is ignored so a leftover env var cannot write to production.
const { client, target } = createScriptClient(process.argv, { allowEnvTarget: false });
const db = drizzle(client, { schema });

const { questTemplates } = schema;

const templates: Array<{
    title: string;
    description: string;
    setting: string;
    difficulty: 'easy' | 'medium' | 'hard';
}> = [
    {
        title: 'The Mysterious Forest',
        description: 'Navigate through an enchanted forest filled with magical creatures and ancient puzzles.',
        setting: 'forest',
        difficulty: 'easy'
    },
    {
        title: 'The Forgotten Dungeon',
        description: 'Explore a dark dungeon filled with traps, treasures, and dangerous monsters.',
        setting: 'dungeon',
        difficulty: 'medium'
    },
    {
        title: 'The City of Shadows',
        description: 'Uncover the dark secrets hidden within the sprawling city streets.',
        setting: 'city',
        difficulty: 'hard'
    },
    {
        title: 'The Crystal Cave',
        description: 'Venture deep into crystal caverns where light and shadow play tricks on your senses.',
        setting: 'cave',
        difficulty: 'medium'
    },
    {
        title: 'The Ancient Library',
        description: 'Search for lost knowledge in a vast library filled with puzzles and riddles.',
        setting: 'library',
        difficulty: 'easy'
    },
    {
        title: 'The Abandoned Temple',
        description: 'Discover the mysteries of an ancient temple lost to time.',
        setting: 'temple',
        difficulty: 'hard'
    },
    {
        title: 'The Merchant\'s Road',
        description: 'Navigate the dangers and opportunities along a bustling trade route.',
        setting: 'road',
        difficulty: 'easy'
    },
    {
        title: 'The Haunted Manor',
        description: 'Investigate strange occurrences in an old manor with a dark history.',
        setting: 'manor',
        difficulty: 'medium'
    },
    {
        title: 'The Sky Pirates',
        description: 'Join or fight against pirates sailing through the clouds.',
        setting: 'airship',
        difficulty: 'hard'
    },
    {
        title: 'The Underground Market',
        description: 'Navigate the complex social dynamics of an illegal marketplace.',
        setting: 'market',
        difficulty: 'medium'
    }
];

async function seedQuestTemplates(): Promise<void> {
    try {
        const existing = await db.select().from(questTemplates).limit(1);
        if (existing.length > 0) {
            console.log('Quest templates already exist, skipping seed.');
            return;
        }

        console.log('Seeding quest templates...');
        await db.insert(questTemplates).values(templates);
        console.log(`Seeded ${templates.length} quest templates successfully!`);
    } catch (error: any) {
        // Drizzle wraps the driver error, so the useful message is on `cause`.
        const message = String(error?.cause?.message ?? error?.message);
        if (message.includes('no such table')) {
            console.error('Database tables not found!');
            // db:migrate reads DB_TARGET, so name the database this script used.
            console.error(`Run: DB_TARGET=${target.name} pnpm db:migrate`);
        } else {
            console.error('Error seeding quest templates:', error);
        }
        process.exit(1);
    }
}

// Run the seeding
seedQuestTemplates().then(() => {
    console.log('Quest seeding complete!');
    process.exit(0);
}).catch((err) => {
    console.error('Failed to seed quests:', err);
    process.exit(1);
});
