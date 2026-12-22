export * from './rosters.js';
export * from './scoringTypes.js';
export * from './scoringMath.js';
export * from './scoring.js';

export type UserRole = 'fan' | 'admin';

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
}

export type ExtraType = 'none' | 'wide' | 'noball' | 'bye' | 'legbye';

export type WicketKind = 'bowled' | 'caught' | 'lbw' | 'runout' | 'stumped' | null;

export interface BallEvent {
  id: string;
  matchId: string;
  seq: number;
  cycle: number;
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
  commentary: string | null;
  createdAt: string;
}

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface OpenOverInfo {
  innings: number;
  over: number;
  ballsRemainingToLock: number;
  locked: boolean;
}
