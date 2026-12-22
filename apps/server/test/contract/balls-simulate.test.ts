import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { prisma } from '../../src/db.js';
import { seedDatabase } from '../../src/seed.js';

describe('Phase 2 Contract: Simulate, Balls Replay, and Match State', () => {
  let app: FastifyInstance;
  let adminToken = '';
  let fanToken = '';

  const config = {
    ...loadConfig(),
    nodeEnv: 'test',
    adminEmail: 'admin@krikbuzz.live',
    adminPassword: 'AdminPass123!',
    adminName: 'Match Director',
  };

  beforeAll(async () => {
    await prisma.$connect();
    await seedDatabase(config);
    const ctx = await buildApp(config);
    app = ctx.app;

    const adminRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: config.adminEmail, password: config.adminPassword },
    });
    adminToken = adminRes.json().token;

    const fanRes = await app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: {
        email: `phase2fan_${Date.now()}@example.com`,
        password: 'password123',
        name: 'Phase2 Fan',
      },
    });
    fanToken = fanRes.json().token;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { startsWith: 'phase2fan_' } },
    });
    await app.close();
    await prisma.$disconnect();
  });

  it('POST /api/matches/demo/simulate rejects unauthenticated (401) and fan (403)', async () => {
    const unauth = await app.inject({
      method: 'POST',
      url: '/api/matches/demo/simulate',
    });
    expect(unauth.statusCode).toBe(401);

    const fanRes = await app.inject({
      method: 'POST',
      url: '/api/matches/demo/simulate',
      headers: { authorization: `Bearer ${fanToken}` },
    });
    expect(fanRes.statusCode).toBe(403);
  });

  it('POST /api/matches/demo/simulate supports empty body (ball), pause, resume, restart, and never resets seq', async () => {
    const stateBefore = await app.inject({ method: 'GET', url: '/api/matches/demo/state' });
    expect(stateBefore.statusCode).toBe(200);
    const startSeq: number = stateBefore.json().lastSeq;
    const startCycle: number = stateBefore.json().match.cycle;

    // Empty body defaults to 'ball'
    const b1 = await app.inject({
      method: 'POST',
      url: '/api/matches/demo/simulate',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(b1.statusCode).toBe(200);
    expect(b1.json().action).toBe('ball');
    expect(b1.json().ball.seq).toBe(startSeq + 1);

    const b2 = await app.inject({
      method: 'POST',
      url: '/api/matches/demo/simulate',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { action: 'ball' },
    });
    expect(b2.statusCode).toBe(200);
    expect(b2.json().ball.seq).toBe(startSeq + 2);

    // Pause and resume
    const paused = await app.inject({
      method: 'POST',
      url: '/api/matches/demo/simulate',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { action: 'pause' },
    });
    expect(paused.statusCode).toBe(200);
    expect(paused.json().match.paused).toBe(true);

    const resumed = await app.inject({
      method: 'POST',
      url: '/api/matches/demo/simulate',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { action: 'resume' },
    });
    expect(resumed.statusCode).toBe(200);
    expect(resumed.json().match.paused).toBe(false);

    // Restart increments cycle without resetting seq
    const restarted = await app.inject({
      method: 'POST',
      url: '/api/matches/demo/simulate',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { action: 'restart' },
    });
    expect(restarted.statusCode).toBe(200);
    expect(restarted.json().match.cycle).toBe(startCycle + 1);
    expect(restarted.json().match.lastSeq).toBe(startSeq + 2);

    const b3 = await app.inject({
      method: 'POST',
      url: '/api/matches/demo/simulate',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(b3.statusCode).toBe(200);
    expect(b3.json().ball.seq).toBe(startSeq + 3);
    expect(b3.json().ball.cycle).toBe(startCycle + 1);

    // GET /api/matches/demo/balls?since=startSeq returns all 3 balls in seq order
    const ballsRes = await app.inject({
      method: 'GET',
      url: `/api/matches/demo/balls?since=${startSeq}`,
    });
    expect(ballsRes.statusCode).toBe(200);
    const balls = ballsRes.json().balls;
    expect(balls.length).toBe(3);
    expect(balls.map((x: { seq: number }) => x.seq)).toEqual([
      startSeq + 1,
      startSeq + 2,
      startSeq + 3,
    ]);
  });
});
