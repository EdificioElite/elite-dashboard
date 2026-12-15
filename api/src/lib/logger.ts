import pino from 'pino';
import { capturarLinea } from './capturaLog';

const level = (process.env.LOG_LEVEL || 'info') as pino.LevelWithSilent;
const streamCaptura = {
  write(linea: string) {
    capturarLinea(linea);
  },
};

export const logger = pino(
  {
    level,
    redact: {
      paths: [
        'password',
        'password_hash',
        'token',
        'refresh_token',
        'refreshToken',
        'authorization',
        'cookie',
      ],
      censor: '[REDACTED]',
    },
  },
  pino.multistream([
    { level, stream: process.stdout },
    { level, stream: streamCaptura },
  ]),
);
