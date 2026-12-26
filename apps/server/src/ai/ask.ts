import type { MatchSnapshot } from '@krikbuzz/shared';
import {
  findMentionedPlayer,
  type AskIntent,
} from './askIntents.js';

export {
  askIntentSchema,
  classifyAskIntent,
  fallbackClassifyAskIntent,
  type AskIntent,
} from './askIntents.js';

const CANNOT_ANSWER = 'The current match data cannot answer that question.';

export function answerFromMatchState(intent: AskIntent, state: MatchSnapshot): string {
  const pickInnings = (hint?: 1 | 2) => state.innings[(hint ?? state.currentInnings) - 1]!;
  // With no innings named, "top scorer" and "best bowler" mean the whole match.
  const inScope = (hint?: 1 | 2) => (hint ? [pickInnings(hint)] : [...state.innings]);

  switch (intent.intent) {
    case 'current_score': {
      const inn = pickInnings(intent.innings);
      if (inn.legalBalls === 0 && inn.runs === 0 && inn.wickets === 0) return CANNOT_ANSWER;
      return `${inn.battingTeamName} are ${inn.runs}/${inn.wickets} in ${inn.oversText} overs (Innings ${inn.inningsNumber}, CRR ${inn.runRate.toFixed(2)}).`;
    }
    case 'run_rate': {
      const inn = pickInnings(intent.innings);
      if (inn.legalBalls === 0) return CANNOT_ANSWER;
      return `${inn.battingTeamName}'s current run rate in Innings ${inn.inningsNumber} is ${inn.runRate.toFixed(2)} runs per over (${inn.runs} runs in ${inn.oversText} overs).`;
    }
    case 'target': {
      const inn2 = state.innings[1];
      if (inn2.target === null) return CANNOT_ANSWER;
      return `The target for ${inn2.battingTeamName} is ${inn2.target} runs. They are currently ${inn2.runs}/${inn2.wickets} and need ${inn2.requiredRuns ?? 0} runs in ${inn2.ballsRemaining ?? 0} balls.`;
    }
    case 'required_rate': {
      const inn2 = state.innings[1];
      if (inn2.target === null || inn2.requiredRunRate === null) return CANNOT_ANSWER;
      return `${inn2.battingTeamName} need a required run rate of ${inn2.requiredRunRate.toFixed(2)} (${inn2.requiredRuns ?? 0} runs from ${inn2.ballsRemaining ?? 0} balls).`;
    }
    case 'top_scorer': {
      const [best] = inScope(intent.innings)
        .flatMap((inn) => Object.values(inn.batters).map((p) => ({ p, n: inn.inningsNumber })))
        .sort((a, b) => b.p.runs - a.p.runs || a.p.balls - b.p.balls);
      if (!best) return CANNOT_ANSWER;
      const { p, n } = best;
      return `Top scorer is ${p.name} with ${p.runs} runs off ${p.balls} balls (${p.fours} fours, ${p.sixes} sixes) in Innings ${n}.`;
    }
    case 'best_bowler': {
      const [best] = inScope(intent.innings)
        .flatMap((inn) => Object.values(inn.bowlers).map((p) => ({ p, n: inn.inningsNumber })))
        .sort((a, b) => b.p.wickets - a.p.wickets || a.p.runsConceded - b.p.runsConceded);
      if (!best) return CANNOT_ANSWER;
      const { p, n } = best;
      return `Best bowler is ${p.name} with ${p.wickets}/${p.runsConceded} in ${p.oversText} overs in Innings ${n}.`;
    }
    case 'player_stats': {
      const resolved = findMentionedPlayer(intent.playerName) ?? intent.playerName;
      const parts: string[] = [];
      for (const inn of state.innings) {
        const bat = inn.batters[resolved];
        if (bat) {
          parts.push(
            `Batting (Innings ${inn.inningsNumber}): ${bat.runs} runs off ${bat.balls} balls (${bat.fours}x4, ${bat.sixes}x6, ${bat.out ? bat.dismissalText : 'not out'})`
          );
        }
        const bowl = inn.bowlers[resolved];
        if (bowl) {
          parts.push(
            `Bowling (Innings ${inn.inningsNumber}): ${bowl.wickets}/${bowl.runsConceded} in ${bowl.oversText} overs`
          );
        }
      }
      return parts.length > 0 ? `${resolved} — ${parts.join('; ')}.` : CANNOT_ANSWER;
    }
    case 'partnership': {
      const inn = pickInnings(intent.innings);
      if (!inn.partnership) return CANNOT_ANSWER;
      return `Current partnership in Innings ${inn.inningsNumber} between ${inn.partnership.batter1} and ${inn.partnership.batter2} is ${inn.partnership.runs} runs off ${inn.partnership.balls} balls.`;
    }
    case 'last_wicket': {
      const inn = pickInnings(intent.innings);
      if (!inn.lastWicket) return CANNOT_ANSWER;
      const lw = inn.lastWicket;
      return `Last wicket in Innings ${inn.inningsNumber}: ${lw.batter} dismissed for ${lw.runs} (${lw.balls}) at ${lw.teamRuns}/${lw.teamWickets} (${lw.over - 1}.${lw.ballInOver} ov, b ${lw.bowler}).`;
    }
    case 'over_summary': {
      const inn = pickInnings(intent.innings);
      const ov = inn.overSummaries.find((o) => o.over === intent.over);
      if (!ov) return CANNOT_ANSWER;
      return `Innings ${inn.inningsNumber} Over ${ov.over}: ${ov.runs} runs, ${ov.wickets} wicket${ov.wickets === 1 ? '' : 's'} (${ov.legalBalls} legal balls).`;
    }
    default:
      return CANNOT_ANSWER;
  }
}
