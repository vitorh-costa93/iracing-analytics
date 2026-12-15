export type CarHistory = { car: string; races: number; delta: number };

export function summarizeWeekHistory(rows: CarHistory[]) {
  const cars = new Map<string, CarHistory>();
  let races = 0, delta = 0;
  for (const row of rows) {
    if (row.races <= 0) continue;
    const previous = cars.get(row.car);
    cars.set(row.car, {
      car: row.car,
      races: (previous?.races ?? 0) + row.races,
      delta: (previous?.delta ?? 0) + row.delta,
    });
    races += row.races;
    delta += row.delta;
  }
  return {
    races, avg: races >= 2 ? delta / races : null,
    cars: [...cars.values()].sort((a, b) => b.races - a.races || a.car.localeCompare(b.car, "pt-BR")),
  };
}
