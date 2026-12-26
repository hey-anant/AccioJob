import { computeMatchState } from '@krikbuzz/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { answerFromMatchState, classifyAskIntent } from '../ai/ask.js';
import type { AiProvider } from '../ai/provider.js';
import { createAuthHooks } from '../auth.js';
import type { AppConfig } from '../config.js';
import { prisma } from '../db.js';
import type { SlidingWindowLimiter } from '../rateLimit.js';
import { toBallEvent, toMatchMeta } from '../simulator.js';

const askSchema = z.object({
  question: z.string().trim().min(1).max(300),
});

export async function registerAskRoutes(
  app: FastifyInstance,
  config: AppConfig,
  deps: { ai: AiProvider; limiter: SlidingWindowLimiter }
) {
  const { requireAuth } = createAuthHooks(config);

  app.post(
    '/api/matches/:id/ask',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const match = await prisma.match.findUnique({ where: { id } });
      if (!match) {
        return reply.code(404).send({ error: 'Match not found' });
      }

      const parsed = askSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'Invalid question',
          details: parsed.error.flatten().fieldErrors,
        });
      }

      const rate = await deps.limiter.checkAndConsume(`ask:${request.authUser!.id}`, 20, 60_000);
      if (!rate.allowed) {
        return reply
          .code(429)
          .header('Retry-After', String(Math.ceil(rate.retryAfterMs / 1000)))
          .send({ error: 'Too many questions, please wait a moment' });
      }

      const intent = await classifyAskIntent(parsed.data.question, deps.ai);

      const cycleBalls = await prisma.ball.findMany({
        where: { matchId: id, cycle: match.cycle },
        orderBy: { seq: 'asc' },
      });
      const state = computeMatchState(
        toMatchMeta(match),
        cycleBalls.map(toBallEvent)
      );

      const answer = answerFromMatchState(intent, state);
      return reply.code(200).send({
        answer,
        intent: intent.intent,
      });
    }
  );
}
