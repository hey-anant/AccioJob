import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

const INSECURE_PLACEHOLDERS = new Set([
  '',
  'dev-only-insecure-secret-change-in-prod',
  'change-me-to-a-long-random-secret',
  'change-me-admin-password',
  'change-me-compose-secret',
]);

export interface AppConfig {
  port: number;
  nodeEnv: string;
  databaseUrl: string;
  redisUrl: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  adminEmail: string;
  adminPassword: string;
  adminName: string;
  aiProvider: 'gemini' | 'groq' | 'none';
  aiModel: string;
  aiApiKey: string;
  vapidPublicKey: string;
  vapidPrivateKey: string;
  vapidSubject: string;
}

export function loadConfig(): AppConfig {
  const aiProviderRaw = (process.env.AI_PROVIDER ?? 'none').trim().toLowerCase();
  const aiProvider =
    aiProviderRaw === 'gemini' || aiProviderRaw === 'groq' ? aiProviderRaw : 'none';

  return {
    port: Number(process.env.PORT ?? 8080),
    nodeEnv: (process.env.NODE_ENV ?? 'development').trim(),
    databaseUrl:
      process.env.DATABASE_URL ??
      'postgresql://krikbuzz:krikbuzz@localhost:5433/krikbuzz?schema=public',
    redisUrl: (process.env.REDIS_URL ?? '').trim(),
    jwtSecret: (process.env.JWT_SECRET ?? 'dev-only-insecure-secret-change-in-prod').trim(),
    jwtExpiresIn: (process.env.JWT_EXPIRES_IN ?? '7d').trim(),
    adminEmail: (process.env.ADMIN_EMAIL ?? 'admin@krikbuzz.live').trim(),
    adminPassword: process.env.ADMIN_PASSWORD ?? 'AdminPass123!',
    adminName: (process.env.ADMIN_NAME ?? 'Match Director').trim(),
    aiProvider,
    aiModel: (process.env.AI_MODEL ?? '').trim(),
    aiApiKey: (process.env.AI_API_KEY ?? '').trim(),
    vapidPublicKey: (process.env.VAPID_PUBLIC_KEY ?? '').trim(),
    vapidPrivateKey: (process.env.VAPID_PRIVATE_KEY ?? '').trim(),
    vapidSubject: (process.env.VAPID_SUBJECT ?? 'mailto:admin@krikbuzz.live').trim(),
  };
}

export function assertSafeProductionSecrets(config: AppConfig): void {
  if (config.nodeEnv !== 'production') return;

  if (INSECURE_PLACEHOLDERS.has(config.jwtSecret) || config.jwtSecret.length < 16) {
    throw new Error('JWT_SECRET must be set to a strong random value (min 16 chars) in production.');
  }
  if (
    INSECURE_PLACEHOLDERS.has(config.adminPassword) ||
    config.adminPassword === 'AdminPass123!' ||
    config.adminPassword.length < 10
  ) {
    throw new Error('ADMIN_PASSWORD must be set to a private value (min 10 chars) in production.');
  }
}
