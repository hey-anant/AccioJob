import type {
  BallEvent,
  ExtraType,
  OpenOverInfo,
  PredictionBucket,
  WicketKind,
} from './index.js';
import { DEMO_TEAM_A, DEMO_TEAM_B } from './rosters.js';

export interface MatchMeta {
  id: string;
  title: string;
  teamAName: string;
  teamAShort: string;
  teamBName: string;
  teamBShort: string;
  oversPerInnings: number;
  status: string;
  cycle: number;
  lastSeq: number;
  paused: boolean;
}

export interface BatterStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
  dismissalText: string | null;
}

export interface BowlerStats {
  name: string;
  legalBalls: number;
  oversText: string;
  runsConceded: number;
  wickets: number;
  dots: number;
}

export interface OverSummary {
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  completed: boolean;
  balls: BallEvent[];
}

export interface LastWicketInfo {
  batter: string;
  runs: number;
  balls: number;
  over: number;
  ballInOver: number;
  wicketKind: WicketKind;
  bowler: string;
  fielder: string | null;
  teamRuns: number;
  teamWickets: number;
}

export interface PartnershipInfo {
  runs: number;
  balls: number;
  batter1: string;
  batter2: string;
}

export interface InningsSnapshot {
  inningsNumber: 1 | 2;
  battingTeamName: string;
  battingTeamShort: string;
  bowlingTeamName: string;
  bowlingTeamShort: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  oversText: string;
  runRate: number;
  extras: {
    total: number;
    wides: number;
    noballs: number;
    byes: number;
    legbyes: number;
  };
  completed: boolean;
  endReason: 'overs' | 'all_out' | 'target_chased' | null;
  target: number | null;
  requiredRunRate: number | null;
  requiredRuns: number | null;
  ballsRemaining: number | null;
  striker: string | null;
  nonStriker: string | null;
  currentBowler: string | null;
  batters: Record<string, BatterStats>;
  batterOrder: string[];
  bowlers: Record<string, BowlerStats>;
  bowlerOrder: string[];
  partnership: PartnershipInfo | null;
  lastWicket: LastWicketInfo | null;
  overSummaries: OverSummary[];
}

export interface MatchSnapshot {
  match: MatchMeta;
  currentInnings: 1 | 2;
  innings: [InningsSnapshot, InningsSnapshot];
  currentOverRail: {
    innings: 1 | 2;
    over: number;
    balls: BallEvent[];
    legalCount: number;
  };
  openOver: OpenOverInfo;
  matchCompleted: boolean;
  resultText: string | null;
}

export function isLegalDelivery(extraType: ExtraType): boolean {
  return extraType !== 'wide' && extraType !== 'noball';
}

export function formatOvers(legalBalls: number): string {
  const safe = Math.max(0, Math.floor(legalBalls));
  const overs = Math.floor(safe / 6);
  const balls = safe % 6;
  return `${overs}.${balls}`;
}

export function computeRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs / legalBalls) * 6).toFixed(2));
}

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

