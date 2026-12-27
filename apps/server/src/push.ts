import type { BallEvent } from '@krikbuzz/shared';
import type { FastifyInstance } from 'fastify';
import * as webpushMod from 'web-push';
import type { PushSubscription } from 'web-push';
import { z } from 'zod';
import type { AppConfig } from './config.js';
import { prisma } from './db.js';

const webpush =
  (webpushMod as unknown as { default?: typeof webpushMod }).default ?? webpushMod;

const subscriptionSchema = z.object({
  // The server calls this URL, so refuse anything that could reach internal hosts.
  endpoint: z.string().url().max(1000).refine((value) => {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      url.hostname.includes('.') &&
      !/^[\d.]+$|^\[|\.(local|internal)$/.test(url.hostname)
    );
  }, 'Unsupported push endpoint'),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
});

export class PushNotificationService {
  private publicKey: string;

  constructor(config: AppConfig) {
    if (config.vapidPublicKey && config.vapidPrivateKey) {
      this.publicKey = config.vapidPublicKey;
      webpush.setVapidDetails(
        config.vapidSubject,
        config.vapidPublicKey,
        config.vapidPrivateKey
      );
    } else {
      const generated = webpush.generateVAPIDKeys();
      this.publicKey = generated.publicKey;
      webpush.setVapidDetails(
        config.vapidSubject,
        generated.publicKey,
        generated.privateKey
      );
    }
  }

  getPublicKey(): string {
    return this.publicKey;
  }

  /** Stored in the database so alerts survive restarts and work across instances. */
  async subscribe(sub: PushSubscription): Promise<void> {
    const keys = { p256dh: sub.keys.p256dh, auth: sub.keys.auth };
    await prisma.pushSubscription.upsert({
      where: { endpoint: sub.endpoint },
      update: keys,
      create: { endpoint: sub.endpoint, ...keys },
    });
  }

  async unsubscribe(endpoint: string): Promise<void> {
    await prisma.pushSubscription.deleteMany({ where: { endpoint } });
  }

  async notifyWicket(ball: BallEvent): Promise<void> {
    if (!ball.isWicket) return;
    const subscriptions = await prisma.pushSubscription.findMany({ take: 10_000 });
    if (subscriptions.length === 0) {
      console.log('[push] wicket, but no subscriptions are saved');
      return;
    }
    const failures: Array<number | string> = [];

    const payload = JSON.stringify({
      title: `WICKET! ${ball.batter} is out`,
      body: `${ball.bowler} strikes in Over ${ball.over - 1}.${ball.ballInOver}`,
      url: '/',
    });

    await Promise.allSettled(
      subscriptions.map(async ({ endpoint, p256dh, auth }) => {
        const sub = { endpoint, keys: { p256dh, auth } };
        try {
          await webpush.sendNotification(sub, payload);
        } catch (err: unknown) {
          const status =
            typeof err === 'object' && err !== null && 'statusCode' in err
              ? (err as { statusCode?: number }).statusCode
              : undefined;
          failures.push(status ?? String(err));
          // 403 means the subscription was made with different VAPID keys.
          if (status === 403 || status === 404 || status === 410) {
            await this.unsubscribe(endpoint);
          }
        }
      })
    );
    console.log(
      `[push] wicket: sent ${subscriptions.length - failures.length}/${subscriptions.length}` +
        (failures.length ? `, failed: ${failures.slice(0, 5).join(', ')}` : '')
    );
  }
}

export async function registerPushRoutes(
  app: FastifyInstance,
  pushService: PushNotificationService
) {
  app.get('/api/push/vapid-public-key', async (_req, reply) => {
    return reply.code(200).send({ publicKey: pushService.getPublicKey() });
  });

  app.post('/api/push/subscribe', async (request, reply) => {
    const parsed = subscriptionSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid push subscription' });
    }
    await pushService.subscribe(parsed.data);
    return reply.code(201).send({ subscribed: true });
  });

  app.post('/api/push/unsubscribe', async (request, reply) => {
    const body = request.body as { endpoint?: string } | undefined;
    if (typeof body?.endpoint === 'string') {
      await pushService.unsubscribe(body.endpoint);
    }
    return reply.code(200).send({ subscribed: false });
  });
}
