import { signedNumber } from "./format";
import type { EmbeddedWeekContext } from "../ActiveWeekTelemetry";

function Delta({ value }: { value: number }) {
  return <strong style={{ color: value === 0 ? "var(--ng-text)" : value > 0 ? "var(--ng-gain)" : "var(--ng-loss)" }}>{signedNumber(value, 1)}</strong>;
}

function raceCount(count: number) {
  return count === 1 ? "1 corrida" : count + " corridas";
}

export default function WeekHistory({ contexts }: { contexts: EmbeddedWeekContext[] }) {
  return (
    <section className="ngo-week-history" aria-label="Histórico nas pistas da semana">
      <div className="ngo-history-heading">Histórico nas pistas da semana <span>Δ iRating médio</span></div>
      {contexts.map(ctx => (
        <article key={ctx.key} className="ngo-history-card" data-formula={ctx.isFormula}>
          <header>
            <div>
              <div className="ngo-history-series">{ctx.series}</div>
              <h3>{ctx.track}</h3>
            </div>
            <div className="ngo-history-total">
              {ctx.avg !== null && <Delta value={ctx.avg} />}
              <span>{ctx.races ? raceCount(ctx.races) : "Sem histórico"}</span>
            </div>
          </header>
          {ctx.cars.length > 0 && (
            <ul>
              {ctx.cars.map(item => (
                <li key={item.car}>
                  <span>{item.car}</span>
                  <span>{raceCount(item.races)}</span>
                  {item.races >= 2 ? <Delta value={item.delta / item.races} /> : <span aria-label="Amostra insuficiente">—</span>}
                </li>
              ))}
            </ul>
          )}
        </article>
      ))}
    </section>
  );
}
