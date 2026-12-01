"use client";

import { useId, useState, type MouseEvent, type ReactNode } from "react";
import { SPARK_H, SPARK_W, linePoints, sparkBars, sparkRange, stepPath } from "@/lib/sparkline";
import { Chip } from "./Chip";
import { useCountUpDisplay } from "./use-count-up";

export type KpiCategory = "sports" | "formula" | "road";
export type KpiTone = "gain" | "loss" | "neutral";

/** Minigráfico opcional do KpiCard, nos três formatos do mockup:
 * - `lines`: série atual sólida na cor da categoria + anterior tracejada (#5C6A9E), mesma escala;
 * - `steps`: contagem acumulada em degraus (vitórias);
 * - `bars`: ganho/perda por corrida (sequência), verde/vermelho. */
export type KpiSparkDetail = { title: string; subtitle?: string; tone?: KpiTone } | string;

export type KpiSparkline =
  | { kind: "lines"; current: ReadonlyArray<number | null>; previous?: ReadonlyArray<number | null>; count?: number; details?: ReadonlyArray<KpiSparkDetail> }
  | { kind: "steps"; values: ReadonlyArray<number>; count?: number; details?: ReadonlyArray<KpiSparkDetail> }
  | { kind: "bars"; values: ReadonlyArray<number>; details?: ReadonlyArray<KpiSparkDetail> };

const CATEGORY_COLOR: Record<KpiCategory, string> = { sports: "var(--ng-sports)", formula: "var(--ng-formula)", road: "var(--ng-road)" };
const PREVIOUS_COLOR = "#5C6A9E";
const SPARK_PAD = 3;

function sparkX(index: number, count: number) {
  return count <= 1 ? SPARK_W / 2 : (index * SPARK_W) / (count - 1);
}

function sparkY(value: number, lo: number, hi: number) {
  return SPARK_H - SPARK_PAD - ((value - lo) / (hi - lo || 1)) * (SPARK_H - 2 * SPARK_PAD);
}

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

