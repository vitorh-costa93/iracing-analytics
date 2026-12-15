import { expect, it } from "vitest";
import { summarizeWeekHistory } from "./week-history";

it("combines a car across rating categories and weights the average by race count", () => {
  const rows = [
    { car: "Honda", races: 33, delta: 31 },
    { car: "Toyota", races: 7, delta: -50 },
    { car: "Honda", races: 1, delta: 10 },
  ];
  const result = summarizeWeekHistory(rows);
  expect(result.cars).toEqual([{ car: "Honda", races: 34, delta: 41 }, rows[1]]);
  expect(result.races).toBe(41);
  expect(result.avg).toBeCloseTo(-9 / 41);
  expect(rows[0].races).toBe(33);
});

it("keeps the scheduled context without inventing a trend for zero or one race", () => {
  expect(summarizeWeekHistory([])).toEqual({ cars: [], avg: null, races: 0 });
  const single = { car: "A", races: 1, delta: 7 };
  expect(summarizeWeekHistory([single])).toEqual({ cars: [single], avg: null, races: 1 });
});
