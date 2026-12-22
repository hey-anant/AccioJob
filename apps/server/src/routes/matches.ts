import type { FastifyInstance } from 'fastify';
import { prisma } from '../db.js';

export async function registerMatchRoutes(app: FastifyInstance) {
  app.get('/api/matches', async (_request, reply) => {
    const matches = await prisma.match.findMany({
      orderBy: { id: 'asc' },
    });
    return reply.code(200).send({ matches });
  });
}
