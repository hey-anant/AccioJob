import type { BallEvent } from '@krikbuzz/shared';
import type { FastifyInstance } from 'fastify';
import * as webpushMod from 'web-push';
import type { PushSubscription } from 'web-push';
import { z } from 'zod';
import type { AppConfig } from './config.js';

const webpush =
  (webpushMod as unknown as { default?: typeof webpushMod }).default ?? webpushMod;

const subscriptionSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
});

export class PushNotificationService {
  private subscriptions = new Map<string, PushSubscription>();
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

  subscribe(sub: PushSubscription): void {
    this.subscriptions.set(sub.endpoint, sub);
  }

  unsubscribe(endpoint: string): void {
    this.subscriptions.delete(endpoint);
  }

  async notifyWicket(ball: BallEvent): Promise<void> {
    if (!ball.isWicket || this.subscriptions.size === 0) return;

    const payload = JSON.stringify({
      title: `WICKET! ${ball.batter} is out`,
      body: `${ball.bowler} strikes in Over ${ball.over - 1}.${ball.ballInOver}`,
      url: '/',
    });

    await Promise.allSettled(
      Array.from(this.subscriptions.entries()).map(async ([endpoint, sub]) => {
        try {
          await webpush.sendNotification(sub, payload);
        } catch (err: unknown) {
          const status =
            typeof err === 'object' && err !== null && 'statusCode' in err
              ? (err as { statusCode?: number }).statusCode
              : undefined;
          if (status === 404 || status === 410) {
            this.subscriptions.delete(endpoint);
          }
        }
      })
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
    pushService.subscribe(parsed.data);
    return reply.code(201).send({ subscribed: true });
  });

  app.post('/api/push/unsubscribe', async (request, reply) => {
    const body = request.body as { endpoint?: string } | undefined;
    if (body?.endpoint) {
      pushService.unsubscribe(body.endpoint);
    }
    return reply.code(200).send({ subscribed: false });
  });
}
