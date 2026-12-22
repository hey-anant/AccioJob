import type { FastifyInstance } from 'fastify';
import { prisma } from '../db.js';

export async function registerHealthRoutes(app: FastifyInstance) {
  app.get('/api/health', async (_request, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return reply.code(200).send({ status: 'ok' });
    } catch {
      return reply.code(503).send({ status: 'error' });
    }
  });
}
