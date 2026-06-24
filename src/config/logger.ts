import pino from 'pino';

// Entwicklung: lesbare Ausgabe mit pino-pretty
// Produktion:  reines JSON (von Log-Tools direkt verarbeitbar)
export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  ...(process.env.NODE_ENV !== 'production' && {
    transport: {
      target: 'pino-pretty',
      options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname' },
    },
  }),
});
