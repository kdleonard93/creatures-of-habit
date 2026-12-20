import { runDailyTrackerCleanup } from './cleanup';
import { runAuthCleanup } from './authCleanup';
import { runHabitNudgesTask } from './habitNudges';
import { logger } from '$lib/utils/logger';
import { captureServerException } from '$lib/server/observability';

export interface RegisterTaskOptions {
	runOnStart?: boolean;
}

interface ScheduledTask {
	name: string;
	fn: () => Promise<void>;
	interval: number; // in milliseconds
	runOnStart: boolean;
	running: boolean;
	lastRun?: Date;
}

/**
 * Scheduler for running periodic maintenance and notification tasks
 */
export class TaskScheduler {
	private tasks: ScheduledTask[] = [];
	private intervals: NodeJS.Timeout[] = [];
	private isRunning = false;

	/**
	 * Register a new task to be run on a schedule
	 */
	registerTask(
		name: string,
		fn: () => Promise<void>,
		intervalMs: number,
		options: RegisterTaskOptions = {}
	): void {
		this.tasks.push({
			name,
			fn,
			interval: intervalMs,
			runOnStart: Boolean(options.runOnStart),
			running: false
		});
		logger.info(`Registered task: ${name} (interval: ${intervalMs}ms)`);
	}

	private async executeTask(task: ScheduledTask): Promise<void> {
		if (task.running) {
			logger.warn(`Skipping overlapping execution of task: ${task.name}`);
			return;
		}
		task.running = true;
		try {
			logger.info(`Running scheduled task: ${task.name}`);
			task.lastRun = new Date();
			await task.fn();
		} catch (error) {
			logger.error(`Error in scheduled task ${task.name}`, {
				error: error instanceof Error ? error.message : String(error)
			});
			captureServerException(error, { operation: `scheduler.${task.name}` }, null);
		} finally {
			task.running = false;
		}
	}

	/**
	 * Start the scheduler
	 */
	start(): void {
		if (this.isRunning) {
			logger.warn('Scheduler is already running');
			return;
		}

		this.isRunning = true;
		logger.info('Starting task scheduler');

		for (const task of this.tasks) {
			if (task.runOnStart) {
				void this.executeTask(task);
			}

			const interval = setInterval(() => {
				void this.executeTask(task);
			}, task.interval);

			this.intervals.push(interval);
		}
	}

	/**
	 * Stop the scheduler
	 */
	stop(): void {
		if (!this.isRunning) {
			return;
		}

		logger.info('Stopping task scheduler');
		for (const interval of this.intervals) {
			clearInterval(interval);
		}
		this.intervals = [];
		this.isRunning = false;
	}

	/**
	 * Run a specific task immediately
	 */
	async runTaskNow(taskName: string): Promise<void> {
		const task = this.tasks.find((t) => t.name === taskName);
		if (!task) {
			throw new Error(`Task not found: ${taskName}`);
		}

		logger.info(`Manually running task: ${taskName}`);
		task.lastRun = new Date();
		await task.fn();
	}
}

// Create singleton instance
export const taskScheduler = new TaskScheduler();

// Register default tasks
// Daily cleanup (every 24 hours)
taskScheduler.registerTask(
	'daily-tracker-cleanup',
	() => runDailyTrackerCleanup(30),
	24 * 60 * 60 * 1000
);

// Daily auth cleanup (expired sessions, password reset tokens, verification tokens)
taskScheduler.registerTask(
	'auth-cleanup',
	async () => {
		await runAuthCleanup();
	},
	24 * 60 * 60 * 1000
);

// Hourly AI habit nudges for users whose local hour matches HABIT_NUDGE_HOUR
taskScheduler.registerTask(
	'habit-nudges',
	async () => {
		const summary = await runHabitNudgesTask();
		logger.info('Habit nudges task finished', { ...summary });
	},
	60 * 60 * 1000,
	{ runOnStart: true }
);

/**
 * Initialize the task scheduler
 * Call this during app startup
 */
export function initializeScheduler(): void {
	// Never start background intervals during builds or unit tests.
	if (process.env.VITEST) {
		return;
	}
	// Explicit opt-out (for example staging builds running under NODE_ENV=production).
	if (process.env.ENABLE_SCHEDULER === 'false') {
		logger.info('Task scheduler disabled (ENABLE_SCHEDULER=false)');
		return;
	}
	// Only start the scheduler in production or when explicitly enabled
	if (process.env.NODE_ENV === 'production' || process.env.ENABLE_SCHEDULER === 'true') {
		taskScheduler.start();
		logger.info('Task scheduler initialized');
	} else {
		logger.info('Task scheduler not started (not in production)');
	}
}
