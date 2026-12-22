import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { prisma } from '../../src/db.js';
import { seedDatabase } from '../../src/seed.js';

describe('Phase 1 Contract: Health, Auth, Matches', () => {
  let app: FastifyInstance;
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
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { startsWith: 'phase1test_' } },
    });
    await app.close();
    await prisma.$disconnect();
  });

  it('GET /api/health returns { status: "ok" }', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
  });

  it('POST /api/auth/signup creates a fan even if role=admin is sent, returns 409 on duplicate, 400 on bad input', async () => {
    const email = `phase1test_${Date.now()}@example.com`;
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: { email, password: 'secret123', name: 'Test Fan', role: 'admin' },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(typeof body.token).toBe('string');
    expect(body.user.email).toBe(email);
    expect(body.user.role).toBe('fan');

    // Duplicate email -> 409
    const dup = await app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: { email, password: 'secret123', name: 'Test Fan 2' },
    });
    expect(dup.statusCode).toBe(409);

    // Invalid payload -> 400
    const bad = await app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: { email: 'not-an-email', password: '123', name: '' },
    });
    expect(bad.statusCode).toBe(400);
  });

  it('POST /api/auth/login returns token for seeded admin and 401 on wrong password', async () => {
    const ok = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: config.adminEmail, password: config.adminPassword },
    });
    expect(ok.statusCode).toBe(200);
    const okBody = ok.json();
    expect(typeof okBody.token).toBe('string');
    expect(okBody.user.role).toBe('admin');

    const fail = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: config.adminEmail, password: 'wrong-password' },
    });
    expect(fail.statusCode).toBe(401);
  });

  it('GET /api/matches includes the seeded demo match', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/matches' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(Array.isArray(body.matches)).toBe(true);
    expect(body.matches.some((m: { id: string }) => m.id === 'demo')).toBe(true);
  });
});
