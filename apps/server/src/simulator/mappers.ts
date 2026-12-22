import type { BallEvent, ExtraType, MatchMeta, WicketKind } from '@krikbuzz/shared';
import type { Ball as PrismaBall, Match as PrismaMatch } from '@prisma/client';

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
