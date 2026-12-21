/**
 * XP Progression Constants
 *
 * Formula: baseXp * (level - 1)^exponent
 */
const BASE_XP = 25;
const GROWTH_EXPONENT = 1.8;

export function getXpRequiredForLevel(level: number): number {
	if (!Number.isFinite(level) || level <= 1) return 0;
	return Math.floor(BASE_XP * (level - 1) ** GROWTH_EXPONENT);
}

export function getXpForLevelUp(level: number): number {
	return getXpRequiredForLevel(level + 1) - getXpRequiredForLevel(level);
}

export function getLevelFromXp(xp: number): number {
	if (!Number.isFinite(xp) || xp <= 0) return 1;

	// O(1) inverse estimate followed by exact floor-boundary adjustment.
	let level = Math.max(1, Math.floor((xp / BASE_XP) ** (1 / GROWTH_EXPONENT)) + 1);
	while (level > 1 && getXpRequiredForLevel(level) > xp) {
		level--;
	}
	while (getXpRequiredForLevel(level + 1) <= xp) {
		level++;
	}

	return level;
}

export function getLevelProgress(xp: number): {
	currentLevel: number;
	currentLevelXp: number;
	nextLevelXp: number;
	xpProgress: number;
	progressPercentage: number;
} {
	const safeXp = Number.isFinite(xp) ? Math.max(0, xp) : 0;
	const currentLevel = getLevelFromXp(safeXp);
	const currentLevelXp = getXpRequiredForLevel(currentLevel);
	const nextLevelXp = getXpRequiredForLevel(currentLevel + 1);
	const xpProgress = Math.max(0, safeXp - currentLevelXp);
	const span = Math.max(1, nextLevelXp - currentLevelXp);
	const progressPercentage = Math.min(100, Math.max(0, Math.floor((xpProgress / span) * 100)));

	return {
		currentLevel,
		currentLevelXp,
		nextLevelXp,
		xpProgress,
		progressPercentage
	};
}

export function calculateHabitXp(
	difficulty: 'easy' | 'medium' | 'hard',
	streak = 0,
	bonusMultiplier = 1.0
): number {
	const baseXp = {
		easy: 10,
		medium: 20,
		hard: 40
	};

	const safeStreak = Number.isFinite(streak) ? Math.max(0, streak) : 0;
	const safeBonus = Number.isFinite(bonusMultiplier) ? Math.max(0, bonusMultiplier) : 1.0;
	const streakMultiplier = Math.min(1 + safeStreak * 0.05, 1.5);

	return Math.floor(baseXp[difficulty] * streakMultiplier * safeBonus);
}
