import { EventEmitter } from 'node:events';
import {
  DEMO_TEAM_A,
  DEMO_TEAM_B,
  computeMatchState,
  isLegalDelivery,
  stepMatchState,
  type BallEvent,
  type ExtraType,
  type MatchMeta,
  type MatchSnapshot,
  type WicketKind,
} from '@krikbuzz/shared';
import type { Ball as PrismaBall, Match as PrismaMatch } from '@prisma/client';
import { Client } from 'pg';
import type { AppConfig } from './config.js';
import { prisma } from './db.js';

const SIMULATOR_LOCK_KEY = 74291034;
const TICK_INTERVAL_MS = 2500;
const LOCK_RETRY_MS = 5000;

export function toBallEvent(row: PrismaBall): BallEvent {
  return {
    id: row.id,
    matchId: row.matchId,
    seq: row.seq,
    cycle: row.cycle,
    innings: row.innings,
    over: row.over,
    legalBall: row.legalBall,
    ballInOver: row.ballInOver,
    batter: row.batter,
    nonStriker: row.nonStriker,
    bowler: row.bowler,
    runsOffBat: row.runsOffBat,
    extraType: row.extraType as ExtraType,
    extraRuns: row.extraRuns,
    isWicket: row.isWicket,
    wicketKind: (row.wicketKind as WicketKind) ?? null,
    dismissedBatter: row.dismissedBatter ?? null,
    fielder: row.fielder ?? null,
    commentary: row.commentary ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toMatchMeta(row: PrismaMatch): MatchMeta {
  return {
    id: row.id,
    title: row.title,
    teamAName: row.teamAName,
    teamAShort: row.teamAShort,
    teamBName: row.teamBName,
    teamBShort: row.teamBShort,
    oversPerInnings: row.oversPerInnings,
    status: row.status,
    cycle: row.cycle,
    lastSeq: row.lastSeq,
    paused: row.paused,
  };
}

export function buildTemplateCommentary(ball: {
  over: number;
  ballInOver: number;
  batter: string;
  bowler: string;
  runsOffBat: number;
  extraType: ExtraType;
  extraRuns: number;
  isWicket: boolean;
  wicketKind: WicketKind;
  fielder: string | null;
}): string {
  const prefix = `${ball.over - 1}.${ball.ballInOver}`;
  if (ball.isWicket) {
    if (ball.wicketKind === 'bowled') {
      return `${prefix} WICKET! ${ball.bowler} cleans up ${ball.batter}!`;
    }
    if (ball.wicketKind === 'lbw') {
      return `${prefix} OUT! ${ball.bowler} traps ${ball.batter} plumb in front!`;
    }
    if (ball.wicketKind === 'runout') {
      return `${prefix} RUN OUT! Sharp work by ${ball.fielder ?? 'the fielder'} sends ${ball.batter} back.`;
    }
    if (ball.wicketKind === 'stumped') {
      return `${prefix} STUMPED! ${ball.fielder ?? 'Keeper'} whips the bails off against ${ball.batter}.`;
    }
    return `${prefix} WICKET! ${ball.batter} is caught by ${ball.fielder ?? 'the fielder'} off ${ball.bowler}.`;
  }
  if (ball.extraType === 'wide') {
    return `${prefix} Wide ball from ${ball.bowler}, ${ball.extraRuns} extra run${ball.extraRuns > 1 ? 's' : ''}.`;
  }
  if (ball.extraType === 'noball') {
    return `${prefix} No-ball by ${ball.bowler}! ${ball.runsOffBat > 0 ? `${ball.batter} scores ${ball.runsOffBat} off the bat.` : 'Free hit coming up.'}`;
  }
  if (ball.extraType === 'bye' || ball.extraType === 'legbye') {
    const label = ball.extraType === 'bye' ? 'bye' : 'leg bye';
    return `${prefix} ${ball.extraRuns} ${label}${ball.extraRuns > 1 ? 's' : ''} taken off ${ball.bowler}.`;
  }
  if (ball.runsOffBat === 6) {
    return `${prefix} SIX! ${ball.batter} launches ${ball.bowler} high over the floodlights!`;
  }
  if (ball.runsOffBat === 4) {
    return `${prefix} FOUR! ${ball.batter} threads the gap off ${ball.bowler}.`;
  }
  if (ball.runsOffBat === 0) {
    return `${prefix} Dot ball, ${ball.bowler} keeps ${ball.batter} quiet.`;
  }
  return `${prefix} ${ball.batter} takes ${ball.runsOffBat} run${ball.runsOffBat > 1 ? 's' : ''} off ${ball.bowler}.`;
}

interface GeneratedDelivery {
  innings: number;
  over: number;
  legalBall: boolean;
  ballInOver: number;
  batter: string;
  nonStriker: string;
  bowler: string;
  runsOffBat: number;
  extraType: ExtraType;
  extraRuns: number;
  isWicket: boolean;
  wicketKind: WicketKind;
  dismissedBatter: string | null;
  fielder: string | null;
  commentary: string;
}

function pickRandom<T>(items: T[], rng: () => number): T {
  return items[Math.floor(rng() * items.length)]!;
}

export function generateNextDelivery(
  state: MatchSnapshot,
  rng: () => number = Math.random
): GeneratedDelivery {
  const inningsNum = state.currentInnings;
  const inn = state.innings[inningsNum - 1]!;
  const battingRoster = inningsNum === 1 ? DEMO_TEAM_A : DEMO_TEAM_B;
  const bowlingRoster = inningsNum === 1 ? DEMO_TEAM_B : DEMO_TEAM_A;

  const lastOver = inn.overSummaries[inn.overSummaries.length - 1];
  const currentOver =
    lastOver && !lastOver.completed ? lastOver.over : (lastOver?.over ?? 0) + 1;
  const legalSoFarInOver =
    lastOver && !lastOver.completed ? lastOver.legalBalls : 0;

  // Bowler selection: rotate bowlers so nobody bowls consecutive overs
  let bowler = inn.currentBowler;
  if (!lastOver || lastOver.completed || !bowler) {
    const prevOverBowler =
      lastOver && lastOver.balls.length > 0
        ? lastOver.balls[lastOver.balls.length - 1]!.bowler
        : null;
    const maxOversPerBowler = Math.max(1, Math.ceil(state.match.oversPerInnings / 2));
    const candidates = bowlingRoster.players
      .slice(6)
      .map((p) => p.name)
      .filter((name) => {
        if (name === prevOverBowler) return false;
        const stats = inn.bowlers[name];
        const oversBowled = stats ? Math.floor(stats.legalBalls / 6) : 0;
        return oversBowled < maxOversPerBowler;
      });
    const pool = candidates.length > 0 ? candidates : bowlingRoster.players.slice(6).map((p) => p.name);
    bowler = pool[(currentOver - 1) % pool.length] ?? bowlingRoster.players[6]!.name;
  }

  const striker = inn.striker ?? battingRoster.players[0]!.name;
  const nonStriker = inn.nonStriker ?? battingRoster.players[1]!.name;

  // Outcome roll
  const r = rng();
  let runsOffBat = 0;
  let extraType: ExtraType = 'none';
  let extraRuns = 0;
  let isWicket = false;
  let wicketKind: WicketKind = null;
  let dismissedBatter: string | null = null;
  let fielder: string | null = null;

  if (r < 0.05) {
    // Wide
    extraType = 'wide';
    extraRuns = rng() < 0.15 ? 2 : 1;
  } else if (r < 0.075) {
    // No-ball
    extraType = 'noball';
    extraRuns = 1;
    const nbBat = rng();
    if (nbBat < 0.2) runsOffBat = 4;
    else if (nbBat < 0.5) runsOffBat = 1;
  } else if (r < 0.095) {
    // Bye or legbye
    extraType = rng() < 0.4 ? 'bye' : 'legbye';
    extraRuns = rng() < 0.2 ? 2 : 1;
  } else if (r < 0.16) {
    // Wicket
    isWicket = true;
    const kinds: WicketKind[] = ['caught', 'caught', 'bowled', 'lbw', 'runout', 'stumped'];
    wicketKind = pickRandom(kinds, rng);
    dismissedBatter = striker;
    if (wicketKind === 'caught' || wicketKind === 'runout') {
      fielder = pickRandom(bowlingRoster.players, rng).name;
    } else if (wicketKind === 'stumped') {
      fielder = bowlingRoster.players[1]!.name;
    }
  } else if (r < 0.42) {
    runsOffBat = 0;
  } else if (r < 0.72) {
    runsOffBat = 1;
  } else if (r < 0.84) {
    runsOffBat = 2;
  } else if (r < 0.86) {
    runsOffBat = 3;
  } else if (r < 0.95) {
    runsOffBat = 4;
  } else {
    runsOffBat = 6;
  }

  const legalBall = isLegalDelivery(extraType);
  const ballInOver = legalBall ? legalSoFarInOver + 1 : Math.max(1, legalSoFarInOver + 1);

  const deliveryBase = {
    innings: inningsNum,
    over: currentOver,
    legalBall,
    ballInOver,
    batter: striker,
    nonStriker,
    bowler,
    runsOffBat,
    extraType,
    extraRuns,
    isWicket,
    wicketKind,
    dismissedBatter,
    fielder,
  };

  return {
    ...deliveryBase,
    commentary: buildTemplateCommentary(deliveryBase),
  };
}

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
      this.lockRetryTimer = setTimeout(() => {
        void this.tryAcquireAndLoop();
      }, LOCK_RETRY_MS);
    }
  }

  private scheduleTick(): void {
    if (!this.running || !this.hasLock) return;
    this.tickTimer = setTimeout(() => {
      void this.runTick();
    }, TICK_INTERVAL_MS);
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
      if (this.running && this.hasLock) {
        this.scheduleTick();
      }
    }
  }

  async stepBall(matchId: string): Promise<StepBallResult> {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM matches WHERE id = ${matchId} FOR UPDATE`;
      const matchRow = await tx.match.findUnique({ where: { id: matchId } });
      if (!matchRow) {
        throw new Error(`Match not found: ${matchId}`);
      }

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
          innings: delivery.innings,
          over: delivery.over,
          legalBall: delivery.legalBall,
          ballInOver: delivery.ballInOver,
          batter: delivery.batter,
          nonStriker: delivery.nonStriker,
          bowler: delivery.bowler,
          runsOffBat: delivery.runsOffBat,
          extraType: delivery.extraType,
          extraRuns: delivery.extraRuns,
          isWicket: delivery.isWicket,
          wicketKind: delivery.wicketKind,
          dismissedBatter: delivery.dismissedBatter,
          fielder: delivery.fielder,
          commentary: delivery.commentary,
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
          ? {
              innings: ballEvent.innings,
              over: ballEvent.over,
              runs: overSummary.runs,
            }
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

      return {
        ball: ballEvent,
        state,
        cycleReset,
        overCompleted,
        inningsEnded,
      };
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
      if (!matchRow) {
        throw new Error(`Match not found: ${matchId}`);
      }
      const updated = await tx.match.update({
        where: { id: matchId },
        data: {
          cycle: matchRow.cycle + 1,
          paused: false,
          status: 'live',
        },
      });
      const state = computeMatchState(toMatchMeta(updated), []);
      return { match: updated, state };
    });
  }
}
