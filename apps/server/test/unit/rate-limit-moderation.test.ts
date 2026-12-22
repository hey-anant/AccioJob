import { describe, expect, it } from 'vitest';
import type { AiProvider } from '../../src/ai/provider.js';
import {
  escapeHtml,
  isAbusiveByWordList,
  moderateChatText,
} from '../../src/moderation.js';
import { InMemorySlidingWindowLimiter } from '../../src/rateLimit.js';

describe('Rate Limit and Moderation Unit Tests', () => {
  it('enforces sliding window of 5 messages per 10 seconds', async () => {
    const limiter = new InMemorySlidingWindowLimiter();
    const key = 'user-1';

    for (let i = 0; i < 5; i++) {
      const res = await limiter.checkAndConsume(key, 5, 10_000, 1000 + i * 500);
      expect(res.allowed).toBe(true);
    }

    const sixth = await limiter.checkAndConsume(key, 5, 10_000, 4000);
    expect(sixth.allowed).toBe(false);
    expect(sixth.retryAfterMs).toBeGreaterThan(0);

    // After oldest (t=1000) slides out at t=11001, one slot frees up
    const afterWindow = await limiter.checkAndConsume(key, 5, 10_000, 11001);
    expect(afterWindow.allowed).toBe(true);
  });

  it('detects English, Hindi, and Hinglish abuse in word-list fallback without false positives', () => {
    expect(isAbusiveByWordList('Great shot by Aarav!')).toBe(false);
    expect(isAbusiveByWordList('Classic cover drive')).toBe(false);
    expect(isAbusiveByWordList('What an asshole bowler')).toBe(true);
    expect(isAbusiveByWordList('tu ek number ka chutiya hai')).toBe(true);
    expect(isAbusiveByWordList('kya bsdk bowling hai')).toBe(true);
    expect(isAbusiveByWordList('behenchod kya drop kiya')).toBe(true);
    expect(isAbusiveByWordList('madarchod')).toBe(true);
  });

  it('falls back to word-list when LLM times out or fails', async () => {
    const slowAi: AiProvider = {
      name: 'mock-slow',
      isEnabled: true,
      async generateText(_prompt, opts) {
        await new Promise((r) => setTimeout(r, (opts?.timeoutMs ?? 50) + 30));
        return null;
      },
    };

    const abusive = await moderateChatText('ye bhosdike kya kar raha hai', slowAi, 20);
    expect(abusive.allowed).toBe(false);
    expect(abusive.method).toBe('wordlist');

    const clean = await moderateChatText('What a sixer!', slowAi, 20);
    expect(clean.allowed).toBe(true);
    expect(clean.method).toBe('wordlist');
  });

  it('uses LLM BLOCK decision when available and escapes HTML output', async () => {
    const blockingAi: AiProvider = {
      name: 'mock-block',
      isEnabled: true,
      async generateText() {
        return 'BLOCK';
      },
    };
    const res = await moderateChatText('subtle harassment', blockingAi, 200);
    expect(res.allowed).toBe(false);
    expect(res.method).toBe('llm');

    expect(escapeHtml('<script>alert("xss")</script>')).toBe(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'
    );
  });
});
