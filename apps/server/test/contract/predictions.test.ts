import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { WebSocket } from 'ws';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { prisma } from '../../src/db.js';
import { seedDatabase } from '../../src/seed.js';

describe('Phase 5 Contract: Predictions, Row Lock, Scoring, and Leaderboard', () => {
  let app: FastifyInstance;
  let adminToken = '';
  let fanToken = '';
  let fan2Token = '';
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
    if (!addr || typeof addr === 'string') throw new Error('Expected address');
    baseUrl = `http://127.0.0.1:${addr.port}`;
    wsBase = `ws://127.0.0.1:${addr.port}`;

    const adminRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: config.adminEmail, password: config.adminPassword }),
    });
    adminToken = ((await adminRes.json()) as { token: string }).token;

    const fan1 = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: `predfan1_${Date.now()}@example.com`,
        password: 'password123',
        name: 'Pred Fan One',
      }),
    });
    fanToken = ((await fan1.json()) as { token: string }).token;

    const fan2 = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: `predfan2_${Date.now()}@example.com`,
        password: 'password123',
        name: 'Pred Fan Two',
      }),
    });
    fan2Token = ((await fan2.json()) as { token: string }).token;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { startsWith: 'predfan' } },
    });
    await app.close();
    await prisma.$disconnect();
  });

  it('requires auth, rejects duplicate prediction with 409, locks on first ball (including wide), and scores over onto leaderboard + WS', async () => {
    // Unauthenticated -> 401
    const unauth = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    expect(unauth.status).toBe(401);

    // Start a clean cycle
    const restart = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ action: 'restart' }),
    });
    expect(restart.status).toBe(200);
    const restartBody = (await restart.json()) as { match: { cycle: number; lastSeq: number } };
    const cycle = restartBody.match.cycle;
    const baseSeq = restartBody.match.lastSeq;

    // Open WS listener for leaderboard push
    const wsMessages: Array<{ type: string; [k: string]: unknown }> = [];
    const ws = new WebSocket(`${wsBase}/ws?matchId=demo&since=${baseSeq}`);
    await new Promise<void>((resolve) => ws.on('open', () => resolve()));
    ws.on('message', (d) => wsMessages.push(JSON.parse(d.toString())));

    // Fan1 predicts over 1 before ball 1 -> 201
    const p1 = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${fanToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    expect(p1.status).toBe(201);

    // Duplicate prediction -> 409
    const dup = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${fanToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '0-5' }),
    });
    expect(dup.status).toBe(409);

    // Simulate a wide delivery as ball 1 of over 1 -> locks over 1 immediately!
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM matches WHERE id = 'demo' FOR UPDATE`;
      await tx.ball.create({
        data: {
          matchId: 'demo',
          seq: baseSeq + 1,
          cycle,
          innings: 1,
          over: 1,
          legalBall: false,
          ballInOver: 1,
          batter: 'Aarav Kulkarni',
          nonStriker: 'Zayan Merchant',
          bowler: 'Raghav Pai',
          runsOffBat: 0,
          extraType: 'wide',
          extraRuns: 1,
          isWicket: false,
        },
      });
      await tx.match.update({
        where: { id: 'demo' },
        data: { lastSeq: baseSeq + 1 },
      });
    });

    // Fan2 tries to predict over 1 after the wide -> must be rejected (locked)!
    const late = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${fan2Token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    expect(late.status).toBe(400);

    // Fan2 predicts over 2 while over 1 is in progress -> 201
    const p2 = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${fan2Token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ innings: 1, over: 2, bucket: '0-5' }),
    });
    expect(p2.status).toBe(201);

    // Step balls until over 1 completes
    let over1Done = false;
    for (let i = 0; i < 12 && !over1Done; i++) {
      const stepRes = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: { authorization: `Bearer ${adminToken}` },
      });
      const stepJson = (await stepRes.json()) as {
        state: { innings: Array<{ overSummaries: Array<{ over: number; completed: boolean }> }> };
      };
      const ov1 = stepJson.state.innings[0]!.overSummaries.find((o) => o.over === 1);
      if (ov1?.completed) over1Done = true;
    }
    expect(over1Done).toBe(true);

    // Verify leaderboard has Fan1 scored
    const lbRes = await fetch(`${baseUrl}/api/matches/demo/leaderboard`);
    expect(lbRes.status).toBe(200);
    const lbJson = (await lbRes.json()) as {
      leaderboard: Array<{ name: string; points: number; totalPredicted: number }>;
    };
    const fan1Entry = lbJson.leaderboard.find((e) => e.name === 'Pred Fan One');
    expect(fan1Entry).toBeDefined();
    expect(fan1Entry!.totalPredicted).toBe(1);
    expect([0, 3, 10]).toContain(fan1Entry!.points);

    // Verify WS received leaderboard broadcast
    await new Promise((r) => setTimeout(r, 150));
    expect(wsMessages.some((m) => m.type === 'leaderboard')).toBe(true);
    ws.close();
  });

  it('scores an over cut short by innings ending on actual runs and voids unbowled overs', async () => {
    const { scoreOverPredictions } = await import('../../src/routes/predictions.js');
    const fan1User = await prisma.user.findFirstOrThrow({
      where: { email: { startsWith: 'predfan1_' } },
    });
    const fan2User = await prisma.user.findFirstOrThrow({
      where: { email: { startsWith: 'predfan2_' } },
    });
    const testCycle = 99999;

    await prisma.prediction.deleteMany({
      where: { matchId: 'demo', cycle: testCycle },
    });

    await prisma.prediction.createMany({
      data: [
        {
          matchId: 'demo',
          cycle: testCycle,
          userId: fan1User.id,
          innings: 2,
          over: 3,
          bucket: '0-5',
        },
        {
          matchId: 'demo',
          cycle: testCycle,
          userId: fan2User.id,
          innings: 2,
          over: 4,
          bucket: '6-10',
        },
      ],
    });

    await prisma.$transaction(async (tx) => {
      await scoreOverPredictions({
        tx,
        matchId: 'demo',
        cycle: testCycle,
        innings: 2,
        over: 3,
        actualRuns: 4,
        inningsEnded: true,
        oversPerInnings: 5,
      });
    });

    const pOver3 = await prisma.prediction.findUniqueOrThrow({
      where: {
        matchId_cycle_userId_innings_over: {
          matchId: 'demo',
          cycle: testCycle,
          userId: fan1User.id,
          innings: 2,
          over: 3,
        },
      },
    });
    const pOver4 = await prisma.prediction.findUniqueOrThrow({
      where: {
        matchId_cycle_userId_innings_over: {
          matchId: 'demo',
          cycle: testCycle,
          userId: fan2User.id,
          innings: 2,
          over: 4,
        },
      },
    });

    expect(pOver3.points).toBe(10);
    expect(pOver3.voided).toBe(false);
    expect(pOver4.voided).toBe(true);
    expect(pOver4.points).toBeNull();

    await prisma.prediction.deleteMany({
      where: { matchId: 'demo', cycle: testCycle },
    });
  });
});
