import { signedNumber } from "./format";
import type { WeekHistoryItem } from "@/lib/week-history";

export default function WeekHistory({ contexts, active, onSelect }: {
  contexts: WeekHistoryItem[];
  active?: string;
  onSelect?: (context: WeekHistoryItem) => void;
}) {
  return (
    <div className="ngo-week-history" role="group" aria-label="Histórico nas pistas da semana">
      {contexts.map(ctx => {
        const summary = (
          <>
            <span className="ngo-history-category">{ctx.series}</span>
            <span className="ngo-history-track">{ctx.track}</span>
            <span className="ngo-history-stats">
              <span>{ctx.races === 0 ? "Sem histórico" : ctx.races === 1 ? "1 corrida" : ctx.races + " corridas"}</span>
              <span className="ngo-history-delta">
                <strong style={{ color: ctx.avg === null ? "var(--ng-muted)" : ctx.avg >= 0 ? "var(--ng-gain)" : "var(--ng-loss)" }}>
                  {ctx.avg === null ? "—" : signedNumber(ctx.avg, 1)}
                </strong>
                Δ iR médio
              </span>
            </span>
          </>
        );
        return onSelect ? (
          <button key={ctx.key} type="button" className="ngo-history-card" data-kind={ctx.kind}
            aria-pressed={active === ctx.kind} onClick={() => onSelect(ctx)}>{summary}</button>
        ) : <article key={ctx.key} className="ngo-history-card" data-kind={ctx.kind}>{summary}</article>;
      })}
    </div>
  );
}
