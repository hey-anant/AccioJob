import type { BallEvent, OpenOverInfo, WicketKind } from './index.js';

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
