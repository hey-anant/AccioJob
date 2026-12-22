import type { ExtraType, WicketKind } from '@krikbuzz/shared';

export function buildTemplateCommentary(ball: {
  over: number;
  ballInOver: number;
  batter: string;
  bowler: string;
  runsOffBat: number;
  extraType: ExtraType;
  extraRuns: number;
  isWicket: boolean;
  wicketKind: WicketKind;
  fielder: string | null;
}): string {
  const prefix = `${ball.over - 1}.${ball.ballInOver}`;

  if (ball.isWicket) {
    if (ball.wicketKind === 'bowled') {
      return `${prefix} WICKET! ${ball.bowler} cleans up ${ball.batter}!`;
    }
    if (ball.wicketKind === 'lbw') {
      return `${prefix} OUT! ${ball.bowler} traps ${ball.batter} plumb in front!`;
    }
    if (ball.wicketKind === 'runout') {
      return `${prefix} RUN OUT! Sharp work by ${ball.fielder ?? 'the fielder'} sends ${ball.batter} back.`;
    }
    if (ball.wicketKind === 'stumped') {
      return `${prefix} STUMPED! ${ball.fielder ?? 'Keeper'} whips the bails off against ${ball.batter}.`;
    }
    return `${prefix} WICKET! ${ball.batter} is caught by ${ball.fielder ?? 'the fielder'} off ${ball.bowler}.`;
  }

  if (ball.extraType === 'wide') {
    return `${prefix} Wide ball from ${ball.bowler}, ${ball.extraRuns} extra run${ball.extraRuns > 1 ? 's' : ''}.`;
  }
  if (ball.extraType === 'noball') {
    const batNote =
      ball.runsOffBat > 0
        ? `${ball.batter} scores ${ball.runsOffBat} off the bat.`
        : 'Free hit coming up.';
    return `${prefix} No-ball by ${ball.bowler}! ${batNote}`;
  }
  if (ball.extraType === 'bye' || ball.extraType === 'legbye') {
    const label = ball.extraType === 'bye' ? 'bye' : 'leg bye';
    return `${prefix} ${ball.extraRuns} ${label}${ball.extraRuns > 1 ? 's' : ''} taken off ${ball.bowler}.`;
  }
  if (ball.runsOffBat === 6) {
    return `${prefix} SIX! ${ball.batter} launches ${ball.bowler} high over the floodlights!`;
  }
  if (ball.runsOffBat === 4) {
    return `${prefix} FOUR! ${ball.batter} threads the gap off ${ball.bowler}.`;
  }
  if (ball.runsOffBat === 0) {
    return `${prefix} Dot ball, ${ball.bowler} keeps ${ball.batter} quiet.`;
  }
  return `${prefix} ${ball.batter} takes ${ball.runsOffBat} run${ball.runsOffBat > 1 ? 's' : ''} off ${ball.bowler}.`;
}
