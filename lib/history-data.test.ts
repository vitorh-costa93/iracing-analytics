import { beforeEach, expect, it, vi } from "vitest";
import { historyMetrics, historyRaces, historyMeta } from "./history-data";
import { raceFieldMetrics } from "./debrief-field";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("./supabase-admin", () => ({ supabaseAdmin: { rpc } }));
beforeEach(() => { rpc.mockReset(); });

it("keeps the latest 200 numeric entries before deduplication in one call", async () => {
  const races = [null, 1, ...Array.from({ length: 210 }, (_, i) => i + 1)].map(irstats_race_id => ({ irstats_race_id }));
  rpc.mockResolvedValue({ data: [[1, null, 8, 100, 1400, 1420, 1, true], [1, null, 10, 95, 1500, 1480, 2, false]] });
  const metrics = await historyMetrics(races);
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith("analytics_history_field", { p_ids: Array.from({ length: 199 }, (_, i) => i + 1) });
  expect(metrics).toEqual(raceFieldMetrics([
    { subsession_id: 1, car_class_id: null, laps_complete: 8, best_lap_time: 100, oldi_rating: 1400,
      newi_rating: 1420, finish_position_in_class: 1, is_me: true },
    { subsession_id: 1, car_class_id: null, laps_complete: 10, best_lap_time: 95, oldi_rating: 1500,
      newi_rating: 1480, finish_position_in_class: 2, is_me: false },
    { subsession_id: 1, car_class_id: 2, laps_complete: 20, best_lap_time: 80, oldi_rating: 2000,
      newi_rating: 2010, finish_position_in_class: 1, is_me: false },
  ]));
});

it("reads all races past the REST row cap and preserves nullable fields", async () => {
  rpc.mockResolvedValue({ data: Array.from({ length: 1472 }, (_, i) =>
    [i, "2026-12-15", "sports_car", "Car", "Track", null, -3, 5, "1:30.000", "1:29.000", 8]) });
  const rows = await historyRaces("driver", NaN);
  expect(rpc).toHaveBeenCalledWith("analytics_history_races", { p_driver: "driver", p_start: null, p_end: null });
  expect(rows).toHaveLength(1472);
  expect(rows.at(-1)).toMatchObject({ irstats_race_id: 1471, series_name: null, irating_delta: -3,
    finish_position: 5, fastest_lap_time: "1:30.000", class_fastest_lap_time: "1:29.000", laps: 8 });
});

it("rejects RPC failures and malformed results before caching them", async () => {
  rpc.mockResolvedValueOnce({ error: true }).mockResolvedValueOnce({ data: [[1]] }).mockResolvedValueOnce({ data: null });
  await expect(historyMeta()).rejects.toThrow();
  await expect(historyRaces("driver", NaN)).rejects.toThrow();
  await expect(historyMetrics([{ irstats_race_id: 1 }])).rejects.toThrow();
});
