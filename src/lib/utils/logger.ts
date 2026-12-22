// Console only. Report real failures with captureServerException.

type LogLevel = 'info' | 'error' | 'warn' | 'debug';

/**
 * Drizzle puts raw query values (emails, password hashes, tokens) in error
 * messages as `Failed query: ...\nparams: ...`. Strip them before logging or reporting.
 */
export function redactQueryParams(text: string): string {
  return text.replace(/(Failed query: [\s\S]*?\nparams: )[\s\S]*?(?=\n\s+at |$)/g, '$1[redacted]');
}

function formatLogMessage(level: LogLevel, message: string, data?: Record<string, unknown>): string {
  const timestamp = new Date().toISOString();
  const dataStr = data
    ? JSON.stringify(data, (_key, value) => (typeof value === 'string' ? redactQueryParams(value) : value))
    : '';
  return `[${timestamp}] [${level.toUpperCase()}] ${message} ${dataStr}`;
}

export const logger = {
  info: (message: string, data?: Record<string, unknown>) => {
    console.info(formatLogMessage('info', message, data));
  },

  error: (message: string, data?: Record<string, unknown>) => {
    console.error(formatLogMessage('error', message, data));
  },

  warn: (message: string, data?: Record<string, unknown>) => {
    console.warn(formatLogMessage('warn', message, data));
  },

  debug: (message: string, data?: Record<string, unknown>) => {
    if (process.env.NODE_ENV !== 'production') {
      console.debug(formatLogMessage('debug', message, data));
    }
  }
};
