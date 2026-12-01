"use client";

import { useId, type MouseEvent, type ReactNode } from "react";
import { SPARK_H, SPARK_W, linePoints, sparkBars, sparkRange, stepPath } from "@/lib/sparkline";
import { Chip } from "./Chip";
import { useCountUpDisplay } from "./use-count-up";

export type KpiCategory = "sports" | "formula" | "road";
export type KpiTone = "gain" | "loss" | "neutral";

/** Minigráfico opcional do KpiCard, nos três formatos do mockup:
 * - `lines`: série atual sólida na cor da categoria + anterior tracejada (#5C6A9E), mesma escala;
 * - `steps`: contagem acumulada em degraus (vitórias);
 * - `bars`: ganho/perda por corrida (sequência), verde/vermelho. */
export type KpiSparkline =
  | { kind: "lines"; current: ReadonlyArray<number | null>; previous?: ReadonlyArray<number | null>; count?: number }
  | { kind: "steps"; values: ReadonlyArray<number>; count?: number }
  | { kind: "bars"; values: ReadonlyArray<number> };

const CATEGORY_COLOR: Record<KpiCategory, string> = { sports: "var(--ng-sports)", formula: "var(--ng-formula)", road: "var(--ng-road)" };
const PREVIOUS_COLOR = "#5C6A9E";

function areaFromPoints(pts: string): string | null {
  const parts = pts.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return null;
  const firstX = parts[0].split(",")[0];
  const lastX = parts[parts.length - 1].split(",")[0];
  return `M${parts.join("L")}L${lastX},${SPARK_H}L${firstX},${SPARK_H}Z`;
}

function lastCoord(pts: string): { x: number; y: number } | null {
  const parts = pts.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return null;
  const [x, y] = parts[parts.length - 1].split(",").map(Number);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

function Sparkline({ spark, category }: { spark: KpiSparkline; category: KpiCategory }) {
  const gradId = useId().replace(/:/g, "");
  const color = CATEGORY_COLOR[category];
  let body: ReactNode = null;
  if (spark.kind === "lines") {
    const [lo, hi] = sparkRange(spark.previous ? [spark.current, spark.previous] : [spark.current]);
    const count = spark.count ?? Math.max(spark.current.length, spark.previous?.length ?? 0);
    const curPts = linePoints(spark.current, lo, hi, count);
    const areaD = areaFromPoints(curPts);
    const end = lastCoord(curPts);
    body = (
      <>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {areaD && <path d={areaD} fill={`url(#${gradId})`} />}
        {spark.previous && <polyline points={linePoints(spark.previous, lo, hi, count)} fill="none" stroke={PREVIOUS_COLOR} strokeWidth={1.8} strokeLinejoin="round" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />}
        <polyline className="ng-spark-line" points={curPts} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        {end && (
          <>
            <circle className="ng-spark-beacon" cx={end.x} cy={end.y} r={4} fill={color} fillOpacity={0.32} />
            <circle cx={end.x} cy={end.y} r={2.2} fill={color} />
          </>
        )}
      </>
    );
  } else if (spark.kind === "steps") {
    const d = stepPath(spark.values, spark.count);
    const areaD = d ? `${d}L${SPARK_W},${SPARK_H}L0,${SPARK_H}Z` : null;
    body = (
      <>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.24" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {areaD && <path d={areaD} fill={`url(#${gradId})`} />}
        <path className="ng-spark-line" d={d} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </>
    );
  } else {
    body = sparkBars(spark.values).map((bar, index) => (
      <rect key={index} x={bar.x} y={bar.y} width={12} height={bar.h} rx={2} fill={bar.positive ? "var(--ng-gain)" : "var(--ng-loss)"} fillOpacity={0.92} />
    ));
  }
  return <svg className="ng-kpi-spark" viewBox={`0 0 ${SPARK_W} ${SPARK_H}`} preserveAspectRatio="none" aria-hidden>{body}</svg>;
}

/** KpiCard do mockup (B.dc.html): barrinha vertical de 4px na cor da categoria dentro do cartão, à
 * esquerda (revisão aprovada 25/09/2026, substituiu a borda superior), rótulo 12px em caixa
 * alta, valor Chakra 30px, selo opcional (Safety Rating), tendência colorida, minigráfico opcional e
 * descrição apagada. Altura fixa de 168px como no mockup; `autoHeight` libera para usos sem gráfico. */
export function KpiCard({ category, label, value, badge, trend, trendTone = "neutral", sparkline, description, autoHeight, title }: {
  category: KpiCategory;
  label: ReactNode;
  value: ReactNode;
  badge?: ReactNode;
  trend?: ReactNode;
  trendTone?: KpiTone;
  sparkline?: KpiSparkline;
  description?: ReactNode;
  autoHeight?: boolean;
  title?: string;
}) {
  const animatedValue = useCountUpDisplay(value);

  function handleMouseMove(e: MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    e.currentTarget.style.setProperty("--mx", `${Math.round(x)}px`);
    e.currentTarget.style.setProperty("--my", `${Math.round(y)}px`);
    const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduced && rect.width > 0 && rect.height > 0) {
      const rx = ((0.5 - y / rect.height) * 5).toFixed(2);
      const ry = ((x / rect.width - 0.5) * 5).toFixed(2);
      e.currentTarget.style.setProperty("--rx", `${rx}deg`);
      e.currentTarget.style.setProperty("--ry", `${ry}deg`);
      e.currentTarget.style.setProperty("--ty", "-3px");
    }
  }

  function handleMouseLeave(e: MouseEvent<HTMLDivElement>) {
    e.currentTarget.style.setProperty("--rx", "0deg");
    e.currentTarget.style.setProperty("--ry", "0deg");
    e.currentTarget.style.setProperty("--ty", "0px");
  }

  return (
    <div className="ng-kpi" data-category={category} data-auto-height={autoHeight ? "" : undefined} title={title} onMouseMove={handleMouseMove} onMouseLeave={handleMouseLeave}>
      <span className="ng-kpi-accent" aria-hidden />
      <div className="ng-kpi-label">{label}</div>
      <div className="ng-kpi-value-row">
        <div className="ng-kpi-value">{animatedValue}</div>
        {badge !== undefined && badge !== null && badge !== "" && <Chip variant="solid" license={licenseLetter(String(badge))} title="Safety Rating (iRacing)">{badge}</Chip>}
      </div>
      {trend !== undefined && <div className="ng-kpi-trend" data-tone={trendTone}>{trend}</div>}
      {sparkline && <Sparkline spark={sparkline} category={category} />}
      {description !== undefined && <div className="ng-kpi-desc">{description}</div>}
    </div>
  );
}

/** Cabeçalho de grupo de KPIs ("■ SPORTS CAR"). */
export function CategoryHeading({ category, children }: { category: KpiCategory; children: ReactNode }) {
  return (
    <div className="ng-category-heading">
      <span className="ng-category-swatch" data-category={category} />
      {children}
    </div>
  );
}

/** "A 3.29" -> "A": letra da classe de licença do iRacing (Rookie/D/C/B/A/Pro). */
function licenseLetter(badge: string) {
  const letter = badge.trim().charAt(0).toUpperCase();
  return "RDCBAP".includes(letter) ? letter : "A";
}
