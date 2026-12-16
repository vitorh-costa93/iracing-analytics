import { Flag } from "lucide-react";
import { signedNumber } from "./format";
import type { WeekHistoryItem } from "@/lib/week-history";

const shortTracks = new Map([
  ["Silverstone Circuit", "Silverstone"],
  ["Autodromo Nazionale Monza", "Monza"],
  ["Watkins Glen International", "Watkins Glen"],
]);

export default function WeekHistory({ contexts, active, onSelect }: {
  contexts: WeekHistoryItem[];
  active?: string;
  onSelect?: (context: WeekHistoryItem) => void;
}) {
  return (
    <div className="ngo-week-history" role="group" aria-label="Histórico nas pistas da semana">
      {contexts.map(ctx => {
        const races = ctx.races === 0 ? "Sem histórico" : ctx.races === 1 ? "1 corrida" : ctx.races + " corridas";
        const delta = ctx.avg === null ? "—" : signedNumber(ctx.avg, 1);
        const label = [ctx.series, ctx.track, races, "Δ iR médio " + delta].join(" · ");
        const summary = (
          <>
            <span className="ngo-history-category">{ctx.kind === "sf23" ? "SF23" : ctx.series}</span>
            <span className="ngo-history-track">{shortTracks.get(ctx.track) ?? ctx.track}</span>
            <span className="ngo-history-stats"><Flag size={13} aria-hidden="true" />{ctx.races}</span>
            <span className="ngo-history-delta">
              <strong style={{ color: ctx.avg === null ? "var(--ng-muted)" : ctx.avg >= 0 ? "var(--ng-gain)" : "var(--ng-loss)" }}>
                {delta}
              </strong><span>iR</span>
            </span>
          </>
        );
        return onSelect ? (
          <button key={ctx.key} type="button" className="ngo-history-card" data-kind={ctx.kind} title={label} aria-label={label}
            aria-pressed={active === ctx.kind} onClick={() => onSelect(ctx)}>{summary}</button>
        ) : <article key={ctx.key} className="ngo-history-card" data-kind={ctx.kind} title={label} aria-label={label}>{summary}</article>;
      })}
    </div>
  );
}
