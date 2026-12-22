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
      const inn = pickInnings(intent.innings);
      const batters = Object.values(inn.batters).sort((a, b) => b.runs - a.runs || a.balls - b.balls);
      if (!batters[0]) return CANNOT_ANSWER;
      const top = batters[0];
      return `Top scorer in Innings ${inn.inningsNumber} is ${top.name} with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes).`;
    }
    case 'best_bowler': {
      const inn = pickInnings(intent.innings);
      const bowlers = Object.values(inn.bowlers).sort(
        (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded || b.legalBalls - a.legalBalls
      );
      if (!bowlers[0]) return CANNOT_ANSWER;
      const best = bowlers[0];
      return `Best bowler in Innings ${inn.inningsNumber} is ${best.name} with ${best.wickets}/${best.runsConceded} in ${best.oversText} overs.`;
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
