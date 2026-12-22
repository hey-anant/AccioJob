import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { WebSocket } from 'ws';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { prisma } from '../../src/db.js';
import { seedDatabase } from '../../src/seed.js';

describe('Phase 8 Contract: Multi-Instance Redis Pub/Sub & Rate Limiting', () => {
  let app1: FastifyInstance;
  let app2: FastifyInstance;
  let url1 = '';
  let url2 = '';
  let ws2 = '';
  let adminToken = '';
  let fanToken = '';

  const baseConfig = {
    ...loadConfig(),
    nodeEnv: 'test',
    aiProvider: 'none' as const,
    aiApiKey: '',
    redisUrl: process.env.REDIS_URL || 'redis://127.0.0.1:6380',
    adminEmail: 'admin@krikbuzz.live',
    adminPassword: 'AdminPass123!',
    adminName: 'Match Director',
  };

  beforeAll(async () => {
    await prisma.$connect();
    await seedDatabase(baseConfig);

    const ctx1 = await buildApp(baseConfig);
    const ctx2 = await buildApp(baseConfig);
    app1 = ctx1.app;
    app2 = ctx2.app;

    await app1.listen({ port: 0, host: '127.0.0.1' });
    await app2.listen({ port: 0, host: '127.0.0.1' });

    const addr1 = app1.server.address();
    const addr2 = app2.server.address();
    if (!addr1 || typeof addr1 === 'string' || !addr2 || typeof addr2 === 'string') {
      throw new Error('Expected server addresses');
    }
    url1 = `http://127.0.0.1:${addr1.port}`;
    url2 = `http://127.0.0.1:${addr2.port}`;
    ws2 = `ws://127.0.0.1:${addr2.port}`;

    const adminRes = await fetch(`${url1}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: baseConfig.adminEmail,
        password: baseConfig.adminPassword,
      }),
    });
    adminToken = ((await adminRes.json()) as { token: string }).token;

    const fanRes = await fetch(`${url1}/api/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: `redisfan_${Date.now()}@example.com`,
        password: 'password123',
        name: 'Redis Scale Fan',
      }),
    });
    fanToken = ((await fanRes.json()) as { token: string }).token;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { startsWith: 'redisfan_' } },
    });
    await app1.close();
    await app2.close();
    await prisma.$disconnect();
  });

  it('publishes balls across two instances via Redis and shares chat rate limits in Redis', async () => {
    const stateRes = await fetch(`${url1}/api/matches/demo/state`);
    const lastSeq = ((await stateRes.json()) as { lastSeq: number }).lastSeq;

    // Connect WS client to instance 2
    const ws = new WebSocket(`${ws2}/ws?matchId=demo&since=${lastSeq}`);
    const received: Array<{ type: string; seq?: number }> = [];
    await new Promise<void>((resolve) => ws.on('open', () => resolve()));
    ws.on('message', (d) => received.push(JSON.parse(d.toString())));

    // Trigger ball on instance 1
    const simRes = await fetch(`${url1}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(simRes.status).toBe(200);
    const ballSeq = ((await simRes.json()) as { ball: { seq: number } }).ball.seq;

    // Instance 2 WS client must receive the ball via Redis pub/sub
    const deadline = Date.now() + 3000;
    while (!received.some((m) => m.type === 'ball' && m.seq === ballSeq)) {
      if (Date.now() > deadline) {
        throw new Error('Timed out waiting for cross-instance Redis ball delivery');
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    ws.close();

    // Shared rate limit: 5 messages across app1, 6th on app2 -> 429
    for (let i = 0; i < 5; i++) {
      const res = await fetch(`${url1}/api/matches/demo/chat`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${fanToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ text: `Cross instance msg ${i}` }),
      });
      expect(res.status).toBe(201);
    }

    const sixthOnApp2 = await fetch(`${url2}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${fanToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ text: 'Sixth message on app2' }),
    });
    expect(sixthOnApp2.status).toBe(429);
  });
});
