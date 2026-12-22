// src/routes/api/register/+server.ts
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import * as schema from '$lib/server/db/schema';
import { generateSessionToken, createSession, setSessionTokenCookie, createEmailVerificationToken } from '$lib/server/auth';
import { eq } from 'drizzle-orm';
import { hashPassword } from '$lib/utils/password';
import { rateLimit, RateLimitPresets } from '$lib/server/rateLimit';
import { isUniqueConstraintError } from '$lib/server/db/errors';
import { CreatureClass as CreatureClassEnum, CreatureRace as CreatureRaceEnum } from '$lib/types';
import { sendVerificationEmail } from '$lib/server/services/emailVerificationService';
import { INITIAL_STAT_POINTS } from '$lib/shared/stats';
import { classDefinitions } from '$lib/data/classes';

import { z } from 'zod';
import { passwordSchema } from '$lib/shared/validation/password';
import { captureServerException } from '$lib/server/observability';
import { logger } from '$lib/utils/logger';

const registrationSchema = z.object({
  email: z.string().email('Invalid email format').max(255),
  username: z.string().min(3).max(30).regex(/^[a-zA-Z0-9_-]+$/, 'Username can only contain letters, numbers, underscores, and hyphens'),
  password: passwordSchema,
  confirmPassword: z.string(),
  age: z.number().int('Age must be a whole number').min(13, 'You must be at least 13 years old').max(120, 'Please enter a valid age').optional(),
  creature: z.object({
    name: z.string().min(2).max(50).regex(/^[a-zA-Z0-9 '.,-]+$/, 'Creature name can only contain letters, numbers, spaces, apostrophes, periods, commas, and hyphens'),
    class: z.enum(Object.values(CreatureClassEnum) as [string, ...string[]]),
    race: z.enum(Object.values(CreatureRaceEnum) as [string, ...string[]]),
    stats: z.object({
    strength: z.number().int().min(8).max(15),
    dexterity: z.number().int().min(8).max(15),
    constitution: z.number().int().min(8).max(15),
    intelligence: z.number().int().min(8).max(15),
    wisdom: z.number().int().min(8).max(15),
    charisma: z.number().int().min(8).max(15),
  }).refine((stats) => {
    const totalSpent = stats.strength + stats.dexterity + stats.constitution + 
                      stats.intelligence + stats.wisdom + stats.charisma - (6 * 8);
    return totalSpent <= INITIAL_STAT_POINTS;
  }, {
    message: `Total stat points exceed ${INITIAL_STAT_POINTS}`,
    path: ["stats"]
  }),
    background: z.string().max(100).optional(),
    customBackground: z.string().min(10).max(1000).optional()
  })
}).refine((data) => data.password === data.confirmPassword, {
  message: "Passwords don't match",
  path: ["confirmPassword"],
});

export const POST: RequestHandler = async (event) => {
  try {
    await rateLimit(event, RateLimitPresets.AUTH);

    let data: unknown;
    try {
      data = await event.request.json();
    } catch {
      return json({ success: false, error: 'Invalid JSON body' }, { status: 400 });
    }

    const validatedData = registrationSchema.parse(data);
    validatedData.email = validatedData.email.toLowerCase();

    const existingUserByEmail = await db.select()
      .from(schema.user)
      .where(eq(schema.user.email, validatedData.email))
      .limit(1);

    if (existingUserByEmail.length > 0) {
      return json({
        success: false,
        error: 'An account with this email already exists'
      }, { status: 400 });
    }

    const existingUserByUsername = await db.select()
      .from(schema.user)
      .where(eq(schema.user.username, validatedData.username))
      .limit(1);

    if (existingUserByUsername.length > 0) {
      return json({
        success: false,
        error: 'This username is already taken'
      }, { status: 400 });
    }

    const passwordHash = await hashPassword(validatedData.password);

    const newUser = await db.transaction(async (tx) => {
      const [user] = await tx.insert(schema.user).values({
        email: validatedData.email,
        username: validatedData.username,
        age: validatedData.age,
        passwordHash
      }).returning();

      const [creature] = await tx.insert(schema.creature).values({
        userId: user.id,
        name: validatedData.creature.name,
        class: validatedData.creature.class,
        race: validatedData.creature.race,
        background: validatedData.creature.background,
        customBackground: validatedData.creature.customBackground,
      }).returning();

      // Create default creature stats for quest system
      await tx.insert(schema.creatureStats).values({
        creatureId: creature.id,
        strength: validatedData.creature.stats.strength,
        dexterity: validatedData.creature.stats.dexterity,
        constitution: validatedData.creature.stats.constitution,
        intelligence: validatedData.creature.stats.intelligence,
        wisdom: validatedData.creature.stats.wisdom,
        charisma: validatedData.creature.stats.charisma,
        statBoostPoints: 0
      });

      // Grant class starting equipment so new creatures begin with their starter gear equipped
      const startingGear = classDefinitions[validatedData.creature.class]?.startingEquipment ?? [];
      if (startingGear.length > 0) {
        const acquiredAt = new Date().toISOString();
        await tx.insert(schema.creatureEquipment).values(
          startingGear.map((item) => ({
            creatureId: creature.id,
            slot: item.slot,
            itemId: item.itemId,
            equipped: 1,
            acquiredAt
          }))
        );
      }

      // Create default user preferences with notifications enabled
      await tx.insert(schema.userPreferences).values({
        userId: user.id,
        emailNotifications: 0,
        pushNotifications: 0,
        inAppNotifications: 1,
        reminderNotifications: 1,
        profileVisibility: 0,
        activitySharing: 0,
        statsSharing: 0
      });

      return user;
    });

    const sessionToken = generateSessionToken();
    const session = await createSession(sessionToken, newUser.id);
    
    setSessionTokenCookie(event, sessionToken, session.expiresAt);

    // Send verification email (don't block registration if this fails)
    let emailVerificationSent = false;
    try {
      const verificationToken = await createEmailVerificationToken(newUser.id, validatedData.email);
      const emailResult = await sendVerificationEmail(
        validatedData.email,
        validatedData.username,
        verificationToken
      );
      emailVerificationSent = emailResult.success;
      if (!emailResult.success) {
        logger.error('Failed to send verification email during registration', { error: emailResult.error });
        captureServerException(
          new Error(`Verification email failed: ${emailResult.error ?? 'Unknown error'}`),
          { operation: 'auth.register_verification_email' }
        );
      }
    } catch (error) {
      logger.error('Failed to send verification email during registration', {
        error: error instanceof Error ? error.message : String(error)
      });
      captureServerException(error, { operation: 'auth.register_verification_email' });
      // Continue with registration even if email fails
    }

    return json({ 
      success: true, 
      userId: newUser.id, 
      redirectUrl: '/verify-email-pending',
      emailVerificationSent
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      const firstError = error.issues[0];
      return json({
        success: false,
        error: firstError?.message || 'Invalid input data'
      }, { status: 400 });
    }
    
    if (error && typeof error === 'object' && 'status' in error && 'body' in error) {
      throw error;
    }
    
    // Handle database unique constraint violations
    if (isUniqueConstraintError(error)) {
      return json(
        {
          success: false,
          error: 'An account with this email or username already exists.'
        },
        { status: 400 }
      );
    }
    
    logger.error('Registration error', {
      error: error instanceof Error ? error.message : String(error)
    });
    captureServerException(error, { operation: 'auth.register' });
    return json(
      {
        success: false,
        error: 'An unexpected error occurred during registration. Please try again.'
      },
      { status: 500 }
    );
  }
};