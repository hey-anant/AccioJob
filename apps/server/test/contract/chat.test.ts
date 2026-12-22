import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { WebSocket } from 'ws';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { prisma } from '../../src/db.js';
import { seedDatabase } from '../../src/seed.js';

describe('Phase 6 Contract: Chat, Moderation, Escaping, and Rate Limit', () => {
  let app: FastifyInstance;
  let fanToken = '';
  let rateFanToken = '';
  let baseUrl = '';
  let wsBase = '';

  const config = {
    ...loadConfig(),
    nodeEnv: 'test',
    aiProvider: 'none' as const,
    aiApiKey: '',
  };

  beforeAll(async () => {
    await prisma.$connect();
    await seedDatabase(config);
    const ctx = await buildApp(config);
    app = ctx.app;
    await app.listen({ port: 0, host: '127.0.0.1' });
    const addr = app.server.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected address');
    baseUrl = `http://127.0.0.1:${addr.port}`;
    wsBase = `ws://127.0.0.1:${addr.port}`;

    const fan1 = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: `chatfan1_${Date.now()}@example.com`,
        password: 'password123',
        name: 'Chat Fan',
      }),
    });
    fanToken = ((await fan1.json()) as { token: string }).token;

    const fan2 = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: `chatfan2_${Date.now()}@example.com`,
        password: 'password123',
        name: 'Rate Fan',
      }),
    });
    rateFanToken = ((await fan2.json()) as { token: string }).token;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { startsWith: 'chatfan' } },
    });
    await app.close();
    await prisma.$disconnect();
  });

  it('requires auth (401), blocks abuse (422), escapes HTML, and broadcasts over WS', async () => {
    const unauth = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Hello' }),
    });
    expect(unauth.status).toBe(401);

    const abusive = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${fanToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ text: 'ye chutiya bowler hai' }),
    });
    expect(abusive.status).toBe(422);

    const wsMsgs: Array<{ type: string; message?: { text: string } }> = [];
    const ws = new WebSocket(`${wsBase}/ws?matchId=demo&since=999999`);
    await new Promise<void>((resolve) => ws.on('open', () => resolve()));
    ws.on('message', (d) => wsMsgs.push(JSON.parse(d.toString())));

    const clean = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${fanToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ text: '<b>What a six!</b>' }),
    });
    expect(clean.status).toBe(201);
    const cleanBody = (await clean.json()) as { message: { text: string } };
    expect(cleanBody.message.text).toBe('&lt;b&gt;What a six!&lt;/b&gt;');

    await new Promise((r) => setTimeout(r, 100));
    expect(
      wsMsgs.some(
        (m) => m.type === 'chat' && m.message?.text === '&lt;b&gt;What a six!&lt;/b&gt;'
      )
    ).toBe(true);
    ws.close();
  });

  it('returns 429 beyond 5 messages in 10 seconds', async () => {
    for (let i = 1; i <= 5; i++) {
      const res = await fetch(`${baseUrl}/api/matches/demo/chat`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${rateFanToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ text: `Cheer ${i}` }),
      });
      expect(res.status).toBe(201);
    }

    const sixth = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${rateFanToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ text: 'Cheer 6' }),
    });
    expect(sixth.status).toBe(429);
  });
});
