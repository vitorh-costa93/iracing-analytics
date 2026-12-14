"use client";

import { CalendarDays } from "lucide-react";
import { fetchPanel, usePanelRevision } from "@/lib/panel-cache";

import { useEffect, useMemo, useRef, useState } from "react";
import { KpiCard, Panel, SegmentedControl, SelectPill, SkeletonPanel, StatePanel } from "@/components/ui";
import { DeltaByContext, GapToWinner, gapOverall, type RankingItem, type WinnerGapItem } from "@/components/overview/PerformancePanels";
import { signedNumber } from "@/components/overview/format";
import type { LeftOnTable } from "@/lib/debrief-field";

type HistoricalRow = {
  ratingCategory: "formula_car" | "sports_car" | "road";
  carClass: string | null;
  car: string;
  track: string;
  races: number;
  delta: number;
  avgDelta: number;
};

type HistoryPayload = {
  status: string;
  seasons: Array<{ id: string; name: string }>;
  historical: HistoricalRow[];
  winnerGapBySegment: {
    sf: WinnerGapItem[];
    gt3: { track: WinnerGapItem[]; car: WinnerGapItem[] };
    imsa: Record<"all" | "GTP" | "LMP2", { track: WinnerGapItem[]; car: WinnerGapItem[] }>;
  };
  fieldSummary: {
    races: number;
    residualAvg: number | null;
    residualRaces: number;
    permanencePct: number | null;
    early: number;
    paceTopPct: number | null;
    leftOnTable: LeftOnTable;
  };
};

type Segment = "sf" | "gt3" | "imsa";
type RankingMode = "track" | "car";
type ImsaClass = "all" | "GTP" | "LMP2";

function aggregateRows(rows: HistoricalRow[], key: "car" | "track", includeGroup = false): RankingItem[] {
  const map = new Map<string, RankingItem>();
  for (const row of rows) {
    const label = row[key];
    const group = includeGroup ? row.carClass : null;
    const mapKey = `${group ?? ""}::${label}`;
    const current = map.get(mapKey) ?? { label, delta: 0, races: 0, group, avgDelta: 0 };
    current.delta += row.delta;
    current.races += row.races;
    map.set(mapKey, current);
  }
  for (const item of map.values()) item.avgDelta = item.races > 0 ? item.delta / item.races : 0;
  return [...map.values()].filter((item) => item.races >= 2).sort((a, b) => b.avgDelta - a.avgDelta);
}

function perKmText(v: number) {
  return `${v > 0 ? "+" : ""}${v.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })} s/km`;
}

