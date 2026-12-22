import {
  DEMO_TEAM_A,
  DEMO_TEAM_B,
  isLegalDelivery,
  type ExtraType,
  type MatchSnapshot,
  type TeamRoster,
  type WicketKind,
} from '@krikbuzz/shared';
import { buildTemplateCommentary } from './commentaryTemplate.js';

export interface GeneratedDelivery {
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

function selectBowler(
  state: MatchSnapshot,
  inningsNum: 1 | 2,
  currentOver: number,
  bowlingRoster: TeamRoster
): string {
  const inn = state.innings[inningsNum - 1]!;
  const lastOver = inn.overSummaries[inn.overSummaries.length - 1];
  if (lastOver && !lastOver.completed && inn.currentBowler) {
    return inn.currentBowler;
  }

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

  const pool =
    candidates.length > 0 ? candidates : bowlingRoster.players.slice(6).map((p) => p.name);
  return pool[(currentOver - 1) % pool.length] ?? bowlingRoster.players[6]!.name;
}

function rollDeliveryOutcome(
  striker: string,
  bowlingRoster: TeamRoster,
  rng: () => number
) {
  const r = rng();
  let runsOffBat = 0;
  let extraType: ExtraType = 'none';
  let extraRuns = 0;
  let isWicket = false;
  let wicketKind: WicketKind = null;
  let dismissedBatter: string | null = null;
  let fielder: string | null = null;

  if (r < 0.05) {
    extraType = 'wide';
    extraRuns = rng() < 0.15 ? 2 : 1;
  } else if (r < 0.075) {
    extraType = 'noball';
    extraRuns = 1;
    const nbBat = rng();
    if (nbBat < 0.2) runsOffBat = 4;
    else if (nbBat < 0.5) runsOffBat = 1;
  } else if (r < 0.095) {
    extraType = rng() < 0.4 ? 'bye' : 'legbye';
    extraRuns = rng() < 0.2 ? 2 : 1;
  } else if (r < 0.16) {
    isWicket = true;
    const kinds: WicketKind[] = ['caught', 'caught', 'bowled', 'lbw', 'runout', 'stumped'];
    wicketKind = pickRandom(kinds, rng);
    dismissedBatter = striker;
    if (wicketKind === 'caught' || wicketKind === 'runout') {
      fielder = pickRandom(bowlingRoster.players, rng).name;
    } else if (wicketKind === 'stumped') {
      fielder = bowlingRoster.players[1]!.name;
    }
  } else if (r < 0.42) runsOffBat = 0;
  else if (r < 0.72) runsOffBat = 1;
  else if (r < 0.84) runsOffBat = 2;
  else if (r < 0.86) runsOffBat = 3;
  else if (r < 0.95) runsOffBat = 4;
  else runsOffBat = 6;

  return { runsOffBat, extraType, extraRuns, isWicket, wicketKind, dismissedBatter, fielder };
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

  const bowler = selectBowler(state, inningsNum, currentOver, bowlingRoster);
  const striker = inn.striker ?? battingRoster.players[0]!.name;
  const nonStriker = inn.nonStriker ?? battingRoster.players[1]!.name;
  const outcome = rollDeliveryOutcome(striker, bowlingRoster, rng);

  const legalBall = isLegalDelivery(outcome.extraType);
  const ballInOver = Math.max(1, legalSoFarInOver + 1);

  const base = {
    innings: inningsNum,
    over: currentOver,
    legalBall,
    ballInOver,
    batter: striker,
    nonStriker,
    bowler,
    ...outcome,
  };

  return {
    ...base,
    commentary: buildTemplateCommentary(base),
  };
}
