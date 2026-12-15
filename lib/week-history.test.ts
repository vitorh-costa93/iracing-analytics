import { expect, it } from "vitest";
import { summarizeWeekHistory } from "./week-history";

const event = (kind: string, track: string) => ({ kind, track, matches: (row: { track: string }) => row.track === track });
const gt3 = event("gt3", "Monza");

it("shows the three categories in a fixed order, grouping cars and ignoring duplicate events", () => {
  const result = summarizeWeekHistory([gt3, event("imsa", "Watkins Glen"), gt3, event("sf23", "Silverstone")], [
    { track: "Monza", car: "McLaren", races: 6, delta: -92 },
    { track: "Monza", car: "Ferrari", races: 2, delta: 19 },
    { track: "Spa", car: "Ferrari", races: 1, delta: 100 },
  ]);
  expect(result.map(item => item.series)).toEqual(["Super Formula", "GT3", "IMSA"]);
  expect(result[1]).toMatchObject({ track: "Monza", races: 8, avg: -73 / 8 });
  expect(result[0]).toMatchObject({ track: "Silverstone", races: 0, avg: null });
});

it("keeps the race count without publishing an average for a single race", () => {
  const result = summarizeWeekHistory([gt3], [{ track: "Monza", races: 1, delta: 7 }]);
  expect(result[0]).toMatchObject({ races: 1, avg: null });
});
