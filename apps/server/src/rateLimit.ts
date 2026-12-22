import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';

export interface SlidingWindowResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

export interface SlidingWindowLimiter {
  checkAndConsume(
    key: string,
    limit: number,
    windowMs: number,
    nowMs?: number
  ): Promise<SlidingWindowResult>;
}

export class InMemorySlidingWindowLimiter implements SlidingWindowLimiter {
  private buckets = new Map<string, number[]>();

  async checkAndConsume(
    key: string,
    limit: number,
    windowMs: number,
    nowMs: number = Date.now()
  ): Promise<SlidingWindowResult> {
    const cutoff = nowMs - windowMs;
    const existing = this.buckets.get(key) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= limit) {
      const oldest = active[0]!;
      this.buckets.set(key, active);
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: Math.max(1, oldest + windowMs - nowMs),
      };
    }

    active.push(nowMs);
    this.buckets.set(key, active);
    return {
      allowed: true,
      remaining: Math.max(0, limit - active.length),
      retryAfterMs: 0,
    };
  }
}

export class RedisSlidingWindowLimiter implements SlidingWindowLimiter {
  constructor(private readonly redis: Redis) {}

  async checkAndConsume(
    key: string,
    limit: number,
    windowMs: number,
    nowMs: number = Date.now()
  ): Promise<SlidingWindowResult> {
    const redisKey = `ratelimit:${key}`;
    const cutoff = nowMs - windowMs;
    const member = `${nowMs}:${randomUUID()}`;

    // Atomic Lua script for sliding window rate limit in Redis
    const lua = `
      redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, ARGV[1])
      local count = redis.call('ZCARD', KEYS[1])
      if count >= tonumber(ARGV[2]) then
        local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
        return {0, tonumber(oldest[2] or ARGV[3])}
      end
      redis.call('ZADD', KEYS[1], ARGV[3], ARGV[4])
      redis.call('PEXPIRE', KEYS[1], ARGV[5])
      return {1, count + 1}
    `;

    const res = (await this.redis.eval(
      lua,
      1,
      redisKey,
      String(cutoff),
      String(limit),
      String(nowMs),
      member,
      String(windowMs)
    )) as [number, number];

    if (res[0] === 0) {
      const oldestTs = res[1];
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: Math.max(1, oldestTs + windowMs - nowMs),
      };
    }

    return {
      allowed: true,
      remaining: Math.max(0, limit - res[1]),
      retryAfterMs: 0,
    };
  }
}
