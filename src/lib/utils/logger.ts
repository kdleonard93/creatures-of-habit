// Console only. Report real failures with captureServerException.

type LogLevel = 'info' | 'error' | 'warn' | 'debug';

function formatLogMessage(level: LogLevel, message: string, data?: Record<string, unknown>): string {
  const timestamp = new Date().toISOString();
  const dataStr = data ? JSON.stringify(data) : '';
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
