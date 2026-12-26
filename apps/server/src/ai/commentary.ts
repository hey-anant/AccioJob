import {
  DEMO_TEAM_A,
  DEMO_TEAM_B,
  type BallEvent,
} from '@krikbuzz/shared';
import type { AiProvider } from './provider.js';
import type { RealtimeBus } from '../app.js';
import { prisma } from '../db.js';
import { buildTemplateCommentary } from '../simulator.js';

const ALL_SQUAD_NAMES = [
  ...DEMO_TEAM_A.players.map((p) => p.name),
  ...DEMO_TEAM_B.players.map((p) => p.name),
];

export function buildBallCacheKey(ball: BallEvent): string {
  return [
    ball.innings,
    ball.over,
    ball.ballInOver,
    ball.batter,
    ball.bowler,
    ball.runsOffBat,
    ball.extraType,
    ball.extraRuns,
    ball.isWicket ? 1 : 0,
    ball.wicketKind ?? '',
    ball.fielder ?? '',
  ].join('|');
}

export function verifyCommentaryLine(line: string, ball: BallEvent): boolean {
  const cleaned = line.trim();
  if (!cleaned || cleaned.length > 180 || cleaned.includes('\n')) {
    return false;
  }

  // Allowed numbers derived exclusively from this single ball's data
  const allowedNumbers = new Set<string>([
    String(ball.runsOffBat),
    String(ball.extraRuns),
    String(ball.runsOffBat + ball.extraRuns),
    String(ball.over),
    String(Math.max(0, ball.over - 1)),
    String(ball.ballInOver),
  ]);

  const numbersInLine = cleaned.match(/\d+/g) ?? [];
  for (const num of numbersInLine) {
    if (!allowedNumbers.has(num)) {
      return false;
    }
  }

  // Allowed player names from this ball only
  const allowedNames = new Set<string>(
    [
      ball.batter,
      ball.nonStriker,
      ball.bowler,
      ball.fielder,
      ball.dismissedBatter,
    ].filter((n): n is string => Boolean(n))
  );

  const lower = cleaned.toLowerCase();
  for (const playerName of ALL_SQUAD_NAMES) {
    if (allowedNames.has(playerName)) continue;
    const parts = playerName.toLowerCase().split(/\s+/);
    if (
      lower.includes(playerName.toLowerCase()) ||
      parts.some((p) => p.length >= 4 && new RegExp(`\\b${p}\\b`, 'i').test(cleaned))
    ) {
      return false;
    }
  }

  // Claims made in words must match the ball too.
  if (/\bsix(es)?\b/i.test(cleaned) && ball.runsOffBat !== 6) return false;
  if (/\bfour\b/i.test(cleaned) && ball.runsOffBat !== 4) return false;
  if (!ball.isWicket && /\b(wicket|caught|stumped|lbw|run out|clean bowled)\b/i.test(cleaned)) {
    return false;
  }

  // Must reference batter or bowler so it is grounded in the ball
  const batterLast = ball.batter.split(' ').pop()?.toLowerCase() ?? '';
  const bowlerLast = ball.bowler.split(' ').pop()?.toLowerCase() ?? '';
  if (!lower.includes(batterLast) && !lower.includes(bowlerLast)) {
    return false;
  }

  return true;
}

export class CommentaryService {
  private cache = new Map<string, string>();
  private queue: BallEvent[] = [];
  private batchTimer: NodeJS.Timeout | null = null;
  private processing = false;

  constructor(
    private readonly ai: AiProvider,
    private readonly bus: RealtimeBus
  ) {}

  enqueue(ball: BallEvent): void {
    const key = buildBallCacheKey(ball);
    const cached = this.cache.get(key);
    if (cached) {
      void this.publishCommentary(ball, cached);
      return;
    }

    if (!this.ai.isEnabled) {
      const template = buildTemplateCommentary(ball);
            void this.publishCommentary(ball, template);
      return;
    }

    this.queue.push(ball);
    if (this.queue.length >= 4) {
      if (this.batchTimer) {
        clearTimeout(this.batchTimer);
        this.batchTimer = null;
      }
      void this.flushBatch();
    } else if (!this.batchTimer) {
      this.batchTimer = setTimeout(() => {
        this.batchTimer = null;
        void this.flushBatch();
      }, 350);
    }
  }

  stop(): void {
    if (this.batchTimer) {
      clearTimeout(this.batchTimer);
      this.batchTimer = null;
    }
    this.queue = [];
  }

  private async flushBatch(): Promise<void> {
    if (this.processing || this.queue.length === 0) return;
    this.processing = true;
    const batch = this.queue.splice(0, 5);

    try {
      const promptItems = batch.map((b, idx) => ({
        idx,
        overBall: `${b.over - 1}.${b.ballInOver}`,
        batter: b.batter,
        bowler: b.bowler,
        runsOffBat: b.runsOffBat,
        extraType: b.extraType,
        extraRuns: b.extraRuns,
        isWicket: b.isWicket,
        wicketKind: b.wicketKind,
        fielder: b.fielder,
      }));

      const prompt = [
        'Write ONE concise, exciting cricket commentary line per delivery below.',
        'Use ONLY the player names and numbers in each delivery object. Do NOT invent scores, partnerships, or other players.',
        'Return ONLY a JSON array of strings in the exact same order.',
        JSON.stringify(promptItems),
      ].join('\n');

      const raw = await this.ai.generateText(prompt, { timeoutMs: 2500, maxTokens: 320 });
      let lines: string[] = [];
      if (raw) {
        const match = raw.match(/\[[\s\S]*\]/);
        if (match) {
          try {
            const parsed = JSON.parse(match[0]) as unknown;
            if (Array.isArray(parsed)) {
              lines = parsed.map((x) => (typeof x === 'string' ? x : ''));
            }
          } catch {
            lines = [];
          }
        }
      }

      for (let i = 0; i < batch.length; i++) {
        const ball = batch[i]!;
        const candidate = lines[i] ?? '';
        const finalLine = verifyCommentaryLine(candidate, ball)
          ? candidate.trim()
          : buildTemplateCommentary(ball);
        this.cache.set(buildBallCacheKey(ball), finalLine);
        if (this.cache.size > 5000) this.cache.delete(this.cache.keys().next().value!);
        await this.publishCommentary(ball, finalLine);
      }
    } finally {
      this.processing = false;
      if (this.queue.length > 0) {
        void this.flushBatch();
      }
    }
  }

  private async publishCommentary(ball: BallEvent, commentary: string): Promise<void> {
    try {
      await prisma.ball.update({
        where: {
          matchId_seq: {
            matchId: ball.matchId,
            seq: ball.seq,
          },
        },
        data: { commentary },
      });
    } catch {
      // Non-fatal if ball/match no longer exists during test teardown
    }

    this.bus.publish({
      matchId: ball.matchId,
      payload: JSON.stringify({
        type: 'commentary',
        matchId: ball.matchId,
        ballSeq: ball.seq,
        cycle: ball.cycle,
        commentary,
      }),
    });
  }
}