function Sparkline({
  spark,
  category,
  hoveredIdx,
  onHoverIndex,
}: {
  spark: KpiSparkline;
  category: KpiCategory;
  hoveredIdx: number | null;
  onHoverIndex: (idx: number | null) => void;
}) {
  const gradId = useId().replace(/:/g, "");
  const color = CATEGORY_COLOR[category];
  let body: ReactNode = null;
  let itemCount = 0;

  if (spark.kind === "lines") {
    const [lo, hi] = sparkRange(spark.previous ? [spark.current, spark.previous] : [spark.current]);
    const count = spark.count ?? Math.max(spark.current.length, spark.previous?.length ?? 0);
    itemCount = count;
    const curPts = linePoints(spark.current, lo, hi, count);
    const areaD = areaFromPoints(curPts);
    const end = lastCoord(curPts);
    const hx = hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < count ? sparkX(hoveredIdx, count) : null;
    const hCur = hoveredIdx !== null ? spark.current[hoveredIdx] ?? null : null;
    const hPrev = hoveredIdx !== null && spark.previous ? spark.previous[hoveredIdx] ?? null : null;
    body = (
      <>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.24" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {areaD && <path d={areaD} fill={`url(#${gradId})`} />}
        {spark.previous && <polyline points={linePoints(spark.previous, lo, hi, count)} fill="none" stroke={PREVIOUS_COLOR} strokeWidth={1.8} strokeLinejoin="round" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />}
        <polyline className="ng-spark-line" points={curPts} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        {end && hoveredIdx === null && (
          <>
            <circle className="ng-spark-beacon" cx={end.x} cy={end.y} r={4} fill={color} fillOpacity={0.32} />
            <circle cx={end.x} cy={end.y} r={2.2} fill={color} />
          </>
        )}
        {hx !== null && (
          <>
            <line x1={hx} x2={hx} y1={0} y2={SPARK_H} stroke="var(--ng-text)" strokeOpacity={0.28} strokeWidth={1} strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
            {hPrev !== null && Number.isFinite(hPrev) && <circle cx={hx} cy={sparkY(hPrev, lo, hi)} r={2.4} fill={PREVIOUS_COLOR} stroke="var(--ng-card)" strokeWidth={1} />}
            {hCur !== null && Number.isFinite(hCur) && <circle cx={hx} cy={sparkY(hCur, lo, hi)} r={3.2} fill={color} stroke="#FFFFFF" strokeWidth={1.2} />}
          </>
        )}
      </>
    );
  } else if (spark.kind === "steps") {
    const d = stepPath(spark.values, spark.count);
    const count = spark.count ?? spark.values.length;
    itemCount = spark.values.length;
    const max = Math.max(...spark.values, 1);
    const areaD = d ? `${d}L${SPARK_W},${SPARK_H}L0,${SPARK_H}Z` : null;
    const hx = hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < spark.values.length ? sparkX(hoveredIdx, count) : null;
    const hy = hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < spark.values.length ? sparkY(spark.values[hoveredIdx], 0, max) : null;
    body = (
      <>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.22" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {areaD && <path d={areaD} fill={`url(#${gradId})`} />}
        <path className="ng-spark-line" d={d} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" />
        {hx !== null && hy !== null && (
          <>
            <line x1={hx} x2={hx} y1={0} y2={SPARK_H} stroke="var(--ng-text)" strokeOpacity={0.28} strokeWidth={1} strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
            <circle cx={hx} cy={hy} r={3.2} fill={color} stroke="#FFFFFF" strokeWidth={1.2} />
          </>
        )}
      </>
    );
  } else {
    const bars = sparkBars(spark.values);
    itemCount = bars.length;
    body = bars.map((bar, index) => {
      const isActive = hoveredIdx === index;
      const opacity = hoveredIdx === null ? 0.92 : isActive ? 1 : 0.32;
      return (
        <rect
          key={index}
          x={bar.x}
          y={bar.y}
          width={12}
          height={bar.h}
          rx={2}
          fill={bar.positive ? "var(--ng-gain)" : "var(--ng-loss)"}
          fillOpacity={opacity}
          stroke={isActive ? "rgba(255, 255, 255, 0.7)" : "none"}
          strokeWidth={isActive ? 0.8 : 0}
        />
      );
    });
  }

  function handleMove(e: MouseEvent<SVGSVGElement>) {
    if (itemCount <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    if (spark.kind === "bars") {
      const svgX = ratio * SPARK_W;
      const idx = Math.max(0, Math.min(itemCount - 1, Math.floor((svgX - 2) / 16.6)));
      onHoverIndex(idx);
    } else {
      const idx = itemCount <= 1 ? 0 : Math.round(ratio * (itemCount - 1));
      onHoverIndex(idx);
    }
  }

  const rawDetail = hoveredIdx !== null ? spark.details?.[hoveredIdx] : undefined;
  const detail = rawDetail ? (typeof rawDetail === "string" ? { title: rawDetail } : rawDetail) : null;
  const pct =
    hoveredIdx !== null && itemCount > 0
      ? spark.kind === "bars"
        ? Math.max(0, Math.min(100, ((hoveredIdx * 16.6 + 8) / SPARK_W) * 100))
        : itemCount <= 1
          ? 50
          : Math.max(0, Math.min(100, (hoveredIdx / (itemCount - 1)) * 100))
      : 50;
  const align = pct < 26 ? "left" : pct > 74 ? "right" : "center";

  return (
    <div className="ng-kpi-spark-wrap">
      <svg
        className="ng-kpi-spark"
        viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
        preserveAspectRatio="none"
        aria-hidden
        onMouseMove={handleMove}
        onMouseLeave={() => onHoverIndex(null)}
      >
        {body}
      </svg>
      {detail && (
        <div
          className="ng-kpi-tip"
          data-align={align}
          role="tooltip"
          style={align === "center" ? { left: `${pct.toFixed(1)}%` } : undefined}
        >
          <div className="ng-kpi-tip-title" data-tone={detail.tone}>{detail.title}</div>
          {detail.subtitle && <div className="ng-kpi-tip-sub">{detail.subtitle}</div>}
        </div>
      )}
    </div>
  );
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
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  return (
    <div className="ng-kpi" data-category={category} data-auto-height={autoHeight ? "" : undefined} title={title}>
      <span className="ng-kpi-accent" aria-hidden />
      <div className="ng-kpi-label">{label}</div>
      <div className="ng-kpi-value-row">
        <div className="ng-kpi-value">{animatedValue}</div>
        {badge !== undefined && badge !== null && badge !== "" && <Chip variant="solid" license={licenseLetter(String(badge))} title="Safety Rating (iRacing)">{badge}</Chip>}
      </div>
      {trend !== undefined && <div className="ng-kpi-trend" data-tone={trendTone}>{trend}</div>}
      {sparkline && <Sparkline spark={sparkline} category={category} hoveredIdx={hoveredIdx} onHoverIndex={setHoveredIdx} />}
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
