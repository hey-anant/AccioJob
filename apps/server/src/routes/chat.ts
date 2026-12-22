import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AiProvider } from '../ai/provider.js';
import type { RealtimeBus } from '../app.js';
import { createAuthHooks } from '../auth.js';
import type { AppConfig } from '../config.js';
import { prisma } from '../db.js';
import { escapeHtml, moderateChatText } from '../moderation.js';
import type { SlidingWindowLimiter } from '../rateLimit.js';

const chatSchema = z.object({
  text: z.string().trim().min(1).max(280),
});

const CHAT_RATE_LIMIT = 5;
const CHAT_WINDOW_MS = 10_000;

export async function registerChatRoutes(
  app: FastifyInstance,
  config: AppConfig,
  deps: {
    ai: AiProvider;
    limiter: SlidingWindowLimiter;
    bus: RealtimeBus;
  }
) {
  const { requireAuth } = createAuthHooks(config);

  app.get('/api/matches/:id/chat', async (request, reply) => {
    const { id } = request.params as { id: string };
    const match = await prisma.match.findUnique({ where: { id } });
    if (!match) {
      return reply.code(404).send({ error: 'Match not found' });
    }

    const rows = await prisma.chatMessage.findMany({
      where: { matchId: id },
      orderBy: { createdAt: 'desc' },
      take: 60,
    });

    const messages = rows.reverse().map((m) => ({
      id: m.id,
      matchId: m.matchId,
      userId: m.userId,
      userName: m.userName,
      text: m.text,
      createdAt: m.createdAt.toISOString(),
    }));

    return reply.code(200).send({ messages });
  });

  app.post(
    '/api/matches/:id/chat',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const match = await prisma.match.findUnique({ where: { id } });
      if (!match) {
        return reply.code(404).send({ error: 'Match not found' });
      }

      const parsed = chatSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'Invalid chat message',
          details: parsed.error.flatten().fieldErrors,
        });
      }

      const user = request.authUser!;
      const rate = await deps.limiter.checkAndConsume(
        `chat:${id}:${user.id}`,
        CHAT_RATE_LIMIT,
        CHAT_WINDOW_MS
      );
      if (!rate.allowed) {
        return reply
          .code(429)
          .header('Retry-After', String(Math.ceil(rate.retryAfterMs / 1000)))
          .send({ error: 'Rate limit exceeded: max 5 messages per 10 seconds' });
      }

      const mod = await moderateChatText(parsed.data.text, deps.ai, 2000);
      if (!mod.allowed) {
        return reply.code(422).send({
          error: mod.reason ?? 'Abusive message rejected',
        });
      }

      const safeText = escapeHtml(parsed.data.text);
      const safeUserName = escapeHtml(user.name);

      const saved = await prisma.chatMessage.create({
        data: {
          matchId: id,
          userId: user.id,
          userName: safeUserName,
          text: safeText,
        },
      });

      const message = {
        id: saved.id,
        matchId: saved.matchId,
        userId: saved.userId,
        userName: saved.userName,
        text: saved.text,
        createdAt: saved.createdAt.toISOString(),
      };

      deps.bus.publish({
        matchId: id,
        payload: JSON.stringify({
          type: 'chat',
          matchId: id,
          message,
        }),
      });

      return reply.code(201).send({ message });
    }
  );
}
