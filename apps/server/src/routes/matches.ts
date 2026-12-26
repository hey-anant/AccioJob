import { computeMatchState } from '@krikbuzz/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createAuthHooks } from '../auth.js';
import type { AppConfig } from '../config.js';
import { prisma } from '../db.js';
import { SimulatorService, toBallEvent, toMatchMeta } from '../simulator.js';

const simulateSchema = z
  .object({
    action: z.enum(['pause', 'resume', 'ball', 'restart']).optional(),
  })
  .optional();

export async function registerMatchRoutes(
  app: FastifyInstance,
  config: AppConfig,
  simulator: SimulatorService
) {
  const { requireAdmin } = createAuthHooks(config);

  app.get('/api/matches', async (_request, reply) => {
    const matches = await prisma.match.findMany({
      orderBy: { id: 'asc' },
    });
    return reply.code(200).send({ matches });
  });

  app.get('/api/matches/:id/balls', async (request, reply) => {
    const { id } = request.params as { id: string };
    const { since: sinceRaw } = request.query as { since?: string };

    let since = 0;
    if (sinceRaw !== undefined && sinceRaw !== '') {
      const parsed = Number(sinceRaw);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 2_147_483_647) {
        return reply.code(400).send({ error: 'Invalid since parameter' });
      }
      since = parsed;
    }

    const match = await prisma.match.findUnique({ where: { id } });
    if (!match) {
      return reply.code(404).send({ error: 'Match not found' });
    }

    const rows = await prisma.ball.findMany({
      where: {
        matchId: id,
        seq: { gt: since },
      },
      orderBy: { seq: 'asc' },
    });

    return reply.code(200).send({
      balls: rows.map(toBallEvent),
    });
  });

  app.get('/api/matches/:id/state', async (request, reply) => {
    const { id } = request.params as { id: string };
    const match = await prisma.match.findUnique({ where: { id } });
    if (!match) {
      return reply.code(404).send({ error: 'Match not found' });
    }

    const [rows, summaries] = await Promise.all([
      prisma.ball.findMany({
        where: { matchId: id, cycle: match.cycle },
        orderBy: { seq: 'asc' },
      }),
      prisma.summary.findMany({
        where: { matchId: id, cycle: match.cycle },
        orderBy: { innings: 'asc' },
      }),
    ]);

    const balls = rows.map(toBallEvent);
    const state = computeMatchState(toMatchMeta(match), balls);
    const recentBalls = balls.slice(-24);

    return reply.code(200).send({
      match: toMatchMeta(match),
      state,
      recentBalls,
      lastSeq: match.lastSeq,
      openOver: state.openOver,
      summaries,
    });
  });

  app.post(
    '/api/matches/:id/simulate',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const match = await prisma.match.findUnique({ where: { id } });
      if (!match) {
        return reply.code(404).send({ error: 'Match not found' });
      }

      const parsed = simulateSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Invalid simulate action' });
      }

      const action = parsed.data?.action ?? 'ball';

      if (action === 'pause') {
        const updated = await simulator.pauseMatch(id);
        simulator.emit('match_status', { matchId: id, match: toMatchMeta(updated) });
        return reply.code(200).send({ action, match: toMatchMeta(updated) });
      }

      if (action === 'resume') {
        const updated = await simulator.resumeMatch(id);
        simulator.emit('match_status', { matchId: id, match: toMatchMeta(updated) });
        return reply.code(200).send({ action, match: toMatchMeta(updated) });
      }

      if (action === 'restart') {
        const { match: updated, state } = await simulator.restartMatch(id);
        simulator.emit('restart', { matchId: id, match: toMatchMeta(updated), state });
        return reply.code(200).send({ action, match: toMatchMeta(updated), state });
      }

      const result = await simulator.stepBall(id);
      simulator.emit('ball', result);
      return reply.code(200).send({
        action: 'ball',
        ball: result.ball,
        state: result.state,
      });
    }
  );
}
