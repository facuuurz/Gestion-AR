import pino from 'pino';

const isDev = process.env.NODE_ENV !== 'production';

export const logger = pino({
  level: process.env.LOG_LEVEL || (isDev ? 'debug' : 'info'),

  serializers: {
    err: (err) => {
      const lineas = err.message ? err.message.split('\n') : [];
      return lineas.length > 0 ? lineas[lineas.length - 1].trim() : 'Error de BD';
    },
  },

  // En producción (Vercel): sin transport, los logs van directo a stdout
  // En desarrollo: pino-pretty para logs coloridos en consola
  ...(isDev && {
    transport: {
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'SYS:dd/mm/yyyy HH:MM:ss',
        ignore: 'pid,hostname',
      },
    },
  }),
});