// Serialize per-user write transactions in-process on the single SQLite connection.
const userWriteLocks = new Map<string, Promise<unknown>>();
export async function withUserWriteLock<T>(userId: string, work: () => Promise<T>): Promise<T> {
	const prior = userWriteLocks.get(userId) ?? Promise.resolve();
	let release!: () => void;
	const gate = new Promise<void>((resolve) => { release = resolve; });
	userWriteLocks.set(userId, gate);
	await prior;
	try { return await work(); } finally {
		if (userWriteLocks.get(userId) === gate) userWriteLocks.delete(userId);
		release();
	}
}
