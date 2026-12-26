import { EventEmitter } from 'node:events';
import { Redis } from 'ioredis';
import type { RealtimeBus } from './app.js';

const REDIS_CHANNEL = 'krikbuzz:events';

export class RedisRealtimeBus implements RealtimeBus {
  private emitter = new EventEmitter();
  private pub: Redis;
  private sub: Redis;

  constructor(redisUrl: string) {
    this.pub = new Redis(redisUrl, { maxRetriesPerRequest: 3 });
    this.sub = new Redis(redisUrl, { maxRetriesPerRequest: 3 });

    this.pub.on('error', (err) => console.error('[Redis pub]', err.message));
    this.sub.on('error', (err) => console.error('[Redis sub]', err.message));

    this.sub.on('message', (channel, raw) => {
      if (channel !== REDIS_CHANNEL) return;
      try {
        const envelope = JSON.parse(raw) as {
          matchId: string;
          seq?: number;
          payload: string;
        };
        this.emitter.emit('message', envelope);
      } catch {
        // Ignore malformed pub/sub message
      }
    });
  }

  async connect(): Promise<void> {
    await this.sub.subscribe(REDIS_CHANNEL);
  }

  getClient(): Redis {
    return this.pub;
  }

  publish(envelope: { matchId: string; seq?: number; payload: string }): void {
    void this.pub.publish(REDIS_CHANNEL, JSON.stringify(envelope)).catch((err) => {
      console.error('[RedisRealtimeBus] publish failed:', err);
    });
  }

  onMessage(
    listener: (envelope: { matchId: string; seq?: number; payload: string }) => void
  ): () => void {
    this.emitter.on('message', listener);
    return () => {
      this.emitter.off('message', listener);
    };
  }

  async close(): Promise<void> {
    await Promise.allSettled([this.sub.quit(), this.pub.quit()]);
  }
}
