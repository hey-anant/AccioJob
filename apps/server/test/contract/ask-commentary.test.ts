import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { WebSocket } from 'ws';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { prisma } from '../../src/db.js';
import { seedDatabase } from '../../src/seed.js';

describe('Phase 7 Contract: Commentary, Ask the Match, and Innings Summary', () => {
  let app: FastifyInstance;
  let adminToken = '';
  let fanToken = '';
  let baseUrl = '';
  let wsBase = '';

  const config = {
    ...loadConfig(),
    nodeEnv: 'test',
    aiProvider: 'none' as const,
    aiApiKey: '',
    adminEmail: 'admin@krikbuzz.live',
    adminPassword: 'AdminPass123!',
    adminName: 'Match Director',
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

    const adminRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: config.adminEmail, password: config.adminPassword }),
    });
    adminToken = ((await adminRes.json()) as { token: string }).token;

    const fanRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: `askfan_${Date.now()}@example.com`,
        password: 'password123',
        name: 'Ask Fan',
      }),
    });
    fanToken = ((await fanRes.json()) as { token: string }).token;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { startsWith: 'askfan_' } },
    });
    await app.close();
    await prisma.$disconnect();
  });

  it('publishes separate commentary messages, completes innings summary, and answers Ask questions grounded in DB', async () => {
    const unauthAsk = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: 'Who is top scorer?' }),
    });
    expect(unauthAsk.status).toBe(401);

    // Restart clean cycle
    const restart = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ action: 'restart' }),
    });
    const restartJson = (await restart.json()) as { match: { lastSeq: number } };
    const startSeq = restartJson.match.lastSeq;

    const wsMsgs: Array<{ type: string; ballSeq?: number; innings?: number; highlights?: string[] }> = [];
    const ws = new WebSocket(`${wsBase}/ws?matchId=demo&since=${startSeq}`);
    await new Promise<void>((resolve) => ws.on('open', () => resolve()));
    ws.on('message', (d) => wsMsgs.push(JSON.parse(d.toString())));

    // Step through entire 1st innings (5 overs = 30 legal balls + any extras)
    let inn1Complete = false;
    for (let i = 0; i < 60 && !inn1Complete; i++) {
      const res = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: { authorization: `Bearer ${adminToken}` },
      });
      const json = (await res.json()) as {
        state: { innings: Array<{ completed: boolean }> };
      };
      if (json.state.innings[0]!.completed) {
        inn1Complete = true;
      }
    }
    expect(inn1Complete).toBe(true);

    // Wait briefly for async commentary + summary WS messages
    await new Promise((r) => setTimeout(r, 250));

    expect(wsMsgs.some((m) => m.type === 'commentary' && typeof m.ballSeq === 'number')).toBe(true);
    const summaryMsg = wsMsgs.find((m) => m.type === 'summary' && m.innings === 1);
    expect(summaryMsg).toBeDefined();
    expect(Array.isArray(summaryMsg!.highlights)).toBe(true);
    expect(summaryMsg!.highlights!.length).toBe(3);

    // Ask grounded questions
    const scoreAsk = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${fanToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ question: 'What is the 1st innings score?' }),
    });
    expect(scoreAsk.status).toBe(200);
    const scoreAnswer = ((await scoreAsk.json()) as { answer: string }).answer;
    expect(scoreAnswer).toContain('Mumbai Mariners');

    const targetAsk = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${fanToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ question: 'What is the target?' }),
    });
    expect(targetAsk.status).toBe(200);
    expect(((await targetAsk.json()) as { answer: string }).answer).toContain('target');

    const unknownAsk = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${fanToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ question: 'Who won the 1992 World Cup?' }),
    });
    expect(unknownAsk.status).toBe(200);
    expect(((await unknownAsk.json()) as { answer: string }).answer).toContain(
      'cannot answer'
    );

    ws.close();
  });
});
