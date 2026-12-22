import { useState } from 'react';
import type { MatchSnapshot } from '@krikbuzz/shared';

export function ScorecardTable({ snapshot }: { snapshot: MatchSnapshot }) {
  const [selectedInnings, setSelectedInnings] = useState<1 | 2>(snapshot.currentInnings);
  const inn = snapshot.innings[selectedInnings - 1]!;

  return (
    <section
      aria-label="Full scorecard"
      className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
          Scorecard
        </h2>
        <div className="flex gap-1.5">
          {([1, 2] as const).map((num) => {
            const team = snapshot.innings[num - 1]!;
            const active = selectedInnings === num;
            return (
              <button
                key={num}
                type="button"
                onClick={() => setSelectedInnings(num)}
                className={`min-h-[44px] px-3 rounded-lg text-xs font-semibold border cursor-pointer ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                    : 'bg-[var(--bg)] text-[var(--text)] border-[var(--border)]'
                }`}
              >
                {team.battingTeamShort} ({team.runs}/{team.wickets})
              </button>
            );
          })}
        </div>
      </div>

      {inn.batterOrder.length === 0 ? (
        <p className="text-sm text-[var(--muted)] py-4 text-center">
          Innings {selectedInnings} has not started yet.
        </p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--muted)] text-xs">
                  <th className="py-2 pr-2 font-medium">Batter</th>
                  <th className="py-2 px-2 text-right font-medium">R</th>
                  <th className="py-2 px-2 text-right font-medium">B</th>
                  <th className="py-2 px-2 text-right font-medium">4s</th>
                  <th className="py-2 px-2 text-right font-medium">6s</th>
                  <th className="py-2 pl-2 text-right font-medium">SR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {inn.batterOrder.map((name) => {
                  const b = inn.batters[name]!;
                  const sr = b.balls > 0 ? ((b.runs / b.balls) * 100).toFixed(1) : '0.0';
                  const isCrease = !b.out && (inn.striker === name || inn.nonStriker === name);
                  return (
                    <tr key={name}>
                      <td className="py-2 pr-2">
                        <div className="font-medium">
                          {b.name}
                          {inn.striker === name && !b.out ? ' *' : ''}
                        </div>
                        <div className="text-[11px] text-[var(--muted)]">
                          {b.out ? b.dismissalText : isCrease ? 'not out' : 'not out'}
                        </div>
                      </td>
                      <td className="py-2 px-2 text-right font-score text-base font-bold">
                        {b.runs}
                      </td>
                      <td className="py-2 px-2 text-right font-score text-sm text-[var(--muted)]">
                        {b.balls}
                      </td>
                      <td className="py-2 px-2 text-right font-score text-sm">{b.fours}</td>
                      <td className="py-2 px-2 text-right font-score text-sm">{b.sixes}</td>
                      <td className="py-2 pl-2 text-right font-score text-sm text-[var(--muted)]">
                        {sr}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="text-xs text-[var(--muted)] flex flex-wrap justify-between gap-2 pt-1 border-t border-[var(--border)]">
            <span>
              Extras: {inn.extras.total} (wd {inn.extras.wides}, nb {inn.extras.noballs}, b{' '}
              {inn.extras.byes}, lb {inn.extras.legbyes})
            </span>
            <span className="font-score text-sm text-[var(--text)] font-bold">
              Total: {inn.runs}/{inn.wickets} ({inn.oversText} ov)
            </span>
          </div>

          {inn.bowlerOrder.length > 0 && (
            <div className="overflow-x-auto pt-2">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--muted)] text-xs">
                    <th className="py-2 pr-2 font-medium">Bowler</th>
                    <th className="py-2 px-2 text-right font-medium">O</th>
                    <th className="py-2 px-2 text-right font-medium">R</th>
                    <th className="py-2 px-2 text-right font-medium">W</th>
                    <th className="py-2 pl-2 text-right font-medium">Econ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {inn.bowlerOrder.map((name) => {
                    const bw = inn.bowlers[name]!;
                    const econ =
                      bw.legalBalls > 0
                        ? ((bw.runsConceded / bw.legalBalls) * 6).toFixed(2)
                        : '0.00';
                    return (
                      <tr key={name}>
                        <td className="py-2 pr-2 font-medium">{bw.name}</td>
                        <td className="py-2 px-2 text-right font-score text-sm">
                          {bw.oversText}
                        </td>
                        <td className="py-2 px-2 text-right font-score text-sm">
                          {bw.runsConceded}
                        </td>
                        <td className="py-2 px-2 text-right font-score text-base font-bold text-[var(--accent)]">
                          {bw.wickets}
                        </td>
                        <td className="py-2 pl-2 text-right font-score text-sm text-[var(--muted)]">
                          {econ}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
