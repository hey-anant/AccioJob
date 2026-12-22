import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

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
  const aiProviderRaw = (process.env.AI_PROVIDER ?? 'none').toLowerCase();
  const aiProvider =
    aiProviderRaw === 'gemini' || aiProviderRaw === 'groq' ? aiProviderRaw : 'none';

  return {
    port: Number(process.env.PORT ?? 8080),
    nodeEnv: process.env.NODE_ENV ?? 'development',
    databaseUrl:
      process.env.DATABASE_URL ??
      'postgresql://krikbuzz:krikbuzz@localhost:5433/krikbuzz?schema=public',
    redisUrl: process.env.REDIS_URL ?? '',
    jwtSecret: process.env.JWT_SECRET ?? 'dev-only-insecure-secret-change-in-prod',
    jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '7d',
    adminEmail: process.env.ADMIN_EMAIL ?? 'admin@krikbuzz.live',
    adminPassword: process.env.ADMIN_PASSWORD ?? 'AdminPass123!',
    adminName: process.env.ADMIN_NAME ?? 'Match Director',
    aiProvider,
    aiModel: process.env.AI_MODEL ?? '',
    aiApiKey: process.env.AI_API_KEY ?? '',
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY ?? '',
    vapidPrivateKey: process.env.VAPID_PRIVATE_KEY ?? '',
    vapidSubject: process.env.VAPID_SUBJECT ?? 'mailto:admin@krikbuzz.live',
  };
}
