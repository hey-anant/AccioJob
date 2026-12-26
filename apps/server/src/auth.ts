import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { PublicUser, UserRole } from '@krikbuzz/shared';
import type { AppConfig } from './config.js';
import { prisma } from './db.js';

const BCRYPT_ROUNDS = 10;

export interface JwtClaims {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
}

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: PublicUser;
  }
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signToken(user: PublicUser, config: AppConfig): string {
  const payload: JwtClaims = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };
  return jwt.sign(payload, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

export function verifyToken(token: string, config: AppConfig): JwtClaims | null {
  try {
    const decoded = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as JwtClaims;
    if (!decoded || typeof decoded.sub !== 'string') return null;
    return decoded;
  } catch {
    return null;
  }
}

export function toPublicUser(user: {
  id: string;
  email: string;
  name: string;
  role: string;
  createdAt: Date;
}): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role === 'admin' ? 'admin' : 'fan',
    createdAt: user.createdAt.toISOString(),
  };
}

export function createAuthHooks(config: AppConfig) {
  async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
    const header = request.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      return reply.code(401).send({ error: 'Authentication required' });
    }
    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      return reply.code(401).send({ error: 'Authentication required' });
    }
    const claims = verifyToken(token, config);
    if (!claims) {
      return reply.code(401).send({ error: 'Invalid or expired token' });
    }
    const dbUser = await prisma.user.findUnique({ where: { id: claims.sub } });
    if (!dbUser) {
      return reply.code(401).send({ error: 'Invalid or expired token' });
    }
    request.authUser = toPublicUser(dbUser);
  }

  async function requireAdmin(request: FastifyRequest, reply: FastifyReply) {
    await requireAuth(request, reply);
    if (reply.sent) return;
    if (request.authUser?.role !== 'admin') {
      return reply.code(403).send({ error: 'Admin role required' });
    }
  }

  return { requireAuth, requireAdmin };
}
