import { EventEmitter } from 'node:events';
import { computeMatchState, stepMatchState, type BallEvent, type MatchSnapshot } from '@krikbuzz/shared';
import type { Match as PrismaMatch } from '@prisma/client';
import { Client } from 'pg';
import type { AppConfig } from './config.js';
import { prisma } from './db.js';
import { generateNextDelivery } from './simulator/deliveryGenerator.js';
import { toBallEvent, toMatchMeta } from './simulator/mappers.js';

export { buildTemplateCommentary } from './simulator/commentaryTemplate.js';
export { generateNextDelivery } from './simulator/deliveryGenerator.js';
export { toBallEvent, toMatchMeta } from './simulator/mappers.js';

const SIMULATOR_LOCK_KEY = 74291034;
const TICK_INTERVAL_MS = 2500;
const LOCK_RETRY_MS = 5000;

export interface StepBallResult {
  ball: BallEvent;
  state: MatchSnapshot;
  cycleReset: boolean;
  overCompleted: { innings: number; over: number; runs: number } | null;
  inningsEnded: 1 | 2 | null;
}

export type OverScoredCallback = (params: {
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  actualRuns: number;
  inningsEnded: boolean;
  oversPerInnings: number;
}) => Promise<void>;

export class SimulatorService extends EventEmitter {
  private pgClient: Client | null = null;
  private hasLock = false;
  private tickTimer: NodeJS.Timeout | null = null;
  private lockRetryTimer: NodeJS.Timeout | null = null;
  private running = false;
  private onOverScored?: OverScoredCallback;

  constructor(private readonly config: AppConfig) {
    super();
  }

  setOnOverScored(cb: OverScoredCallback) {
    this.onOverScored = cb;
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    await this.tryAcquireAndLoop();
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.tickTimer) {
      clearTimeout(this.tickTimer);
      this.tickTimer = null;
    }
    if (this.lockRetryTimer) {
      clearTimeout(this.lockRetryTimer);
      this.lockRetryTimer = null;
    }
    if (this.pgClient) {
      try {
        if (this.hasLock) {
          await this.pgClient.query('SELECT pg_advisory_unlock($1)', [SIMULATOR_LOCK_KEY]);
        }
        await this.pgClient.end();
      } catch {
        // Ignore cleanup errors on shutdown
      }
      this.pgClient = null;
      this.hasLock = false;
    }
  }

  private async tryAcquireAndLoop(): Promise<void> {
    if (!this.running) return;
    try {
      if (!this.pgClient) {
        this.pgClient = new Client({ connectionString: this.config.databaseUrl });
        this.pgClient.on('error', () => {
          this.hasLock = false;
          this.pgClient = null;
        });
        await this.pgClient.connect();
      }
      const res = await this.pgClient.query<{ acquired: boolean }>(
        'SELECT pg_try_advisory_lock($1) AS acquired',
        [SIMULATOR_LOCK_KEY]
      );
      this.hasLock = Boolean(res.rows[0]?.acquired);
    } catch {
      this.hasLock = false;
      this.pgClient = null;
    }

    if (this.hasLock) {
      this.scheduleTick();
    } else if (this.running) {
      this.lockRetryTimer = setTimeout(() => void this.tryAcquireAndLoop(), LOCK_RETRY_MS);
    }
  }

  private scheduleTick(): void {
    if (!this.running || !this.hasLock) return;
    this.tickTimer = setTimeout(() => void this.runTick(), TICK_INTERVAL_MS);
  }

  private async runTick(): Promise<void> {
    if (!this.running || !this.hasLock) return;
    try {
      const match = await prisma.match.findUnique({ where: { id: 'demo' } });
      if (match && !match.paused) {
        const result = await this.stepBall('demo');
        this.emit('ball', result);
      }
    } catch (err) {
      console.error('[Simulator] tick error:', err);
    } finally {
      if (this.running && this.hasLock) this.scheduleTick();
    }
  }

  async stepBall(matchId: string): Promise<StepBallResult> {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM matches WHERE id = ${matchId} FOR UPDATE`;
      const matchRow = await tx.match.findUnique({ where: { id: matchId } });
      if (!matchRow) throw new Error(`Match not found: ${matchId}`);

      let currentCycle = matchRow.cycle;
      const existingBalls = await tx.ball.findMany({
        where: { matchId, cycle: currentCycle },
        orderBy: { seq: 'asc' },
      });

      let meta = toMatchMeta(matchRow);
      let state = computeMatchState(meta, existingBalls.map(toBallEvent));
      let cycleReset = false;

      if (state.matchCompleted) {
        currentCycle += 1;
        cycleReset = true;
        meta = { ...meta, cycle: currentCycle, status: 'live' };
        state = computeMatchState(meta, []);
      }

      const delivery = generateNextDelivery(state);
      const nextSeq = matchRow.lastSeq + 1;

      const created = await tx.ball.create({
        data: {
          matchId,
          seq: nextSeq,
          cycle: currentCycle,
          ...delivery,
        },
      });

      await tx.match.update({
        where: { id: matchId },
        data: {
          lastSeq: nextSeq,
          cycle: currentCycle,
          status: matchRow.paused ? 'paused' : 'live',
        },
      });

      const ballEvent = toBallEvent(created);
      state = stepMatchState(state, ballEvent);

      const inn = state.innings[ballEvent.innings - 1]!;
      const overSummary = inn.overSummaries.find((o) => o.over === ballEvent.over);
      const inningsEnded = inn.completed ? (ballEvent.innings as 1 | 2) : null;
      const overCompleted =
        overSummary && overSummary.completed
          ? { innings: ballEvent.innings, over: ballEvent.over, runs: overSummary.runs }
          : null;

      if ((overCompleted || inningsEnded) && this.onOverScored && overSummary) {
        await this.onOverScored({
          tx,
          matchId,
          cycle: currentCycle,
          innings: ballEvent.innings,
          over: ballEvent.over,
          actualRuns: overSummary.runs,
          inningsEnded: Boolean(inningsEnded),
          oversPerInnings: matchRow.oversPerInnings,
        });
      }

      return { ball: ballEvent, state, cycleReset, overCompleted, inningsEnded };
    });
  }

  async pauseMatch(matchId: string): Promise<PrismaMatch> {
    return prisma.match.update({
      where: { id: matchId },
      data: { paused: true, status: 'paused' },
    });
  }

  async resumeMatch(matchId: string): Promise<PrismaMatch> {
    return prisma.match.update({
      where: { id: matchId },
      data: { paused: false, status: 'live' },
    });
  }

  async restartMatch(matchId: string): Promise<{ match: PrismaMatch; state: MatchSnapshot }> {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM matches WHERE id = ${matchId} FOR UPDATE`;
      const matchRow = await tx.match.findUnique({ where: { id: matchId } });
      if (!matchRow) throw new Error(`Match not found: ${matchId}`);

      const updated = await tx.match.update({
        where: { id: matchId },
        data: { cycle: matchRow.cycle + 1, paused: false, status: 'live' },
      });
      return { match: updated, state: computeMatchState(toMatchMeta(updated), []) };
    });
  }
}
