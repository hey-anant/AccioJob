import type { BallEvent } from './index.js';
import { DEMO_TEAM_A, DEMO_TEAM_B } from './rosters.js';
import {
  computeRequiredRunRate,
  computeRunRate,
  didStrikeRotate,
  formatDismissal,
  formatOvers,
  isLegalDelivery,
} from './scoringMath.js';
import type {
  BatterStats,
  BowlerStats,
  InningsSnapshot,
  MatchMeta,
  MatchSnapshot,
  OverSummary,
} from './scoringTypes.js';

function createEmptyInnings(
  inningsNumber: 1 | 2,
  battingTeamName: string,
  battingTeamShort: string,
  bowlingTeamName: string,
  bowlingTeamShort: string,
  oversPerInnings: number,
  openers: [string | null, string | null]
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
    extras: { total: 0, wides: 0, noballs: 0, byes: 0, legbyes: 0 },
    completed: false,
    endReason: null,
    target: null,
    requiredRunRate: null,
    requiredRuns: null,
    ballsRemaining: oversPerInnings * 6,
    striker: openers[0],
    nonStriker: openers[1],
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

function applyExtras(inn: InningsSnapshot, ball: BallEvent): void {
  if (ball.extraRuns <= 0) return;
  inn.extras.total += ball.extraRuns;
  if (ball.extraType === 'wide') inn.extras.wides += ball.extraRuns;
  else if (ball.extraType === 'noball') inn.extras.noballs += ball.extraRuns;
  else if (ball.extraType === 'bye') inn.extras.byes += ball.extraRuns;
  else if (ball.extraType === 'legbye') inn.extras.legbyes += ball.extraRuns;
}

function updatePlayerStats(inn: InningsSnapshot, ball: BallEvent, legal: boolean): void {
  const totalBallRuns = ball.runsOffBat + ball.extraRuns;

  const strikerStats = ensureBatter(inn, ball.batter);
  ensureBatter(inn, ball.nonStriker);
  if (ball.extraType !== 'wide') strikerStats.balls += 1;
  strikerStats.runs += ball.runsOffBat;
  if (ball.runsOffBat === 4) strikerStats.fours += 1;
  if (ball.runsOffBat === 6) strikerStats.sixes += 1;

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
}

function updatePartnership(inn: InningsSnapshot, ball: BallEvent): void {
  const totalBallRuns = ball.runsOffBat + ball.extraRuns;
  const matchesPair =
    inn.partnership &&
    (inn.partnership.batter1 === ball.batter || inn.partnership.batter2 === ball.batter) &&
    (inn.partnership.batter1 === ball.nonStriker || inn.partnership.batter2 === ball.nonStriker);

  if (!matchesPair) {
    inn.partnership = {
      runs: 0,
      balls: 0,
      batter1: ball.batter,
      batter2: ball.nonStriker,
    };
  }
  inn.partnership!.runs += totalBallRuns;
  if (ball.extraType !== 'wide') {
    inn.partnership!.balls += 1;
  }
}

function updateOverSummary(
  inn: InningsSnapshot,
  ball: BallEvent,
  legal: boolean
): OverSummary {
  let summary = inn.overSummaries.find((o) => o.over === ball.over);
  if (!summary) {
    summary = { over: ball.over, runs: 0, wickets: 0, legalBalls: 0, completed: false, balls: [] };
    inn.overSummaries.push(summary);
  }
  summary.runs += ball.runsOffBat + ball.extraRuns;
  if (legal) summary.legalBalls += 1;
  if (ball.isWicket) summary.wickets += 1;
  summary.balls.push(ball);
  if (summary.legalBalls >= 6) summary.completed = true;
  return summary;
}

function applyCreaseAndWicket(inn: InningsSnapshot, ball: BallEvent, legal: boolean): void {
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

    if (nextStriker === dismissedName) nextStriker = '';
    if (nextNonStriker === dismissedName) nextNonStriker = '';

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
}

function computeResultText(state: MatchSnapshot): string {
  const inn1Runs = state.innings[0].runs;
  const inn2Runs = state.innings[1].runs;
  if (inn2Runs > inn1Runs) {
    const wicketsLeft = 10 - state.innings[1].wickets;
    return `${state.innings[1].battingTeamName} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
  }
  if (inn1Runs > inn2Runs) {
    const margin = inn1Runs - inn2Runs;
    return `${state.innings[0].battingTeamName} won by ${margin} run${margin === 1 ? '' : 's'}`;
  }
  return 'Match Tied';
}

function updateOpenOver(
  state: MatchSnapshot,
  ball: BallEvent,
  innIdx: number,
  innCompleted: boolean,
  overSummary: OverSummary
): void {
  const oversPerInnings = state.match.oversPerInnings;
  if (state.matchCompleted) {
    state.openOver = { innings: 2, over: oversPerInnings, ballsRemainingToLock: 0, locked: true };
    return;
  }
  if (innIdx === 0 && innCompleted) {
    state.openOver = { innings: 2, over: 1, ballsRemainingToLock: 0, locked: false };
    return;
  }
  const nextOver = ball.over + 1;
  const remaining = Math.max(0, 6 - overSummary.legalBalls);
  if (nextOver <= oversPerInnings) {
    state.openOver = {
      innings: ball.innings === 2 ? 2 : 1,
      over: nextOver,
      ballsRemainingToLock: remaining,
      locked: false,
    };
  } else if (ball.innings === 1) {
    state.openOver = { innings: 2, over: 1, ballsRemainingToLock: remaining, locked: false };
  } else {
    state.openOver = { innings: 2, over: oversPerInnings, ballsRemainingToLock: 0, locked: true };
  }
}

/** Creates the initial scoreboard snapshot before any balls are bowled. */
export function createInitialMatchState(match: MatchMeta): MatchSnapshot {
  return {
    match: { ...match },
    currentInnings: 1,
    innings: [
      createEmptyInnings(
        1,
        match.teamAName,
        match.teamAShort,
        match.teamBName,
        match.teamBShort,
        match.oversPerInnings,
        [DEMO_TEAM_A.players[0]?.name ?? null, DEMO_TEAM_A.players[1]?.name ?? null]
      ),
      createEmptyInnings(
        2,
        match.teamBName,
        match.teamBShort,
        match.teamAName,
        match.teamAShort,
        match.oversPerInnings,
        [DEMO_TEAM_B.players[0]?.name ?? null, DEMO_TEAM_B.players[1]?.name ?? null]
      ),
    ],
    currentOverRail: { innings: 1, over: 1, balls: [], legalCount: 0 },
    openOver: { innings: 1, over: 1, ballsRemainingToLock: 0, locked: false },
    matchCompleted: false,
    resultText: null,
  };
}

/** Pure reducer step: applies one delivery onto a MatchSnapshot. */
export function stepMatchState(prev: MatchSnapshot, ball: BallEvent): MatchSnapshot {
  const innIdx = ball.innings === 2 ? 1 : 0;
  const inn = prev.innings[innIdx];
  const oversPerInnings = prev.match.oversPerInnings;
  const legal = isLegalDelivery(ball.extraType);

  inn.runs += ball.runsOffBat + ball.extraRuns;
  if (legal) inn.legalBalls += 1;
  inn.oversText = formatOvers(inn.legalBalls);
  inn.runRate = computeRunRate(inn.runs, inn.legalBalls);
  inn.ballsRemaining = Math.max(0, oversPerInnings * 6 - inn.legalBalls);

  applyExtras(inn, ball);
  updatePlayerStats(inn, ball, legal);
  updatePartnership(inn, ball);
  const overSummary = updateOverSummary(inn, ball, legal);
  applyCreaseAndWicket(inn, ball, legal);

  if (innIdx === 1 && inn.target !== null) {
    inn.requiredRuns = Math.max(0, inn.target - inn.runs);
    inn.requiredRunRate = computeRequiredRunRate(inn.target, inn.runs, inn.legalBalls, oversPerInnings);
  }

  if (inn.wickets >= 10) {
    inn.completed = true;
    inn.endReason = 'all_out';
  } else if (innIdx === 1 && inn.target !== null && inn.runs >= inn.target) {
    inn.completed = true;
    inn.endReason = 'target_chased';
  } else if (inn.legalBalls >= oversPerInnings * 6) {
    inn.completed = true;
    inn.endReason = 'overs';
  }
  if (inn.completed) overSummary.completed = true;

  if (innIdx === 0 && inn.completed) {
    const target = inn.runs + 1;
    prev.innings[1].target = target;
    prev.innings[1].requiredRuns = target;
    prev.innings[1].requiredRunRate = computeRequiredRunRate(target, 0, 0, oversPerInnings);
    prev.currentInnings = 2;
  } else {
    prev.currentInnings = ball.innings === 2 ? 2 : 1;
  }

  if (innIdx === 1 && inn.completed) {
    prev.matchCompleted = true;
    prev.resultText = computeResultText(prev);
  }

  prev.currentOverRail = {
    innings: ball.innings === 2 ? 2 : 1,
    over: ball.over,
    balls: [...overSummary.balls],
    legalCount: overSummary.legalBalls,
  };

  updateOpenOver(prev, ball, innIdx, inn.completed, overSummary);
  prev.match.lastSeq = Math.max(prev.match.lastSeq, ball.seq);
  return prev;
}

/** Replays a sequence of balls from scratch using the exact same pure step function. */
export function computeMatchState(match: MatchMeta, balls: BallEvent[]): MatchSnapshot {
  const state = createInitialMatchState(match);
  for (const ball of balls) stepMatchState(state, ball);
  return state;
}
