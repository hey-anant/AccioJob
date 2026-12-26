import type { BallEvent, MatchSnapshot } from '@krikbuzz/shared';
import type { AuthStorage, ThemeMode } from './types';

const AUTH_KEY = 'krikbuzz_auth';
const THEME_KEY = 'krikbuzz_theme';
const OFFLINE_KEY = 'krikbuzz_offline_snapshot';

export function loadSavedAuth(): AuthStorage {
  try {
    const raw = localStorage.getItem(AUTH_KEY);
    return raw ? (JSON.parse(raw) as AuthStorage) : { token: null, user: null };
  } catch {
    return { token: null, user: null };
  }
}

export function saveAuthStorage(data: AuthStorage | null): void {
  try {
    if (!data) localStorage.removeItem(AUTH_KEY);
    else localStorage.setItem(AUTH_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSavedTheme(): ThemeMode {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function saveThemeStorage(theme: ThemeMode): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore
  }
}

export function saveOfflineSnapshot(
  snapshot: MatchSnapshot,
  recentBalls: BallEvent[],
  savedAt: string
): void {
  try {
    localStorage.setItem(
      OFFLINE_KEY,
      JSON.stringify({ snapshot, recentBalls: recentBalls.slice(-18), savedAt })
    );
  } catch {
    // Ignore
  }
}

export function describeBallAnnouncement(ball: BallEvent): string {
  const overLabel = `Over ${ball.over - 1}.${ball.ballInOver}`;
  if (ball.isWicket) {
    return `${overLabel}: Wicket! ${ball.batter} is out, bowled by ${ball.bowler}.`;
  }
  if (ball.extraType !== 'none') {
    return `${overLabel}: ${ball.bowler} bowls ${ball.extraType}, ${ball.runsOffBat + ball.extraRuns} runs.`;
  }
  if (ball.runsOffBat === 4) {
    return `${overLabel}: Four runs by ${ball.batter} off ${ball.bowler}.`;
  }
  if (ball.runsOffBat === 6) {
    return `${overLabel}: Six runs by ${ball.batter} off ${ball.bowler}.`;
  }
  const unit = ball.runsOffBat === 1 ? 'run' : 'runs';
  return `${overLabel}: ${ball.batter} scores ${ball.runsOffBat} ${unit} off ${ball.bowler}.`;
}
