import { sql } from 'drizzle-orm';
import { integer, sqliteTable, text, index, unique, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { CreatureClass, CreatureRace } from '../../types';

export const user = sqliteTable('user', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    age: integer('age', { mode: 'number' }),
    email: text('email').notNull().unique(),
    username: text('username').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
    emailVerified: integer('email_verified', { mode: 'boolean'}).notNull().default(false),
    emailVerifiedAt: text('email_verified_at'),
    isAdmin: integer('is_admin', { mode: 'boolean' }).notNull().default(false),
    timezone: text('timezone'),
    activeDays: integer('active_days', { mode: 'number' }).notNull().default(0),
    lastActiveDate: text('last_active_date'),
    rewardDate: text('reward_date'),
    rewardedCompletions: integer('rewarded_completions', { mode: 'number' }).notNull().default(0),
});

export const userMilestone = sqliteTable('user_milestone', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id')
        .notNull()
        .references(() => user.id, { onDelete: 'cascade' }),
    milestoneKey: text('milestone_key').notNull(),
    unlockedAt: text('unlocked_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => {
    return {
        uniqueUserMilestoneKey: unique('unique_user_milestone_key').on(
            table.userId,
            table.milestoneKey
        ),
    };
});

export const creature = sqliteTable('creature', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id')
        .notNull()
        .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    class: text('class', { enum: Object.values(CreatureClass) as [string, ...string[]] }).notNull(),
    race: text('race', { enum: Object.values(CreatureRace) as [string, ...string[]] }).notNull(),
    background: text('background'),
    customBackground: text('custom_background'),
    experience: integer('experience', { mode: 'number' }).notNull().default(0),
    level: integer('level', { mode: 'number' }).default(1),
    gold: integer('gold', { mode: 'number' }).notNull().default(0),
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => {
    return {
        uniqueCreatureUser: unique('unique_creature_user').on(table.userId),
    };
});

export const creatureStats = sqliteTable('creature_stats', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    creatureId: text('creature_id')
        .notNull()
        .unique()
        .references(() => creature.id, { onDelete: 'cascade' }),
    strength: integer('strength').notNull().default(10),
    dexterity: integer('dexterity').notNull().default(10),
    constitution: integer('constitution').notNull().default(10),
    intelligence: integer('intelligence').notNull().default(10),
    wisdom: integer('wisdom').notNull().default(10),
    charisma: integer('charisma').notNull().default(10),
    statBoostPoints: integer('stat_boost_points').notNull().default(0),
    // Allocatable points earned from leveling are derived from `level` minus
    // this spent counter, so grants are never missed. See docs/stats-design.md.
    levelStatPointsSpent: integer('level_stat_points_spent').notNull().default(0),
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: text('updated_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const creatureEquipment = sqliteTable('creature_equipment', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    creatureId: text('creature_id')
        .notNull()
        .references(() => creature.id, { onDelete: 'cascade' }),
    slot: text('slot').notNull(), // 'weapon', 'armor', 'accessory'
    itemId: text('item_id').notNull(),
    equipped: integer('equipped').notNull().default(1),
    acquiredAt: text('acquired_at'),
}, (table) => {
    return {
        uniqueCreatureEquipmentSlot: uniqueIndex('unique_creature_equipment_slot')
            .on(table.creatureId, table.slot)
            .where(sql`${table.equipped} = 1`),
        uniqueCreatureEquipmentItem: uniqueIndex('unique_creature_equipment_item')
            .on(table.creatureId, table.itemId),
    };
});

