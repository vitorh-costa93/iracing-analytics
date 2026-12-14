import { expect, it } from "vitest";
import { coversWholeSeason, telemetryWindow, testWeekPriority } from "./telemetry-season";

const outgoing = { season_id: 35, season_name: "2026 Season 4", season_start: "2026-09-15T00:00:00Z" };
const next = { season_id: 36, season_name: "2027 Season 1", season_start: "2026-12-15T00:00:00Z" };
const reset = Date.parse(next.season_start);

it("includes test week and switches at the official reset even without a new race", () => {
  expect(telemetryWindow([outgoing, next], reset - 1)).toMatchObject({ id: "35", week: 13, end: reset });
  expect(telemetryWindow([next, outgoing], reset)).toMatchObject({ id: "36", week: 1 });
  expect(telemetryWindow([outgoing], reset)).toBeNull();
  expect(telemetryWindow([next], reset - 1)).toBeNull();
  expect(telemetryWindow([outgoing], reset - 7 * 86400000 - 1)?.week).toBe(12);
});

it("prioritizes recent test tracks only with two eligible cars in the active season", () => {
  const window = telemetryWindow([outgoing, next], reset - 1);
  const cars = new Set([1, 2]);
  const laps = new Map([[1, [{ startTime: "2026-12-08T00:00:00Z" }]], [2, [{ startTime: next.season_start }]]]);
  expect(testWeekPriority(window, "35", cars, laps)).toBe(0);
  laps.get(2)!.push({ startTime: "2026-12-14T12:00:00Z" });
  expect(testWeekPriority(window, "35", cars, laps)).toBe(Date.parse("2026-12-14T12:00:00Z"));
  expect(testWeekPriority(window, "34", cars, laps)).toBe(0);
  expect(testWeekPriority(window, null, cars, laps)).toBe(0);
  expect(testWeekPriority(window, "35", new Set([1]), laps)).toBe(0);
});

it("requires the entire season including laps with unknown dates to match a single week", () => {
  const weeks = [{ weekNumber: 13, lapCount: 19 }];
  expect(coversWholeSeason(weeks, 19, 13)).toBe(true);
  expect(coversWholeSeason(weeks, 20, 13)).toBe(false);
  expect(coversWholeSeason(weeks, 19, 12)).toBe(false);
  expect(coversWholeSeason([...weeks, { weekNumber: 1, lapCount: 2 }], 21, 13)).toBe(false);
});
