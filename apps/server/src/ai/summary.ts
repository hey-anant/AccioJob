import {
  DEMO_TEAM_A,
  DEMO_TEAM_B,
  type MatchSnapshot,
} from '@krikbuzz/shared';
import type { AiProvider } from './provider.js';
import type { RealtimeBus } from '../app.js';
import { prisma } from '../db.js';

const ALL_SQUAD_NAMES = [
  ...DEMO_TEAM_A.players.map((p) => p.name),
  ...DEMO_TEAM_B.players.map((p) => p.name),
];

export function computeInningsHighlights(
  state: MatchSnapshot,
  inningsNumber: 1 | 2
): string[] {
  const inn = state.innings[inningsNumber - 1]!;
  const highlights: string[] = [];

  if (inningsNumber === 2 && state.resultText) {
    highlights.push(
      `${inn.battingTeamName} finished on ${inn.runs}/${inn.wickets} in ${inn.oversText} overs (${state.resultText}).`
    );
  } else {
    highlights.push(
      `${inn.battingTeamName} posted ${inn.runs}/${inn.wickets} in ${inn.oversText} overs at ${inn.runRate.toFixed(2)} runs per over.`
    );
  }

  const batters = Object.values(inn.batters).sort(
    (a, b) => b.runs - a.runs || a.balls - b.balls
  );
  if (batters[0]) {
    const top = batters[0];
    highlights.push(
      `${top.name} top-scored with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes).`
    );
  } else {
    highlights.push(`Total extras conceded: ${inn.extras.total}.`);
  }

  const bowlers = Object.values(inn.bowlers).sort(
    (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded
  );
  if (bowlers[0] && bowlers[0].wickets > 0) {
    const best = bowlers[0];
    highlights.push(
      `${best.name} led the attack with ${best.wickets} wicket${best.wickets === 1 ? '' : 's'} for ${best.runsConceded} runs in ${best.oversText} overs.`
    );
  } else {
    const boundaries = batters.reduce((sum, b) => sum + b.fours + b.sixes, 0);
    highlights.push(
      `The innings featured ${boundaries} boundaries and ${inn.extras.total} extras.`
    );
  }

  return highlights.slice(0, 3);
}

export function verifySummaryText(
  candidate: string,
  highlights: string[]
): boolean {
  const cleaned = candidate.trim();
  if (!cleaned || cleaned.length > 420) return false;

  const sourceText = highlights.join(' ');
  const allowedNumbers = new Set(sourceText.match(/\d+(?:\.\d+)?/g) ?? []);
  const candidateNumbers = cleaned.match(/\d+(?:\.\d+)?/g) ?? [];
  for (const num of candidateNumbers) {
    if (!allowedNumbers.has(num)) return false;
  }

  const lowerSource = sourceText.toLowerCase();
  const lowerCandidate = cleaned.toLowerCase();
  for (const playerName of ALL_SQUAD_NAMES) {
    const parts = playerName.toLowerCase().split(/\s+/);
    const inCandidate =
      lowerCandidate.includes(playerName.toLowerCase()) ||
      parts.some((p) => p.length >= 4 && new RegExp(`\\b${p}\\b`, 'i').test(cleaned));
    if (inCandidate && !lowerSource.includes(playerName.toLowerCase())) {
      return false;
    }
  }

  return true;
}

export async function generateAndPublishInningsSummary(params: {
  matchId: string;
  cycle: number;
  inningsNumber: 1 | 2;
  state: MatchSnapshot;
  ai: AiProvider;
  bus: RealtimeBus;
}): Promise<{ highlights: string[]; summaryText: string }> {
  const { matchId, cycle, inningsNumber, state, ai, bus } = params;
  const highlights = computeInningsHighlights(state, inningsNumber);
  const templateText = highlights.join(' ');
  let summaryText = templateText;

  if (ai.isEnabled) {
    const prompt = [
      'Rewrite these 3 computed cricket innings highlights into a crisp 2-sentence broadcast summary.',
      'Use ONLY the exact numbers and player names provided below. Do not invent any statistic.',
      JSON.stringify(highlights),
    ].join('\n');

    const candidate = await ai.generateText(prompt, { timeoutMs: 2500, maxTokens: 180 });
    if (candidate && verifySummaryText(candidate, highlights)) {
      summaryText = candidate.trim();
    }
  }

  await prisma.summary.upsert({
    where: {
      matchId_cycle_innings: {
        matchId,
        cycle,
        innings: inningsNumber,
      },
    },
    update: {
      highlights,
      summaryText,
    },
    create: {
      matchId,
      cycle,
      innings: inningsNumber,
      highlights,
      summaryText,
    },
  });

  bus.publish({
    matchId,
    payload: JSON.stringify({
      type: 'summary',
      matchId,
      cycle,
      innings: inningsNumber,
      highlights,
      summaryText,
    }),
  });

  return { highlights, summaryText };
}
