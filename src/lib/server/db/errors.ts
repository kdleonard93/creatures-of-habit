/**
 * Database error helpers.
 *
 * drizzle-orm 0.44+ wraps driver failures in a `DrizzleQueryError` whose
 * `message` is "Failed query: <sql>" and whose `cause` holds the original
 * libSQL error. Matching on the top-level message therefore misses constraint
 * violations, so walk the cause chain instead.
 */

const MAX_CAUSE_DEPTH = 5;

function* errorChain(error: unknown): Generator<{ message: string; code?: string }> {
    let current: unknown = error;
    for (let depth = 0; depth < MAX_CAUSE_DEPTH && current && typeof current === 'object'; depth++) {
        const record = current as { message?: unknown; code?: unknown; cause?: unknown };
        yield {
            message: typeof record.message === 'string' ? record.message : '',
            code: typeof record.code === 'string' ? record.code : undefined
        };
        current = record.cause;
    }
}

/**
 * True when the error (or any error in its `cause` chain) is a SQLite UNIQUE
 * or PRIMARY KEY constraint violation.
 */
export function isUniqueConstraintError(error: unknown): boolean {
    for (const { message, code } of errorChain(error)) {
        if (code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT_PRIMARYKEY') {
            return true;
        }
        if (/UNIQUE constraint failed/i.test(message)) {
            return true;
        }
    }
    return false;
}
