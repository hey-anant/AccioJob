import type { FastifyInstance } from 'fastify';
import type { AppConfig } from './config.js';

export const LOGGER_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-goog-api-key"]',
  '*.password',
  '*.passwordHash',
  '*.token',
  '*.apiKey',
];

export function registerSecurityMiddleware(
  app: FastifyInstance,
  config: AppConfig
): void {
  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Permissions-Policy', 'camera=(), geolocation=(), payment=()');
    return payload;
  });

  app.setErrorHandler((err, _request, reply) => {
    const statusCode =
      typeof (err as { statusCode?: number }).statusCode === 'number'
        ? (err as { statusCode: number }).statusCode
        : 500;
    const msg = err instanceof Error ? err.message : 'Request error';

    if (statusCode >= 500) {
      app.log.error(err);
      return reply.code(statusCode).send({
        error: config.nodeEnv === 'production' ? 'Internal server error' : msg,
      });
    }

    return reply.code(statusCode).send({ error: msg });
  });
}
