import {
  computeMatchState,
  scorePredictionBucket,
  type PredictionBucket,
} from '@krikbuzz/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createAuthHooks } from '../auth.js';
import type { AppConfig } from '../config.js';
import { prisma } from '../db.js';
import { toBallEvent, toMatchMeta } from '../simulator.js';

const predictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

export interface LeaderboardEntry {
  userId: string;
  name: string;
  points: number;
  correctCount: number;
  totalPredicted: number;
}

export async function getMatchLeaderboard(
  matchId: string,
  cycle: number
): Promise<LeaderboardEntry[]> {
  const rows = await prisma.prediction.findMany({
    where: {
      matchId,
      cycle,
      voided: false,
    },
    include: {
      user: { select: { id: true, name: true } },
    },
  });

  const byUser = new Map<string, LeaderboardEntry>();
  for (const r of rows) {
    let entry = byUser.get(r.userId);
    if (!entry) {
      entry = {
        userId: r.userId,
        name: r.user.name,
        points: 0,
        correctCount: 0,
        totalPredicted: 0,
      };
      byUser.set(r.userId, entry);
    }
    if (r.points !== null) {
      entry.points += r.points;
      entry.totalPredicted += 1;
      if (r.points === 10) entry.correctCount += 1;
    }
  }

  return Array.from(byUser.values()).sort(
    (a, b) =>
      b.points - a.points ||
      b.correctCount - a.correctCount ||
      a.name.localeCompare(b.name)
  );
}

export async function scoreOverPredictions(params: {
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  actualRuns: number;
  inningsEnded: boolean;
  oversPerInnings: number;
}): Promise<void> {
  const { tx, matchId, cycle, innings, over, actualRuns, inningsEnded, oversPerInnings } =
    params;

  const preds = await tx.prediction.findMany({
    where: {
      matchId,
      cycle,
      innings,
      over,
      points: null,
      voided: false,
    },
  });

  for (const p of preds) {
    const pts = scorePredictionBucket(p.bucket as PredictionBucket, actualRuns);
    await tx.prediction.update({
      where: { id: p.id },
      data: { points: pts },
    });
  }

  // If innings ended early, void any predictions for overs never bowled
  if (inningsEnded && over < oversPerInnings) {
    await tx.prediction.updateMany({
      where: {
        matchId,
        cycle,
        innings,
        over: { gt: over },
        voided: false,
      },
      data: {
        voided: true,
        points: null,
      },
    });
  }
}

export async function registerPredictionRoutes(
  app: FastifyInstance,
  config: AppConfig
) {
  const { requireAuth } = createAuthHooks(config);

  app.get('/api/matches/:id/leaderboard', async (request, reply) => {
    const { id } = request.params as { id: string };
    const match = await prisma.match.findUnique({ where: { id } });
    if (!match) {
      return reply.code(404).send({ error: 'Match not found' });
    }

    const leaderboard = await getMatchLeaderboard(id, match.cycle);
    return reply.code(200).send({
      cycle: match.cycle,
      leaderboard,
    });
  });

  app.post(
    '/api/matches/:id/predictions',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = predictionSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'Invalid prediction payload',
          details: parsed.error.flatten().fieldErrors,
        });
      }

      const { innings, over, bucket } = parsed.data;
      const userId = request.authUser!.id;

      try {
        const result = await prisma.$transaction(async (tx) => {
          // Shared lock: fans don't queue behind each other, but the simulator's
          // FOR UPDATE still excludes them, so late predictions cannot slip in.
          await tx.$queryRaw`SELECT id FROM matches WHERE id = ${id} FOR SHARE`;
          const match = await tx.match.findUnique({ where: { id } });
          if (!match) {
            return { status: 404 as const, error: 'Match not found' };
          }

          if (over > match.oversPerInnings) {
            return {
              status: 400 as const,
              error: `Over must be between 1 and ${match.oversPerInnings}`,
            };
          }

          const cycleBalls = await tx.ball.findMany({
            where: { matchId: id, cycle: match.cycle },
            orderBy: { seq: 'asc' },
          });

          // Explicit lock check: any delivery (including wide or no-ball) locks that over
          const alreadyStarted = cycleBalls.some(
            (b) => b.innings === innings && b.over === over
          );
          if (alreadyStarted) {
            return {
              status: 400 as const,
              error: `Innings ${innings} Over ${over} has already started and is locked`,
            };
          }

          const state = computeMatchState(
            toMatchMeta(match),
            cycleBalls.map(toBallEvent)
          );

          if (state.matchCompleted) {
            return {
              status: 400 as const,
              error: 'Current match cycle is completed',
            };
          }

          if (
            state.openOver.locked ||
            state.openOver.innings !== innings ||
            state.openOver.over !== over
          ) {
            return {
              status: 400 as const,
              error: `Only Innings ${state.openOver.innings} Over ${state.openOver.over} is open for prediction right now`,
            };
          }

          const existing = await tx.prediction.findUnique({
            where: {
              matchId_cycle_userId_innings_over: {
                matchId: id,
                cycle: match.cycle,
                userId,
                innings,
                over,
              },
            },
          });

          if (existing) {
            return {
              status: 409 as const,
              error: 'You already predicted this over',
            };
          }

          const created = await tx.prediction.create({
            data: {
              matchId: id,
              cycle: match.cycle,
              userId,
              innings,
              over,
              bucket,
              points: null,
              voided: false,
            },
          });

          return { status: 201 as const, prediction: created };
        });

        if (result.status !== 201) {
          return reply.code(result.status).send({ error: result.error });
        }

        return reply.code(201).send({ prediction: result.prediction });
      } catch (err: unknown) {
        if (
          typeof err === 'object' &&
          err !== null &&
          'code' in err &&
          (err as { code?: string }).code === 'P2002'
        ) {
          return reply.code(409).send({ error: 'You already predicted this over' });
        }
        throw err;
      }
    }
  );
}