export const habitFrequency = sqliteTable('habit_frequency', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    name: text('name', { enum: ['daily', 'weekly', 'custom'] }).notNull(),
    days: text('days'),
    everyX: integer('every_x'), 
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const habitCategory = sqliteTable('habit_category', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id')
        .notNull()
        .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(), // e.g., 'health', 'productivity'
    description: text('description'),
    isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => {
    return {
        uniqueHabitCategoryUserName: unique('unique_habit_category_user_name').on(
            table.userId,
            table.name
        ),
    };
});

// Main habits table
export const habit = sqliteTable('habit', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id')
        .notNull()
        .references(() => user.id, { onDelete: 'cascade' }),
    categoryId: text('category_id')
        .references(() => habitCategory.id),
    title: text('title').notNull(),
    description: text('description'),
    frequencyId: text('frequency_id')
        .references(() => habitFrequency.id),
    difficulty: text('difficulty', { 
        enum: ['easy', 'medium', 'hard'] 
    }).notNull().default('medium'),
    baseExperience: integer('base_experience').notNull().default(10),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    isArchived: integer('is_archived', { mode: 'boolean' }).notNull().default(false),
    startDate: text('start_date').notNull(),
    endDate: text('end_date'), 
    reminderTime: text('reminder_time'), // HH:MM in the user's time zone
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: text('updated_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => {
    return {
        userArchivedIdx: index('idx_habit_user_archived').on(table.userId, table.isArchived),
        reminderTimeIdx: index('idx_habit_reminder_time')
            .on(table.reminderTime)
            .where(sql`${table.reminderTime} IS NOT NULL`),
    };
});

// Habit completion tracking
export const habitCompletion = sqliteTable('habit_completion', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    habitId: text('habit_id')
        .notNull()
        .references(() => habit.id, { onDelete: 'cascade' }),
    userId: text('user_id')
        .notNull()
        .references(() => user.id, { onDelete: 'cascade' }),
    completedAt: text('completed_at').notNull(),
    value: integer('value').notNull().default(1), // For partial completions (0-100)
    experienceEarned: integer('experience_earned').notNull(),
    note: text('note'),
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => {
    return {
        uniqueHabitCompletionDay: unique('unique_habit_completion_day').on(
            table.habitId,
            table.completedAt
        ),
        userCompletedAtIdx: index('idx_habit_completion_user_date').on(
            table.userId,
            table.completedAt
        ),
    };
});

// Streak tracking
export const habitStreak = sqliteTable('habit_streak', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    habitId: text('habit_id')
        .notNull()
        .references(() => habit.id, { onDelete: 'cascade' }),
    userId: text('user_id')
        .notNull()
        .references(() => user.id, { onDelete: 'cascade' }),
    currentStreak: integer('current_streak').notNull().default(0),
    longestStreak: integer('longest_streak').notNull().default(0),
    lastCompletedAt: text('last_completed_at'),
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: text('updated_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => {
    return {
        uniqueHabitStreakHabit: unique('unique_habit_streak_habit').on(table.habitId),
    };
});

// Weekly Boss Fight Tables
export const bossEncounter = sqliteTable('boss_encounter', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id')
        .notNull()
        .references(() => user.id, { onDelete: 'cascade' }),
    weekStart: text('week_start').notNull(),
    bossKey: text('boss_key').notNull(),
    storyIntro: text('story_intro').notNull(),
    storyWin: text('story_win').notNull(),
    storyLoss: text('story_loss').notNull(),
    storySource: text('story_source', { enum: ['ai', 'fallback'] }).notNull().default('fallback'),
    totalPlannedHits: integer('total_planned_hits').notNull(),
    bossHealth: integer('boss_health').notNull(),
    bossHealthMax: integer('boss_health_max').notNull(),
    // Misses left before defeat. Displayed as the same fraction of current max HP.
    hearts: integer('hearts').notNull(),
    heartsMax: integer('hearts_max').notNull(),
    // Max HP at the start of the fight. A zero marks encounters saved before HP was tracked.
    playerHealthMax: integer('player_health_max').notNull().default(0),
    skillUses: integer('skill_uses').notNull().default(0),
    empoweredHits: integer('empowered_hits').notNull().default(0),
    status: text('status', { enum: ['active', 'won', 'lost'] }).notNull().default('active'),
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
    endedAt: text('ended_at'),
}, (table) => {
    return {
        uniqueUserBossWeek: unique('unique_boss_encounter_user_week').on(
            table.userId,
            table.weekStart
        ),
        userStatusIdx: index('idx_boss_encounter_user_status').on(table.userId, table.status),
    };
});