export default function HistoryView() {
  const [data, setData] = useState<HistoryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [segment, setSegment] = useState<Segment>("gt3");
  const [mode, setMode] = useState<RankingMode>("track");
  const [imsaClass, setImsaClass] = useState<ImsaClass>("all");
  const [seasonId, setSeasonId] = useState<string>("all");
  const [hoveredDot, setHoveredDot] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const matrixRef = useRef<SVGSVGElement | null>(null);
  const [matrixSize, setMatrixSize] = useState<{ w: number; h: number }>({ w: 600, h: 240 });

  const revision = usePanelRevision();
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    fetchPanel(`/api/telemetry/history?seasonId=${encodeURIComponent(seasonId)}&segment=${segment}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok || json.status === "error") throw new Error(json.message ?? "Erro ao carregar histórico");
        if (alive) setData(json);
      })
      .catch((err) => alive && setError(err instanceof Error ? err.message : "Erro ao carregar histórico"))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [revision, seasonId, segment, retry]);

  useEffect(() => {
    const el = matrixRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (w >= 200 && h >= 140) setMatrixSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [loading, data]);

  const activeMode: RankingMode = segment === "sf" ? "track" : mode;

  const { perfItems, perfItemsPlain, totalRaces, gapItems } = useMemo(() => {
    if (!data) return { perfItems: [], perfItemsPlain: [], totalRaces: 0, gapItems: [] };
    const filtered = segment === "sf"
      ? data.historical.filter((r) => /super formula sf23/i.test(r.car))
      : segment === "gt3"
      ? data.historical.filter((r) => r.carClass === "GT3")
      : data.historical.filter((r) => (r.carClass === "GTP" || r.carClass === "LMP2") && (activeMode !== "track" || imsaClass === "all" || r.carClass === imsaClass));

    const total = filtered.reduce((sum, r) => sum + r.races, 0);
    const items = aggregateRows(filtered, activeMode, segment === "imsa");
    const plain = aggregateRows(filtered, activeMode, false);
    const seg = data.winnerGapBySegment;
    const gaps = (segment === "sf" ? seg?.sf
      : segment === "gt3" ? seg?.gt3?.[activeMode]
      : seg?.imsa?.[activeMode === "track" ? imsaClass : "all"]?.[activeMode]) ?? [];
    return { perfItems: items, perfItemsPlain: plain, totalRaces: total, gapItems: gaps };
  }, [data, segment, activeMode, imsaClass]);

  const quadrantPoints = useMemo(() => {
    const gapMap = new Map<string, WinnerGapItem>();
    for (const g of gapItems) gapMap.set(g.track, g);
    const points: Array<{ label: string; gapPerKm: number; avgDelta: number; races: number }> = [];
    for (const p of perfItemsPlain) {
      const g = gapMap.get(p.label);
      if (!g) continue;
      const metric = g.avgGapPerKm ?? g.avgGapPct;
      points.push({ label: p.label, gapPerKm: metric, avgDelta: p.avgDelta, races: p.races });
    }
    return points;
  }, [perfItemsPlain, gapItems]);

  if (loading && !data) return <SkeletonPanel cards={3} rows={4} label="Carregando histórico completo do iRacing…" />;
  if (error || !data) return <StatePanel tone="error" title="Não foi possível carregar o histórico" description={error ?? "Histórico indisponível."} onRetry={() => setRetry((n) => n + 1)} />;

  const field = data.fieldSummary;
  const segLabel = segment === "sf" ? "SUPER FORMULA 23" : segment === "gt3" ? "GT3" : "IMSA GTP / LMP2";
  const avgGapKm = gapItems.length ? gapOverall(gapItems) : null;
  const seasonLabel = seasonId === "all" ? "todo o histórico" : (data.seasons.find((s) => s.id === seasonId)?.name ?? "season");

  const mw = matrixSize.w, mh = matrixSize.h;
  const mx0 = 24, mx1 = mw - 18, my0 = 20, my1 = mh - 24, midY = Math.round((my0 + my1) / 2);
  const maxGapKm = Math.max(0.15, ...quadrantPoints.map((p) => p.gapPerKm));
  const minGapKm = Math.min(0, ...quadrantPoints.map((p) => p.gapPerKm));
  const midGapKm = (minGapKm + maxGapKm) / 2;
  const maxAbsDelta = Math.max(15, ...quadrantPoints.map((p) => Math.abs(p.avgDelta)));
  const qX = (g: number) => mx0 + ((maxGapKm - g) / Math.max(0.01, maxGapKm - minGapKm)) * (mx1 - mx0);
  const qY = (d: number) => midY - (d / maxAbsDelta) * ((my1 - my0) / 2 - 12);
  const hovered = quadrantPoints.find((p) => p.label === hoveredDot) ?? null;

  // Greedy collision avoidance: only show permanent labels when they don't overlap already-placed labels;
  // all points remain inspectable via hover tooltip.
  const placedLabels: Array<{ x: number; y: number }> = [];
  const labeledSet = new Set<string>();
  const prioritized = [...quadrantPoints].sort((a, b) => Math.abs(b.avgDelta) - Math.abs(a.avgDelta));
  for (const pt of prioritized) {
    const cx = qX(pt.gapPerKm);
    const cy = qY(pt.avgDelta);
    if (placedLabels.some((p) => Math.abs(p.x - cx) < 96 && Math.abs(p.y - cy) < 20)) continue;
    placedLabels.push({ x: cx, y: cy });
    labeledSet.add(pt.label);
    if (placedLabels.length >= 6) break;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <div className="ngo-perf-head">
        <div className="ngo-perf-controls ng-filter-bar">
          <SegmentedControl
            ariaLabel="Segmento histórico"
            value={segment}
            onChange={setSegment}
            options={[
              { value: "sf", label: "Super Formula 23" },
              { value: "gt3", label: "GT3" },
              { value: "imsa", label: "IMSA GTP / LMP2" },
            ]}
          />
          {segment !== "sf" && (
            <SegmentedControl
              ariaLabel="Agrupar por"
              value={activeMode}
              onChange={setMode}
              options={[
                { value: "track", label: "Por Pista" },
                { value: "car", label: "Por Carro" },
              ]}
            />
          )}
          {segment === "imsa" && activeMode === "track" && (
            <SegmentedControl
              ariaLabel="Classe IMSA"
              value={imsaClass}
              onChange={setImsaClass}
              options={[
                { value: "all", label: "Todos" },
                { value: "GTP", label: "GTP" },
                { value: "LMP2", label: "LMP2" },
              ]}
            />
          )}
          {data.seasons.length > 0 && (
            <SelectPill
              icon={CalendarDays} ariaLabel="Filtrar por season" label="Temporada"
              value={seasonId}
              onChange={setSeasonId}
              options={[
                { value: "all", label: "Todas as seasons (Histórico)" },
                ...data.seasons.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
          )}
        </div>
      </div>

      {/* 3 KPIs consistentes com o Night Grid (autoHeight para cards sem sparkline) */}
      <div className="ngo-kpi-grid">
        <KpiCard
          autoHeight
          category={segment === "sf" ? "formula" : "sports"}
          label="Corridas no histórico"
          value={totalRaces.toLocaleString("pt-BR")}
          trend={`${segLabel} · ${seasonLabel}`}
          trendTone="neutral"
        />
        <KpiCard
          autoHeight
          category={segment === "sf" ? "formula" : "sports"}
          label="Realizado vs. Esperado"
          value={field.residualAvg === null ? "—" : signedNumber(field.residualAvg, 1)}
          trend={`Média/corrida vs. Elo (${field.residualRaces} corr. com campo)`}
          trendTone={field.residualAvg === null || field.residualAvg === 0 ? "neutral" : field.residualAvg > 0 ? "gain" : "loss"}
        />
        <KpiCard
          autoHeight
          category={segment === "sf" ? "formula" : "sports"}
          label="Taxa de conclusão"
          value={field.permanencePct != null ? `${field.permanencePct}%` : "—"}
          trend={`${field.early} saída(s) antecipada(s) · deixado: ${field.leftOnTable.total > 0 ? `-${field.leftOnTable.total} iR` : "0 iR"}`}
          trendTone={field.permanencePct != null && field.permanencePct < 80 ? "loss" : "gain"}
        />
      </div>

      {/* Medida 1 & Medida 2 com linhas compactas e mesma altura */}
      <div className="ngo-perf-grid ng-hist-perf ng-hist-row">
        <Panel
          kicker={`MEDIDA 1 · ${segLabel}`}
          title={`Média de Δ iRating por ${activeMode === "car" ? "carro" : "pista"}`}
          titleSize="sm"
          as="article"
          subtitle="5 maiores ganhos e 5 maiores perdas (mín. 2 corridas)"
        >
          <DeltaByContext items={perfItems} kind={activeMode} />
        </Panel>
        <Panel
          kicker={`MEDIDA 2 · ${segLabel} · GAP NORMALIZADO POR KM`}
          title={`Sua melhor volta vs. melhor da classe (s/km), por ${activeMode === "car" ? "carro" : "pista"}`}
          titleSize="sm"
          as="article"
          subtitle={`Gap em s ÷ extensão em km · 5 menores e 5 maiores${avgGapKm !== null ? ` · média ${perKmText(avgGapKm)}` : ""}`}
        >
          <GapToWinner items={gapItems} kind={activeMode} />
        </Panel>
      </div>

      {/* Matriz Ritmo × Conversão + Sobrevivência com mesma altura */}
      <div className="ngo-perf-grid ng-hist-row">
        <Panel
          kicker="MATRIZ RITMO × CONVERSÃO"
          title="Onde você é rápido vs. onde realmente pontua"
          titleSize="sm"
          as="article"
          subtitle={`Cruza gap (s/km, mais rápido à direita) com Δ médio de iRating · ${seasonLabel}.`}
        >
          {quadrantPoints.length < 2 ? (
            <div className="ngo-empty">Ainda sem pistas/carros suficientes com ambas as métricas neste recorte.</div>
          ) : (
            <svg ref={matrixRef} className="ng-hist-matrix" viewBox={`0 0 ${mw} ${mh}`} role="img" aria-label="Matriz Ritmo versus Conversão em iRating">
              <line x1={mx0} y1={midY} x2={mx1} y2={midY} stroke="var(--ng-axis)" strokeDasharray="4 3" />
              <line x1={qX(midGapKm)} y1={my0} x2={qX(midGapKm)} y2={my1} stroke="var(--ng-axis)" strokeDasharray="4 3" />
              <text x={mx1 - 4} y={my0 + 12} textAnchor="end" fill="var(--ng-gain)" fontSize={10} fontWeight={700}>RÁPIDO &amp; PONTUA</text>
              <text x={mx1 - 4} y={my1 - 6} textAnchor="end" fill="var(--ng-reference)" fontSize={10} fontWeight={700}>RÁPIDO, MAS PERDE iR</text>
              <text x={mx0 + 4} y={my0 + 12} fill="var(--ng-caution)" fontSize={10} fontWeight={700}>SOBREVIVENTE</text>
              <text x={mx0 + 4} y={my1 - 6} fill="var(--ng-loss)" fontSize={10} fontWeight={700}>PONTO CEGO</text>
              {quadrantPoints.map((pt) => {
                const cx = qX(pt.gapPerKm);
                const cy = qY(pt.avgDelta);
                const active = hoveredDot === pt.label;
                const fill = pt.avgDelta >= 0 ? "var(--ng-gain)" : "var(--ng-loss)";
                const showLabel = labeledSet.has(pt.label) && !active;
                return (
                  <g key={pt.label} className="ng-matrix-pt" tabIndex={0} role="button" aria-label={`${pt.label}: ${perKmText(pt.gapPerKm)}, ${signedNumber(pt.avgDelta, 1)} iRating por corrida`}
                    onMouseEnter={() => setHoveredDot(pt.label)} onMouseLeave={() => setHoveredDot(null)}
                    onFocus={() => setHoveredDot(pt.label)} onBlur={() => setHoveredDot(null)}
                    onClick={() => setHoveredDot((cur) => (cur === pt.label ? null : pt.label))}>
                    <circle cx={cx} cy={cy} r={active ? 7 : 5} fill={fill} fillOpacity={0.9} stroke="var(--ng-bg)" strokeWidth={1.5} />
                    <circle cx={cx} cy={cy} r={14} fill="transparent" />
                    {showLabel && (
                      <text x={cx} y={cy - 9} textAnchor="middle" fill="var(--ng-text-2)" fontSize={10} fontWeight={600}>
                        {pt.label.length > 16 ? pt.label.slice(0, 15) + "…" : pt.label}
                      </text>
                    )}
                  </g>
                );
              })}
              {hovered && (() => {
                const tx = Math.min(Math.max(qX(hovered.gapPerKm) - 103, mx0), mw - 216);
                const ty = Math.max(qY(hovered.avgDelta) - 52, 4);
                return (
                  <g pointerEvents="none">
                    <rect x={tx} y={ty} width={206} height={42} rx={6} fill="var(--ng-header)" stroke="var(--ng-tooltip-border)" />
                    <text x={tx + 10} y={ty + 17} fontSize={11} fontWeight={600} fill="var(--ng-text)">{hovered.label}</text>
                    <text x={tx + 10} y={ty + 33} fontSize={10} fill="var(--ng-muted)">{perKmText(hovered.gapPerKm)} · {signedNumber(hovered.avgDelta, 1)} iR/corr ({hovered.races})</text>
                  </g>
                );
              })()}
              <text x={Math.round((mx0 + mx1) / 2)} y={mh - 4} textAnchor="middle" fill="var(--ng-soft)" fontSize={10}>← Maior gap (s/km) · Menor gap (s/km) →</text>
            </svg>
          )}
        </Panel>

        <Panel
          kicker="SOBREVIVÊNCIA &amp; IRATING DEIXADO NA PISTA"
          title={`Onde o iRating escapou (${seasonLabel})`}
          titleSize="sm"
          as="article"
          subtitle={`Base: ${field.races} corridas oficiais no recorte.`}
        >
          <div className="ng-hist-stack">
            <div className="ngo-kpi-grid">
              <div className="ng-hist-stat">
                <div className="ng-hist-stat-label">Ritmo no grid</div>
                <div className="ng-hist-stat-val">
                  {field.paceTopPct != null ? `Top ${field.paceTopPct}%` : "—"}
                </div>
              </div>
              <div className="ng-hist-stat">
                <div className="ng-hist-stat-label">Saídas precoces</div>
                <div className="ng-hist-stat-val" data-tone={field.early > 0 ? "loss" : "gain"}>
                  {field.early}
                </div>
              </div>
              <div className="ng-hist-stat">
                <div className="ng-hist-stat-label">Deixado na pista</div>
                <div className="ng-hist-stat-val" data-tone="loss">
                  {field.leftOnTable.total > 0 ? `-${field.leftOnTable.total} iR` : "0 iR"}
                </div>
              </div>
            </div>
            {field.leftOnTable.top.slice(0, 4).map((r) => (
              <div key={`${r.date}-${r.track}`} className="ng-hist-left-row">
                <span className="ng-hist-left-ctx"><strong>{r.track}</strong> · {r.car}</span>
                <span className="ng-hist-left-val">esp {signedNumber(r.expected)} → real {signedNumber(r.real)}</span>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}
