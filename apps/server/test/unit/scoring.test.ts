import { describe, expect, it } from 'vitest';
import {
  computeMatchState,
  computeRequiredRunRate,
  computeRunRate,
  formatOvers,
  getRunBucket,
  isLegalDelivery,
  scorePredictionBucket,
  type BallEvent,
  type MatchMeta,
} from '@krikbuzz/shared';

const BASE_MATCH: MatchMeta = {
  id: 'demo',
  title: 'Test Match',
  teamAName: 'Mumbai Mariners',
  teamAShort: 'MM',
  teamBName: 'Bengaluru Blazers',
  teamBShort: 'BB',
  oversPerInnings: 2,
  status: 'live',
  cycle: 1,
  lastSeq: 0,
  paused: false,
};

function makeBall(overrides: Partial<BallEvent> & { seq: number }): BallEvent {
  return {
    id: `b-${overrides.seq}`,
    matchId: 'demo',
    cycle: 1,
    innings: 1,
    over: 1,
    legalBall: true,
    ballInOver: 1,
    batter: 'Aarav Kulkarni',
    nonStriker: 'Zayan Merchant',
    bowler: 'Raghav Pai',
    runsOffBat: 0,
    extraType: 'none',
    extraRuns: 0,
    isWicket: false,
    wicketKind: null,
    dismissedBatter: null,
    fielder: null,
    commentary: null,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('Pure Scoring Engine Unit Tests', () => {
  it('counts only legal deliveries toward overs and formats overs as X.Y', () => {
    expect(isLegalDelivery('none')).toBe(true);
    expect(isLegalDelivery('bye')).toBe(true);
    expect(isLegalDelivery('legbye')).toBe(true);
    expect(isLegalDelivery('wide')).toBe(false);
    expect(isLegalDelivery('noball')).toBe(false);

    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(14)).toBe('2.2');
  });

  it('computes run rate as runs / legalBalls * 6', () => {
    expect(computeRunRate(0, 0)).toBe(0);
    expect(computeRunRate(12, 6)).toBe(12);
    expect(computeRunRate(15, 10)).toBe(9);
    expect(computeRequiredRunRate(25, 13, 6, 2)).toBe(12);
    expect(computeRequiredRunRate(25, 25, 8, 2)).toBe(0);
  });

  it('does not advance over count on wides and no-balls, and rotates strike accurately', () => {
    const balls: BallEvent[] = [
      makeBall({ seq: 1, over: 1, ballInOver: 1, extraType: 'wide', extraRuns: 1, legalBall: false }),
      makeBall({ seq: 2, over: 1, ballInOver: 1, runsOffBat: 1 }),
      makeBall({ seq: 3, over: 1, ballInOver: 2, batter: 'Zayan Merchant', nonStriker: 'Aarav Kulkarni', extraType: 'noball', extraRuns: 1, runsOffBat: 4, legalBall: false }),
      makeBall({ seq: 4, over: 1, ballInOver: 2, batter: 'Zayan Merchant', nonStriker: 'Aarav Kulkarni', runsOffBat: 2 }),
    ];

    const snap = computeMatchState(BASE_MATCH, balls);
    const inn1 = snap.innings[0];
    expect(inn1.runs).toBe(9);
    expect(inn1.legalBalls).toBe(2);
    expect(inn1.oversText).toBe('0.2');
    expect(inn1.runRate).toBe(27);
    expect(inn1.extras.wides).toBe(1);
    expect(inn1.extras.noballs).toBe(1);
    expect(inn1.batters['Aarav Kulkarni']?.runs).toBe(1);
    expect(inn1.batters['Aarav Kulkarni']?.balls).toBe(1);
    expect(inn1.batters['Zayan Merchant']?.runs).toBe(6);
    expect(inn1.batters['Zayan Merchant']?.balls).toBe(2);
    expect(inn1.striker).toBe('Zayan Merchant');
    expect(snap.openOver).toEqual({
      innings: 1,
      over: 2,
      ballsRemainingToLock: 4,
      locked: false,
    });
  });

  it('handles innings completion by overs, target chase, and prediction bucket scoring', () => {
    const inn1Balls: BallEvent[] = Array.from({ length: 12 }, (_, idx) => {
      const over = Math.floor(idx / 6) + 1;
      const ballInOver = (idx % 6) + 1;
      return makeBall({
        seq: idx + 1,
        innings: 1,
        over,
        ballInOver,
        runsOffBat: idx === 0 ? 4 : 1,
      });
    });

    const inn2Balls: BallEvent[] = [
      makeBall({
        seq: 13,
        innings: 2,
        over: 1,
        ballInOver: 1,
        batter: 'Vivaan Hegde',
        nonStriker: 'Arjun Gowda',
        bowler: 'Vihaan Rao',
        runsOffBat: 6,
      }),
      makeBall({
        seq: 14,
        innings: 2,
        over: 1,
        ballInOver: 2,
        batter: 'Vivaan Hegde',
        nonStriker: 'Arjun Gowda',
        bowler: 'Vihaan Rao',
        runsOffBat: 6,
      }),
      makeBall({
        seq: 15,
        innings: 2,
        over: 1,
        ballInOver: 3,
        batter: 'Vivaan Hegde',
        nonStriker: 'Arjun Gowda',
        bowler: 'Vihaan Rao',
        runsOffBat: 4,
      }),
    ];

    const snap = computeMatchState(BASE_MATCH, [...inn1Balls, ...inn2Balls]);
    expect(snap.innings[0].completed).toBe(true);
    expect(snap.innings[0].runs).toBe(15);
    expect(snap.innings[1].target).toBe(16);
    expect(snap.innings[1].runs).toBe(16);
    expect(snap.innings[1].completed).toBe(true);
    expect(snap.innings[1].endReason).toBe('target_chased');
    expect(snap.matchCompleted).toBe(true);
    expect(snap.resultText).toContain('Bengaluru Blazers won');

    expect(getRunBucket(5)).toBe('0-5');
    expect(getRunBucket(6)).toBe('6-10');
    expect(getRunBucket(10)).toBe('6-10');
    expect(getRunBucket(11)).toBe('11+');

    expect(scorePredictionBucket('0-5', 4)).toBe(10);
    expect(scorePredictionBucket('6-10', 4)).toBe(3);
    expect(scorePredictionBucket('11+', 4)).toBe(0);
    expect(scorePredictionBucket('11+', 14)).toBe(10);
    expect(scorePredictionBucket('6-10', 14)).toBe(3);
    expect(scorePredictionBucket('0-5', 14)).toBe(0);
  });
});
