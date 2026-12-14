const WEEK_MS = 7 * 86_400_000;

export type TelemetrySeason = { season_id: string | number; season_name: string; season_start: string };

/** Test week belongs to the outgoing season until the official next start. */
export function telemetryWindow(rows: TelemetrySeason[], now = Date.now()) {
  const ordered = rows.map(row => ({ row, start: Date.parse(row.season_start) }))
    .filter(item => Number.isFinite(item.start)).sort((a, b) => b.start - a.start);
  const index = ordered.findIndex(item => item.start <= now);
  if (index < 0) return null;
  const { row, start } = ordered[index];
  const week = Math.floor((now - start) / WEEK_MS) + 1;
  if (week > 13) return null;
  const seasonEnd = Math.min(start + 13 * WEEK_MS, ordered[index - 1]?.start ?? Infinity);
  const end = Math.min(start + week * WEEK_MS, seasonEnd);
  return { id: String(row.season_id), name: row.season_name, week, start: start + (week - 1) * WEEK_MS, end, seasonEnd };
}

export function testWeekPriority(window: ReturnType<typeof telemetryWindow>, season: string | null,
  cars: Set<number>, laps: Map<number, { startTime?: string | null }[]>) {
  if (!window || window.id !== season || window.week !== 13) return 0;
  const latest = [...cars].map(car => (laps.get(car) ?? []).reduce((best, lap) => {
    const at = Date.parse(lap.startTime ?? "");
    return at >= window.start && at < window.end ? Math.max(best, at) : best;
  }, 0)).filter(Boolean);
  return latest.length >= 2 ? Math.max(...latest) : 0;
}

export function coversWholeSeason(weeks: { weekNumber: number; lapCount: number }[] | undefined, count: number, selected: number) {
  return count > 0 && weeks?.length === 1 && weeks[0].weekNumber === selected && weeks[0].lapCount === count;
}
