import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { WebSocket } from 'ws';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { prisma } from '../../src/db.js';
import { seedDatabase } from '../../src/seed.js';

function connectWs(url: string): Promise<{
  ws: WebSocket;
  messages: Array<{ type: string; seq?: number; [k: string]: unknown }>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages: Array<{ type: string; seq?: number; [k: string]: unknown }> = [];
    ws.on('message', (data) => {
      messages.push(JSON.parse(data.toString()));
    });
    ws.on('open', () => resolve({ ws, messages }));
    ws.on('error', reject);
  });
}

async function waitForCount(
  messages: Array<{ type: string; seq?: number }>,
  count: number,
  timeoutMs = 3000
): Promise<void> {
  const start = Date.now();
  while (messages.filter((m) => m.type === 'ball').length < count) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`Timed out waiting for ${count} ball messages`);
    }
    await new Promise((r) => setTimeout(r, 25));
  }
}

describe('Phase 3 Contract: WebSocket Hub and Replay', () => {
  let app: FastifyInstance;
  let adminToken = '';
  let baseUrl = '';
  let wsBase = '';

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
    await app.listen({ port: 0, host: '127.0.0.1' });
    const addr = app.server.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected address info');
    baseUrl = `http://127.0.0.1:${addr.port}`;
    wsBase = `ws://127.0.0.1:${addr.port}`;

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: config.adminEmail, password: config.adminPassword }),
    });
    adminToken = ((await loginRes.json()) as { token: string }).token;
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  it('replays balls after since and streams live balls without duplicates or gaps on reconnect', async () => {
    const stateRes = await fetch(`${baseUrl}/api/matches/demo/state`);
    const initialSeq: number = ((await stateRes.json()) as { lastSeq: number }).lastSeq;

    // Connect client A from initialSeq
    const clientA = await connectWs(`${wsBase}/ws?matchId=demo&since=${initialSeq}`);

    // Trigger 2 balls
    for (let i = 0; i < 2; i++) {
      const res = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(res.status).toBe(200);
    }

    await waitForCount(clientA.messages, 2);
    const ballsA1 = clientA.messages.filter((m) => m.type === 'ball');
    expect(ballsA1.map((b) => b.seq)).toEqual([initialSeq + 1, initialSeq + 2]);

    // Disconnect client A
    clientA.ws.close();

    // Trigger 2 more balls while disconnected
    for (let i = 0; i < 2; i++) {
      await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: { authorization: `Bearer ${adminToken}` },
      });
    }

    // Reconnect from initialSeq + 2, then trigger 1 more ball live
    const clientB = await connectWs(`${wsBase}/ws?matchId=demo&since=${initialSeq + 2}`);
    await waitForCount(clientB.messages, 2);

    await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}` },
    });

    await waitForCount(clientB.messages, 3);
    const ballsB = clientB.messages.filter((m) => m.type === 'ball');
    expect(ballsB.map((b) => b.seq)).toEqual([
      initialSeq + 3,
      initialSeq + 4,
      initialSeq + 5,
    ]);

    clientB.ws.close();
  });
});
