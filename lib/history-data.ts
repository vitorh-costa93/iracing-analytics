import { raceFieldMetrics, type FieldResultRow } from "./debrief-field";
import { supabaseAdmin } from "./supabase-admin";

export type RawRace = {
  irstats_race_id: number | null;
  raced_at: string;
  category: "formula_car" | "sports_car" | "road" | null;
  car_name: string | null;
  track_name: string | null;
  series_name: string | null;
  irating_delta: number | null;
  finish_position: number | null;
  fastest_lap_time: string | null;
  class_fastest_lap_time: string | null;
  laps: number | null;
};

type Meta = {
  driver: { id: string };
  summary: { season_id: string; season_name: string }[];
  calendar: { season_id: string; season_start: string }[];
  histPerf: { car: string; car_class: string }[];
};

export async function historyMeta(): Promise<Meta> {
  const { data, error } = await supabaseAdmin.rpc("analytics_history_meta");
  if (error || !data?.driver?.id || !Array.isArray(data.summary) ||
      !Array.isArray(data.calendar) || !Array.isArray(data.histPerf)) {
    throw new Error("Erro ao carregar os dados da temporada.");
  }
  return data;
}

// Compact SQL tuples avoid repeating column names thousands of times.
// Fail closed on a contract mismatch so a partial result never enters the shared cache.
function tuples(data: unknown, width: number): unknown[][] {
  if (!Array.isArray(data) || data.some(row => !Array.isArray(row) || row.length !== width)) {
    throw new Error("Formato inválido no histórico.");
  }
  return data;
}

export async function historyRaces(driver: string, start: number): Promise<RawRace[]> {
  const bounded = Number.isFinite(start);
  const { data, error } = await supabaseAdmin.rpc("analytics_history_races", {
    p_driver: driver,
    p_start: bounded ? new Date(start).toISOString() : null,
    p_end: bounded ? new Date(start + 84 * 86_400_000).toISOString() : null,
  });
  if (error) throw new Error("Erro ao carregar corridas.");
  return tuples(data, 11).map(([irstats_race_id, raced_at, category, car_name, track_name,
    series_name, irating_delta, finish_position, fastest_lap_time, class_fastest_lap_time, laps]) =>
    ({ irstats_race_id, raced_at, category, car_name, track_name, series_name, irating_delta,
      finish_position, fastest_lap_time, class_fastest_lap_time, laps } as RawRace));
}

export async function historyMetrics(races: Pick<RawRace, "irstats_race_id">[]) {
  // Preserve the original sample: limit before deduplication, newest first.
  const ids = [...new Set(races.map(r => r.irstats_race_id)
    .filter((id): id is number => typeof id === "number").slice(0, 200))];
  if (!ids.length) return raceFieldMetrics([]);
  const { data, error } = await supabaseAdmin.rpc("analytics_history_field", { p_ids: ids });
  if (error) throw new Error("Erro ao carregar o grid.");
  const rows = tuples(data, 8).map(([subsession_id, car_class_id, laps_complete, best_lap_time,
    oldi_rating, newi_rating, finish_position_in_class, is_me]) =>
    ({ subsession_id, car_class_id, laps_complete, best_lap_time, oldi_rating, newi_rating,
      finish_position_in_class, is_me } as FieldResultRow));
  return raceFieldMetrics(rows);
}