export const bossEncounterDay = sqliteTable('boss_encounter_day', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    encounterId: text('encounter_id')
        .notNull()
        .references(() => bossEncounter.id, { onDelete: 'cascade' }),
    day: text('day').notNull(),
    plannedHabitIds: text('planned_habit_ids').notNull(),
    plannedHits: integer('planned_hits').notNull(),
    actualHits: integer('actual_hits').notNull().default(0),
    settled: integer('settled', { mode: 'boolean' }).notNull().default(false),
}, (table) => {
    return {
        uniqueEncounterDay: unique('unique_boss_encounter_day').on(table.encounterId, table.day),
    };
});

// Quest System Tables
export const questTemplates = sqliteTable('quest_templates', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    title: text('title').notNull(),
    description: text('description').notNull(),
    setting: text('setting').notNull(), // 'forest', 'dungeon', 'city', etc.
    difficulty: text('difficulty', { 
        enum: ['easy', 'medium', 'hard'] 
    }).notNull(),
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const questInstances = sqliteTable('quest_instances', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id')
        .notNull()
        .references(() => user.id, { onDelete: 'cascade' }),
    templateId: text('template_id')
        .references(() => questTemplates.id, { onDelete: 'cascade' }),
    questDate: text('quest_date'),
    title: text('title').notNull(),
    description: text('description').notNull(),
    narrative: text('narrative').notNull(), // Generated story text
    status: text('status', { 
        enum: ['available', 'active', 'completed'] 
    }).notNull().default('available'),
    currentQuestion: integer('current_question').notNull().default(0),
    correctAnswers: integer('correct_answers').notNull().default(0),
    statChecksPassed: integer('stat_checks_passed').notNull().default(0),
    totalQuestions: integer('total_questions').notNull().default(5),
    expRewardBase: integer('exp_reward_base').notNull().default(50),
    expRewardBonus: integer('exp_reward_bonus').notNull().default(100),
    activatedAt: text('activated_at'),
    completedAt: text('completed_at'),
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => {
    return {
        userStatusIdx: index('idx_quest_instances_user_status').on(table.userId, table.status),
        userCreatedIdx: index('idx_quest_instances_user_created').on(table.userId, table.createdAt),
        uniqueUserQuestDate: unique('unique_user_quest_date').on(table.userId, table.questDate),
    };
});

export const questQuestions = sqliteTable('quest_questions', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    questInstanceId: text('quest_instance_id')
        .notNull()
        .references(() => questInstances.id, { onDelete: 'cascade' }),
    questionNumber: integer('question_number').notNull(),
    questionText: text('question_text').notNull(),
    choiceA: text('choice_a').notNull(),
    choiceB: text('choice_b').notNull(),
    choiceAOutcome: text('choice_a_outcome'),
    choiceBOutcome: text('choice_b_outcome'),
    correctChoice: text('correct_choice', { 
        enum: ['A', 'B'] 
    }).notNull(),
    requiredStat: text('required_stat', {
        enum: ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma']
    }).notNull(),
    difficultyThreshold: integer('difficulty_threshold').notNull(),
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => {
    return {
        uniqueQuestQuestionNumber: unique('unique_quest_question_number').on(
            table.questInstanceId,
            table.questionNumber
        ),
    };
});

export const questAnswers = sqliteTable('quest_answers', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    questInstanceId: text('quest_instance_id')
        .notNull()
        .references(() => questInstances.id, { onDelete: 'cascade' }),
    questionId: text('question_id')
        .notNull()
        .references(() => questQuestions.id, { onDelete: 'cascade' }),
    userChoice: text('user_choice', { 
        enum: ['A', 'B'] 
    }).notNull(),
    wasCorrect: integer('was_correct', { mode: 'boolean' }).notNull(),
    passedStatCheck: integer('passed_stat_check', { mode: 'boolean'}).notNull().default(false),
    answeredAt: text('answered_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => {
    return {
        uniqueQuestionAnswer: unique('unique_question_answer').on(table.questInstanceId, table.questionId),
    };
});

export const session = sqliteTable('session', {
    id: text('id').primaryKey(),
    userId: text('user_id')
        .notNull()
        .references(() => user.id, { onDelete: 'cascade' }),
    expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull()
}, (table) => {
    return {
        userIdx: index('idx_session_user').on(table.userId),
        expiresIdx: index('idx_session_expires').on(table.expiresAt),
    };
});

export const passwordResetToken = sqliteTable('password_reset_token', {
    id: text('id').primaryKey(),
    userId: text('user_id')
        .notNull()
        .references(() => user.id, { onDelete: 'cascade' }),
    expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull()
}, (table) => {
    return {
        userIdx: index('idx_password_reset_user').on(table.userId),
        expiresIdx: index('idx_password_reset_expires').on(table.expiresAt),
    };
});

export const emailVerificationToken = sqliteTable('email_verification_token', {
    id: text('id').primaryKey(),
    userId: text('user_id')
        .notNull()
        .references(() => user.id, { onDelete: 'cascade' }),
    expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
    email: text('email').notNull()
}, (table) => {
    return {
        userIdx: index('idx_email_verification_user').on(table.userId),
        expiresIdx: index('idx_email_verification_expires').on(table.expiresAt),
    };
});

export const userPreferences = sqliteTable('user_preferences', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id')
        .notNull()
        .unique()
        .references(() => user.id, { onDelete: 'cascade' }),
    
    // Notification preferences
    emailNotifications: integer('email_notifications').notNull().default(1),
    pushNotifications: integer('push_notifications').notNull().default(1),
    inAppNotifications: integer('in_app_notifications').notNull().default(1),
    reminderNotifications: integer('reminder_notifications').notNull().default(1),
    
    // Privacy settings
    profileVisibility: integer('profile_visibility').notNull().default(0),
    activitySharing: integer('activity_sharing').notNull().default(0),
    statsSharing: integer('stats_sharing').notNull().default(0),
    
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: text('updated_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const contacts = sqliteTable('contacts', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    name: text('name').notNull(),
    email: text('email').notNull(),
    message: text('message').notNull(),
    status: text('status').notNull().default('new'), // 'new' | 'reviewed' | 'spam'
    flagged: integer('flagged', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => {
    return {
        createdAtIdx: index('idx_contacts_created_at').on(table.createdAt),
    };
});

export const userWaitlist = sqliteTable('user_waitlist', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    email: text('email').notNull().unique(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    referralSource: text('referral_source'),
    status: text('status').notNull().default('new'), // 'new' | 'reviewed' | 'spam'
    flagged: integer('flagged', { mode: 'boolean' }).notNull().default(false),
    subscribedAt: text('subscribed_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => {
    return {
        subscribedAtIdx: index('idx_user_waitlist_subscribed_at').on(table.subscribedAt),
        referralSourceIdx: index('idx_user_waitlist_referral_source').on(table.referralSource),
    };
});

export const notification = sqliteTable('notification', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id')
        .notNull()
        .references(() => user.id, { onDelete: 'cascade' }),
    type: text('type', {
        enum: ['habit_nudge', 'habit_nudge_email', 'reminder', 'achievement', 'system']
    }).notNull(),
    habitId: text('habit_id')
        .references(() => habit.id, { onDelete: 'set null' }),
    dedupeKey: text('dedupe_key').unique(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    readAt: text('read_at'),
    dismissedAt: text('dismissed_at'),
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => {
    return {
        userReadIdx: index('idx_notification_user_read').on(table.userId, table.readAt),
        userDismissedIdx: index('idx_notification_user_dismissed').on(table.userId, table.dismissedAt),
        userTypeCreatedIdx: index('idx_notification_user_type_created').on(
            table.userId,
            table.type,
            table.createdAt
        ),
    };
});

// Type inference helpers
export type User = typeof user.$inferSelect;
export type Session = typeof session.$inferSelect;
