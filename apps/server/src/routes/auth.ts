import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { hashPassword, signToken, toPublicUser, verifyPassword } from '../auth.js';
import type { AppConfig } from '../config.js';
import { prisma } from '../db.js';
import type { SlidingWindowLimiter } from '../rateLimit.js';

const signupSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(6).max(128),
  name: z.string().trim().min(1).max(80),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});

export async function registerAuthRoutes(
  app: FastifyInstance,
  config: AppConfig,
  deps: { limiter: SlidingWindowLimiter }
) {
  app.post('/api/auth/signup', async (request, reply) => {
    const parsed = signupSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Invalid signup payload',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const email = parsed.data.email.toLowerCase();
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return reply.code(409).send({ error: 'Email already registered' });
    }

    const passwordHash = await hashPassword(parsed.data.password);
    try {
      const created = await prisma.user.create({
        data: {
          email,
          passwordHash,
          name: parsed.data.name,
          role: 'fan', // Always fan; any role in request body is ignored.
        },
      });
      const user = toPublicUser(created);
      const token = signToken(user, config);
      return reply.code(201).send({ token, user });
    } catch (err: unknown) {
      if (
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (err as { code?: string }).code === 'P2002'
      ) {
        return reply.code(409).send({ error: 'Email already registered' });
      }
      throw err;
    }
  });

  app.post('/api/auth/login', async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Invalid login payload',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const email = parsed.data.email.toLowerCase();
    // Slows password guessing against one account from one address.
    const rate = await deps.limiter.checkAndConsume(`login:${request.ip}:${email}`, 10, 60_000);
    if (!rate.allowed) {
      return reply
        .code(429)
        .header('Retry-After', String(Math.ceil(rate.retryAfterMs / 1000)))
        .send({ error: 'Too many login attempts, please wait a minute' });
    }
    const existing = await prisma.user.findUnique({ where: { email } });
    if (!existing) {
      return reply.code(401).send({ error: 'Invalid email or password' });
    }

    const ok = await verifyPassword(parsed.data.password, existing.passwordHash);
    if (!ok) {
      return reply.code(401).send({ error: 'Invalid email or password' });
    }

    const user = toPublicUser(existing);
    const token = signToken(user, config);
    return reply.code(200).send({ token, user });
  });
}
