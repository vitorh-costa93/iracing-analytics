const categories = [
  { kind: "sf23", series: "Super Formula" },
  { kind: "gt3", series: "GT3" },
  { kind: "imsa", series: "IMSA" },
] as const;

export function summarizeWeekHistory<T extends { races: number; delta: number }>(
  schedule: { kind: string; track: string; matches: (row: NoInfer<T>) => boolean }[],
  history: T[],
) {
  return categories.flatMap(({ kind, series }) => {
    const events = schedule.filter(event => event.kind === kind);
    if (!events.length) return [];
    // Count each historical row once even if two calendar entries match the same venue.
    const rows = history.filter(row => events.some(event => event.matches(row)));
    const races = rows.reduce((total, row) => total + row.races, 0);
    const delta = rows.reduce((total, row) => total + row.delta, 0);
    const track = [...new Set(events.map(event => event.track))].join(" · ");
    return [{ key: kind, kind, series, track, races, avg: races >= 2 ? delta / races : null, isFormula: kind === "sf23" }];
  });
}

export type WeekHistoryItem = ReturnType<typeof summarizeWeekHistory>[number];
