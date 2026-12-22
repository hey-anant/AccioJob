import type { BallEvent, ExtraType, PredictionBucket } from './index.js';

const BUCKET_ORDER: PredictionBucket[] = ['0-5', '6-10', '11+'];

/** Returns true when a delivery counts toward the 6-ball over. */
export function isLegalDelivery(extraType: ExtraType): boolean {
  return extraType !== 'wide' && extraType !== 'noball';
}

/** Formats total legal balls as cricket overs (e.g. 14 -> "2.2"). */
export function formatOvers(legalBalls: number): string {
  const safe = Math.max(0, Math.floor(legalBalls));
  return `${Math.floor(safe / 6)}.${safe % 6}`;
}

/** Computes runs per over using legal balls only. */
export function computeRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs / legalBalls) * 6).toFixed(2));
}

/** Computes required runs per over during a 2nd innings chase. */
export function computeRequiredRunRate(
  target: number,
  runs: number,
  legalBalls: number,
  oversPerInnings: number
): number | null {
  const remainingRuns = target - runs;
  if (remainingRuns <= 0) return 0;
  const remainingBalls = oversPerInnings * 6 - legalBalls;
  if (remainingBalls <= 0) return null;
  return Number(((remainingRuns / remainingBalls) * 6).toFixed(2));
}

/** Maps an over's total runs (including extras) to a prediction bucket. */
export function getRunBucket(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/** Awards 10 pts for an exact bucket, 3 for adjacent, 0 otherwise. */
export function scorePredictionBucket(
  predicted: PredictionBucket,
  actualRuns: number
): number {
  const actual = getRunBucket(actualRuns);
  const pIdx = BUCKET_ORDER.indexOf(predicted);
  const aIdx = BUCKET_ORDER.indexOf(actual);
  if (pIdx === -1 || aIdx === -1) return 0;
  if (pIdx === aIdx) return 10;
  if (Math.abs(pIdx - aIdx) === 1) return 3;
  return 0;
}

/** Returns true if striker and non-striker swap ends after this ball. */
export function didStrikeRotate(ball: {
  runsOffBat: number;
  extraType: ExtraType;
  extraRuns: number;
  legalBall: boolean;
  ballInOver: number;
}): boolean {
  let runningRuns = 0;
  if (ball.extraType === 'none') {
    runningRuns = ball.runsOffBat;
  } else if (ball.extraType === 'wide') {
    runningRuns = Math.max(0, ball.extraRuns - 1);
  } else if (ball.extraType === 'noball') {
    runningRuns = ball.runsOffBat + Math.max(0, ball.extraRuns - 1);
  } else {
    runningRuns = ball.extraRuns;
  }
  const oddRunSwap = runningRuns % 2 === 1;
  const endOfOverSwap = ball.legalBall && ball.ballInOver === 6;
  return oddRunSwap !== endOfOverSwap;
}

export function formatDismissal(ball: BallEvent): string {
  switch (ball.wicketKind) {
    case 'bowled':
      return `b ${ball.bowler}`;
    case 'lbw':
      return `lbw b ${ball.bowler}`;
    case 'caught':
      return ball.fielder && ball.fielder !== ball.bowler
        ? `c ${ball.fielder} b ${ball.bowler}`
        : `c & b ${ball.bowler}`;
    case 'stumped':
      return `st ${ball.fielder ?? 'wk'} b ${ball.bowler}`;
    case 'runout':
      return `run out (${ball.fielder ?? 'field'})`;
    default:
      return `out b ${ball.bowler}`;
  }
}
