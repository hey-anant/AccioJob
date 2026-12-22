import type { PublicUser } from '@krikbuzz/shared';

export type ConnectionStatus = 'live' | 'reconnecting' | 'offline';
export type ThemeMode = 'dark' | 'light';
export type MobileTab = 'live' | 'predict' | 'chat' | 'ask' | 'table';

export interface LeaderboardEntry {
  userId: string;
  name: string;
  points: number;
  correctCount: number;
  totalPredicted: number;
}

export interface ChatMessageItem {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface SummaryItem {
  id?: string;
  matchId: string;
  cycle: number;
  innings: number;
  highlights: string[];
  summaryText: string;
  createdAt?: string;
}

export interface AuthStorage {
  token: string | null;
  user: PublicUser | null;
}