export function getRunBucket(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

const BUCKET_ORDER: PredictionBucket[] = ['0-5', '6-10', '11+'];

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

function createEmptyInnings(
  inningsNumber: 1 | 2,
  battingTeamName: string,
  battingTeamShort: string,
  bowlingTeamName: string,
  bowlingTeamShort: string,
  oversPerInnings: number
): InningsSnapshot {
  return {
    inningsNumber,
    battingTeamName,
    battingTeamShort,
    bowlingTeamName,
    bowlingTeamShort,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    oversText: '0.0',
    runRate: 0,
    extras: {
      total: 0,
      wides: 0,
      noballs: 0,
      byes: 0,
      legbyes: 0,
    },
    completed: false,
    endReason: null,
    target: null,
    requiredRunRate: null,
    requiredRuns: null,
    ballsRemaining: oversPerInnings * 6,
    striker: null,
    nonStriker: null,
    currentBowler: null,
    batters: {},
    batterOrder: [],
    bowlers: {},
    bowlerOrder: [],
    partnership: null,
    lastWicket: null,
    overSummaries: [],
  };
}

function ensureBatter(inn: InningsSnapshot, name: string): BatterStats {
  if (!inn.batters[name]) {
    inn.batters[name] = {
      name,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      out: false,
      dismissalText: null,
    };
    inn.batterOrder.push(name);
  }
  return inn.batters[name];
}

function ensureBowler(inn: InningsSnapshot, name: string): BowlerStats {
  if (!inn.bowlers[name]) {
    inn.bowlers[name] = {
      name,
      legalBalls: 0,
      oversText: '0.0',
      runsConceded: 0,
      wickets: 0,
      dots: 0,
    };
    inn.bowlerOrder.push(name);
  }
  return inn.bowlers[name];
}

function formatDismissal(ball: BallEvent): string {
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

export function createInitialMatchState(match: MatchMeta): MatchSnapshot {
  const inn1 = createEmptyInnings(
    1,
    match.teamAName,
    match.teamAShort,
    match.teamBName,
    match.teamBShort,
    match.oversPerInnings
  );
  inn1.striker = DEMO_TEAM_A.players[0]?.name ?? null;
  inn1.nonStriker = DEMO_TEAM_A.players[1]?.name ?? null;

  const inn2 = createEmptyInnings(
    2,
    match.teamBName,
    match.teamBShort,
    match.teamAName,
    match.teamAShort,
    match.oversPerInnings
  );
  inn2.striker = DEMO_TEAM_B.players[0]?.name ?? null;
  inn2.nonStriker = DEMO_TEAM_B.players[1]?.name ?? null;

  return {
    match: { ...match },
    currentInnings: 1,
    innings: [inn1, inn2],
    currentOverRail: {
      innings: 1,
      over: 1,
      balls: [],
      legalCount: 0,
    },
    openOver: {
      innings: 1,
      over: 1,
      ballsRemainingToLock: 0,
      locked: false,
    },
    matchCompleted: false,
    resultText: null,
  };
}

export function stepMatchState(
  prev: MatchSnapshot,
  ball: BallEvent
): MatchSnapshot {
  const innIdx = ball.innings === 2 ? 1 : 0;
  const inn = prev.innings[innIdx];
  const oversPerInnings = prev.match.oversPerInnings;

  const totalBallRuns = ball.runsOffBat + ball.extraRuns;
  const legal = isLegalDelivery(ball.extraType);

  inn.runs += totalBallRuns;
  if (legal) {
    inn.legalBalls += 1;
  }
  inn.oversText = formatOvers(inn.legalBalls);
  inn.runRate = computeRunRate(inn.runs, inn.legalBalls);
  inn.ballsRemaining = Math.max(0, oversPerInnings * 6 - inn.legalBalls);

  // Extras tracking
  if (ball.extraRuns > 0) {
    inn.extras.total += ball.extraRuns;
    if (ball.extraType === 'wide') inn.extras.wides += ball.extraRuns;
    else if (ball.extraType === 'noball') inn.extras.noballs += ball.extraRuns;
    else if (ball.extraType === 'bye') inn.extras.byes += ball.extraRuns;
    else if (ball.extraType === 'legbye') inn.extras.legbyes += ball.extraRuns;
  }

  // Batter stats
  const strikerStats = ensureBatter(inn, ball.batter);
  ensureBatter(inn, ball.nonStriker);
  if (ball.extraType !== 'wide') {
    strikerStats.balls += 1;
  }
  strikerStats.runs += ball.runsOffBat;
  if (ball.runsOffBat === 4) strikerStats.fours += 1;
  if (ball.runsOffBat === 6) strikerStats.sixes += 1;

  // Bowler stats
  const bowlerStats = ensureBowler(inn, ball.bowler);
  if (legal) {
    bowlerStats.legalBalls += 1;
    bowlerStats.oversText = formatOvers(bowlerStats.legalBalls);
  }
  if (ball.extraType !== 'bye' && ball.extraType !== 'legbye') {
    bowlerStats.runsConceded += totalBallRuns;
  }
  if (legal && totalBallRuns === 0 && !ball.isWicket) {
    bowlerStats.dots += 1;
  }
  if (ball.isWicket && ball.wicketKind !== 'runout') {
    bowlerStats.wickets += 1;
  }

  // Partnership
  if (
    !inn.partnership ||
    (inn.partnership.batter1 !== ball.batter &&
      inn.partnership.batter2 !== ball.batter) ||
    (inn.partnership.batter1 !== ball.nonStriker &&
      inn.partnership.batter2 !== ball.nonStriker)
  ) {
    inn.partnership = {
      runs: 0,
      balls: 0,
      batter1: ball.batter,
      batter2: ball.nonStriker,
    };
  }
  inn.partnership.runs += totalBallRuns;
  if (ball.extraType !== 'wide') {
    inn.partnership.balls += 1;
  }

  // Over summary
  let overSummary = inn.overSummaries.find((o) => o.over === ball.over);
  if (!overSummary) {
    overSummary = {
      over: ball.over,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      completed: false,
      balls: [],
    };
    inn.overSummaries.push(overSummary);
  }
  overSummary.runs += totalBallRuns;
  if (legal) overSummary.legalBalls += 1;
  if (ball.isWicket) overSummary.wickets += 1;
  overSummary.balls.push(ball);
  if (overSummary.legalBalls >= 6) {
    overSummary.completed = true;
  }

  // Strike rotation & wicket handling
  let nextStriker = ball.batter;
  let nextNonStriker = ball.nonStriker;
  if (didStrikeRotate({ ...ball, legalBall: legal })) {
    nextStriker = ball.nonStriker;
    nextNonStriker = ball.batter;
  }

  if (ball.isWicket) {
    inn.wickets += 1;
    const dismissedName = ball.dismissedBatter ?? ball.batter;
    const dismissedStats = ensureBatter(inn, dismissedName);
    dismissedStats.out = true;
    dismissedStats.dismissalText = formatDismissal(ball);

    inn.lastWicket = {
      batter: dismissedName,
      runs: dismissedStats.runs,
      balls: dismissedStats.balls,
      over: ball.over,
      ballInOver: ball.ballInOver,
      wicketKind: ball.wicketKind,
      bowler: ball.bowler,
      fielder: ball.fielder,
      teamRuns: inn.runs,
      teamWickets: inn.wickets,
    };

    if (inn.wickets < 10) {
      const squad = ball.innings === 2 ? DEMO_TEAM_B.players : DEMO_TEAM_A.players;
      const incoming = squad.find((p) => !inn.batterOrder.includes(p.name));
      if (incoming) {
        ensureBatter(inn, incoming.name);
        if (!nextStriker) nextStriker = incoming.name;
        else if (!nextNonStriker) nextNonStriker = incoming.name;
      }
    }
    inn.partnership = null;
  }

  inn.striker = nextStriker || null;
  inn.nonStriker = nextNonStriker || null;
  inn.currentBowler = ball.bowler;

  // Target updates for innings 2
  if (innIdx === 1 && inn.target !== null) {
    inn.requiredRuns = Math.max(0, inn.target - inn.runs);
    inn.requiredRunRate = computeRequiredRunRate(
      inn.target,
      inn.runs,
      inn.legalBalls,
      oversPerInnings
    );
  }

  // Check innings completion
  if (inn.wickets >= 10) {
    inn.completed = true;
    inn.endReason = 'all_out';
    overSummary.completed = true;
  } else if (innIdx === 1 && inn.target !== null && inn.runs >= inn.target) {
    inn.completed = true;
    inn.endReason = 'target_chased';
    overSummary.completed = true;
  } else if (inn.legalBalls >= oversPerInnings * 6) {
    inn.completed = true;
    inn.endReason = 'overs';
    overSummary.completed = true;
  }

  // Update match-level transitions
  if (innIdx === 0 && inn.completed) {
    const target = inn.runs + 1;
    prev.innings[1].target = target;
    prev.innings[1].requiredRuns = target;
    prev.innings[1].requiredRunRate = computeRequiredRunRate(
      target,
      0,
      0,
      oversPerInnings
    );
    prev.currentInnings = 2;
  } else {
    prev.currentInnings = ball.innings === 2 ? 2 : 1;
  }

  if (innIdx === 1 && inn.completed) {
    prev.matchCompleted = true;
    const inn1Runs = prev.innings[0].runs;
    const inn2Runs = prev.innings[1].runs;
    if (inn2Runs > inn1Runs) {
      const wicketsLeft = 10 - prev.innings[1].wickets;
      prev.resultText = `${prev.innings[1].battingTeamName} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
    } else if (inn1Runs > inn2Runs) {
      const margin = inn1Runs - inn2Runs;
      prev.resultText = `${prev.innings[0].battingTeamName} won by ${margin} run${margin === 1 ? '' : 's'}`;
    } else {
      prev.resultText = 'Match Tied';
    }
  }

  // Current over rail
  prev.currentOverRail = {
    innings: ball.innings === 2 ? 2 : 1,
    over: ball.over,
    balls: [...overSummary.balls],
    legalCount: overSummary.legalBalls,
  };

  // Open over for prediction
  if (prev.matchCompleted) {
    prev.openOver = {
      innings: 2,
      over: oversPerInnings,
      ballsRemainingToLock: 0,
      locked: true,
    };
  } else if (innIdx === 0 && inn.completed) {
    // Transitioning to innings 2 over 1 before 2.1.1 is bowled
    prev.openOver = {
      innings: 2,
      over: 1,
      ballsRemainingToLock: 0,
      locked: false,
    };
  } else {
    const nextOver = ball.over + 1;
    if (nextOver <= oversPerInnings) {
      const remaining = Math.max(0, 6 - overSummary.legalBalls);
      prev.openOver = {
        innings: ball.innings === 2 ? 2 : 1,
        over: nextOver,
        ballsRemainingToLock: remaining,
        locked: false,
      };
    } else if (ball.innings === 1) {
      const remaining = Math.max(0, 6 - overSummary.legalBalls);
      prev.openOver = {
        innings: 2,
        over: 1,
        ballsRemainingToLock: remaining,
        locked: false,
      };
    } else {
      prev.openOver = {
        innings: 2,
        over: oversPerInnings,
        ballsRemainingToLock: 0,
        locked: true,
      };
    }
  }

  prev.match.lastSeq = Math.max(prev.match.lastSeq, ball.seq);
  return prev;
}

export function computeMatchState(
  match: MatchMeta,
  balls: BallEvent[]
): MatchSnapshot {
  const state = createInitialMatchState(match);
  for (const ball of balls) {
    stepMatchState(state, ball);
  }
  return state;
}
