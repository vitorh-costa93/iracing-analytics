"use client";

import WeekHistory from "./overview/WeekHistory";
import type { CarHistory } from "@/lib/week-history";
import { MapPin } from "lucide-react";
import { fetchPanel, usePanelRevision, invalidatePanels } from "@/lib/panel-cache";

import { useCallback, useEffect, useMemo, useState } from "react";
import { detectLapCorners } from "@/lib/lap-corners";
import { trackUiEvent } from "@/lib/track-ui-event";
import { weekLabel } from "@/lib/season-week";
import { formatLapTime, hasCompleteGps, ibtToBestLapCsv, parseTelemetryCsv, traceUsesOvertake, type Trace, type TracePoint } from "@/lib/telemetry-trace";
import { compareLaps } from "@/lib/lap-analysis";
import { detectMicrocorrections, type MicrocorrectionResult } from "@/lib/microcorrections";
import { microLapSummary, microSectionChip } from "@/lib/microcorrection-talk";
import { lapWhenLabel, selectionExplanation } from "@/lib/telemetry-selection";
import { formatSignedSeconds } from "@/lib/engineer-talk";
import { sectionMarkerLabel, type LapCorner } from "@/lib/corner-sequences";
import { Panel, SegmentedControl, SelectPill } from "@/components/ui";
import LapMap, { type LapMapMarker } from "@/components/telemetry/LapMap";
import RepresentativeLapChart, { sectionNameAt } from "@/components/telemetry/RepresentativeLapChart";
import CornerByCorner, { filterSections, isLossSection, type CornerFilter } from "@/components/telemetry/CornerByCorner";
import SectionPopup from "@/components/telemetry/SectionPopup";

/**
 * Telemetry Lab · semana ativa no Night Grid (redesign etapa 3, 25/09/2026; mockups
 * docs/redesign-mockup/Telemetry.dc.html e TelemetryPopup.dc.html).
 *
 * Mesmos dados de antes, Supabase-first: /api/telemetry/active-week (contextos e volta
 * representativa), a telemetria dessa volta e a referência do carro/pista. Nenhuma chamada nova ao
 * Garage61 nem download extra: o gap dos cartões que não estão abertos vem só de um cache local
 * (localStorage) da última vez que aquele contexto foi analisado neste navegador.
 *
 * A análise (lib/lap-analysis.ts) cobre TODOS os trechos de curva, com curvas coladas agrupadas em
 * sequências (lib/corner-sequences.ts), e os textos saem de lib/engineer-talk.ts.
 */
type Combination = {
  key: string;
  label: string;
  car: { id: number; name: string; category?: "sports" | "formula" | null; carClass?: string | null };
  track: { id: number; name: string; variant: string | null };
  sessions: number;
  sessionTypes: number[];
  lapsFound: number;
  bestLap: null | { id: string; lapTime: number; startTime: string; sessionType: number | null; selectionReason: string; telemetryUrl: string };
  noBestLapReason?: "only_overtake_laps" | null;
};

type ActiveWeekData = {
  status: string;
  week: null | { seasonName: string; number: number; start: string; end: string };
  combinations: Combination[];
};

type Reference = { filename: string; uploadedAt: string; csv: string };

const GAP_CACHE_KEY = "ngt-context-gap:v1";
type GapCache = Record<string, { gap: number; reference: string }>;

function readGapCache(): GapCache {
  try { return JSON.parse(window.localStorage.getItem(GAP_CACHE_KEY) ?? "{}") as GapCache; } catch { return {}; }
}
function writeGapCache(cache: GapCache) {
  try { window.localStorage.setItem(GAP_CACHE_KEY, JSON.stringify(cache)); } catch { /* conveniência local apenas */ }
}

/** Detecção de curvas compartilhada com o Race Debrief e a Comparação de carros (lib/lap-corners.ts). */
function detectCorners(points: TracePoint[], trackName: string, trackVariant: string): LapCorner[] {
  return detectLapCorners(points, trackName, trackVariant);
}

/** Contextos com corrida primeiro, depois os com mais sessões e voltas. */
function rankContexts(items: Combination[]) {
  return [...items].sort((a, b) =>
    Number(!a.bestLap) - Number(!b.bestLap)
    || Number(!a.sessionTypes.includes(3)) - Number(!b.sessionTypes.includes(3))
    || b.sessions - a.sessions
    || b.lapsFound - a.lapsFound);
}

const isSf23 = (name: string) => /super formula sf23/i.test(name);

export type EmbeddedBadge = "sf" | "gt3" | "imsa";
export type LastRaceHint = { car?: string | null; track?: string | null; series?: string | null; ratingCategory?: string | null };
export type EmbeddedWeekContext = {
  key: string;
  kind?: string;
  series: string;
  track: string;
  cars: CarHistory[];
  avg: number | null;
  races: number;
  isFormula: boolean;
};

function badgeOfCombination(item: Combination): EmbeddedBadge {
  if (isSf23(item.car.name) || item.car.category === "formula" || /super formula/i.test(item.car.name)) return "sf";
  if (item.car.carClass === "GTP" || item.car.carClass === "LMP2" || /499p|cadillac|acura|963|hybrid|p217/i.test(item.car.name)) return "imsa";
  return "gt3";
}

function badgeOfWeekContext(ctx: EmbeddedWeekContext): EmbeddedBadge {
  if (ctx.kind === "sf23" || ctx.isFormula || /super formula|sf23/i.test(ctx.series)) return "sf";
  if (ctx.kind === "imsa" || /imsa|gtp|lmp2/i.test(ctx.series)) return "imsa";
  return "gt3";
}

function badgeOfLastRace(hint: LastRaceHint | null | undefined): EmbeddedBadge | null {
  if (!hint) return null;
  const text = `${hint.series ?? ""} ${hint.car ?? ""}`;
  if (hint.ratingCategory === "formula_car" || /super formula|sf23/i.test(text)) return "sf";
  if (/imsa|gtp|lmp2|499p|cadillac|acura|963|hybrid|p217/i.test(text)) return "imsa";
  return "gt3";
}

function normalizeMatch(value: string | null | undefined) {
  return (value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Microcorreções precisam do traço em resolução cheia (lib/microcorrections.ts), não dos ~900 pontos
 * do gráfico: o CSV já baixado é lido de novo, sem nenhum download extra. */
function microOf(csv: string, lapTimeSeconds: number): MicrocorrectionResult | null {
  try {
    const full = parseTelemetryCsv(csv, { maxPoints: Infinity });
    return detectMicrocorrections(full.points.map((point) => ({ distance: point.distance, speed: point.speed, steering: point.steering })), lapTimeSeconds);
  } catch { return null; }
}

export default function ActiveWeekTelemetry({
  embedded = false,
  lastRace = null,
  weeklyContexts = [],
}: {
  embedded?: boolean;
  lastRace?: LastRaceHint | null;
  weeklyContexts?: EmbeddedWeekContext[];
} = {}) {
  const [data, setData] = useState<ActiveWeekData | null>(null);
  const [selectedKey, setSelectedKey] = useState("");
  const [activeBadge, setActiveBadge] = useState<EmbeddedBadge>(() => badgeOfLastRace(lastRace) ?? "gt3");
  const [autoPickedFromLastRace, setAutoPickedFromLastRace] = useState(false);
  const [trace, setTrace] = useState<Trace | null>(null);
  const [traceCsv, setTraceCsv] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [traceLoading, setTraceLoading] = useState(false);
  const [reference, setReference] = useState<Reference | null>(null);
  const [referenceTrace, setReferenceTrace] = useState<Trace | null>(null);
  const [referenceLoading, setReferenceLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [referenceMessage, setReferenceMessage] = useState<string | null>(null);
  const [referenceMessageError, setReferenceMessageError] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [filter, setFilter] = useState<CornerFilter>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [gapCache, setGapCache] = useState<GapCache>({});
  const [retryCount, setRetryCount] = useState(0);
  const retry = () => setRetryCount((count) => count + 1);

  useEffect(() => { setGapCache(readGapCache()); }, []);

  const revision = usePanelRevision();
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchPanel("/api/telemetry/active-week")
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.message ?? "Erro ao carregar telemetria");
        if (!active) return;
        setData(result);
        const list = rankContexts(result.combinations ?? []);
        if (!embedded) {
          setSelectedKey((current) => current || list[0]?.key || "");
        }
      })
      .catch((reason) => active && setError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [revision, retryCount, embedded]);

  const ranked = useMemo(() => rankContexts(data?.combinations ?? []), [data]);

  // No modo embarcado da Visão Geral, abre sempre no contexto onde foi feita a última corrida.
  useEffect(() => {
    if (!embedded || autoPickedFromLastRace || !ranked.length) return;
    const hintBadge = badgeOfLastRace(lastRace);
    const carNeedle = normalizeMatch(lastRace?.car);
    const trackNeedle = normalizeMatch(lastRace?.track);
    const exact = ranked.find((item) => {
      const carOk = carNeedle && (normalizeMatch(item.car.name).includes(carNeedle) || carNeedle.includes(normalizeMatch(item.car.name)));
      const trackOk = trackNeedle && (normalizeMatch(item.track.name).includes(trackNeedle) || trackNeedle.includes(normalizeMatch(item.track.name)));
      return carOk && trackOk;
    });
    const chosen = exact
      ?? (hintBadge ? ranked.find((item) => badgeOfCombination(item) === hintBadge) : undefined)
      ?? ranked[0];
    if (chosen) {
      setActiveBadge(badgeOfCombination(chosen));
      setSelectedKey(chosen.key);
      setAutoPickedFromLastRace(true);
    }
  }, [embedded, autoPickedFromLastRace, ranked, lastRace]);

  const testWeek = data?.week?.number === 13;
  const badgeContexts = useMemo(
    () => (embedded && !testWeek ? ranked.filter((item) => badgeOfCombination(item) === activeBadge) : ranked),
    [embedded, ranked, activeBadge, testWeek]
  );

  const selected = useMemo(() => {
    if (!embedded) return ranked.find((item) => item.key === selectedKey) ?? null;
    return badgeContexts.find((item) => item.key === selectedKey) ?? badgeContexts[0] ?? null;
  }, [embedded, ranked, badgeContexts, selectedKey]);

  useEffect(() => {
    let active = true;
    setTrace(null);
    setTraceCsv(null);
    setError(null);
    setHover(null);
    setOpenId(null);
    if (!selected?.bestLap) return () => { active = false; };
    setTraceLoading(true);
    fetch(selected.bestLap.telemetryUrl)
      .then(async (response) => {
        const text = await response.text();
        if (!response.ok) {
          let code: string | undefined;
          try { code = JSON.parse(text).code; } catch { /* Resposta inesperada: usar mensagem genérica. */ }
          if (code === "storage_budget_or_unavailable") throw new Error("A telemetria está temporariamente indisponível para leitura. O limite diário de downloads pode ter sido atingido; os arquivos enviados não precisam ser reenviados. Tente novamente após a virada do dia em UTC (21h em Brasília).");
          throw new Error("Não foi possível carregar a telemetria desta volta agora. Tente novamente mais tarde.");
        }
        if (active) { setTrace(parseTelemetryCsv(text)); setTraceCsv(text); }
      })
      .catch((reason) => active && setError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => active && setTraceLoading(false));
    return () => { active = false; };
  }, [selected, retryCount]);

  useEffect(() => {
    let active = true;
    setReference(null);
    setReferenceTrace(null);
    setReferenceMessage(null);
    setReferenceMessageError(false);
    if (!selected) return () => { active = false; };
    setReferenceLoading(true);
    fetchPanel(`/api/telemetry/reference?carId=${selected.car.id}&trackId=${selected.track.id}`)
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.message ?? "Erro ao carregar referência");
        if (result.status === "unavailable") throw new Error(result.message ?? "Referência indisponível agora.");
        if (active && result.reference) {
          const parsed = parseTelemetryCsv(result.reference.csv);
          if (isSf23(selected.car.name) && traceUsesOvertake(parsed)) throw new Error("A referência ativa usa P2P/Overtake. Envie uma volta sem esse recurso.");
          setReference(result.reference);
          setReferenceTrace(parsed);
        }
      })
      .catch((reason) => { if (active) { setReferenceMessage(reason instanceof Error ? reason.message : String(reason)); setReferenceMessageError(true); } })
      .finally(() => active && setReferenceLoading(false));
    return () => { active = false; };
  }, [selected, retryCount]);

  const corners = useMemo(() => (trace && selected ? detectCorners(trace.points, selected.track.name, selected.track.variant ?? "") : []), [trace, selected]);
  const comparison = useMemo(() => {
    if (!trace || !referenceTrace || !selected?.bestLap) return null;
    return compareLaps(trace, referenceTrace, selected.bestLap.lapTime, corners);
  }, [trace, referenceTrace, selected, corners]);
  const gpsOk = useMemo(() => (trace ? hasCompleteGps(trace) : false), [trace]);
  const ownMicro = useMemo(() => (traceCsv && selected?.bestLap ? microOf(traceCsv, selected.bestLap.lapTime) : null), [traceCsv, selected]);
  const referenceMicro = useMemo(() => (reference && comparison ? microOf(reference.csv, comparison.estimatedReferenceTime) : null), [reference, comparison]);
  const microSummary = useMemo(() => (ownMicro && referenceMicro && comparison ? microLapSummary(ownMicro, referenceMicro, comparison.sections) : null), [ownMicro, referenceMicro, comparison]);

  // Guarda só o número (gap) por volta representativa + referência, para os outros cartões.
  useEffect(() => {
    if (!comparison || !selected?.bestLap || !reference) return;
    const entry = { gap: comparison.estimatedGap, reference: `${reference.filename}|${reference.uploadedAt}` };
    setGapCache((previous) => {
      const next = { ...previous, [selected.bestLap!.id]: entry };
      writeGapCache(next);
      return next;
    });
  }, [comparison, selected, reference]);

  const visibleSections = useMemo(() => (comparison ? filterSections(comparison.sections, filter) : []), [comparison, filter]);
  const openIndex = visibleSections.findIndex((section) => section.id === openId);
  const openSection = openIndex >= 0 ? visibleSections[openIndex] : null;
  const biggestLossId = useMemo(() => {
    const losses = comparison?.sections.filter(isLossSection) ?? [];
    return losses.length ? losses.reduce((a, b) => (a.lostSeconds > b.lostSeconds ? a : b)).id : null;
  }, [comparison]);

  const openSectionById = useCallback((id: string) => {
    setOpenId(id);
    const section = comparison?.sections.find((item) => item.id === id);
    if (selected && section) trackUiEvent("telemetry_opportunity_opened", { carId: selected.car.id, trackId: selected.track.id, category: section.isSequence ? "sequence" : "corner" });
  }, [comparison, selected]);
  const closePopup = useCallback(() => setOpenId(null), []);
  const prev = useCallback(() => { if (openIndex > 0) setOpenId(visibleSections[openIndex - 1].id); }, [openIndex, visibleSections]);
  const next = useCallback(() => { if (openIndex >= 0 && openIndex < visibleSections.length - 1) setOpenId(visibleSections[openIndex + 1].id); }, [openIndex, visibleSections]);

  function selectContext(item: Combination) {
    if (item.key === selectedKey) return;
    setSelectedKey(item.key);
    trackUiEvent("telemetry_context_selected", { carId: item.car.id, trackId: item.track.id, selectionReason: item.bestLap?.selectionReason ?? "unavailable" });
  }

  async function uploadReference(file: File) {
    if (!selected) return;
    setUploading(true);
    setReferenceMessage("Validando e armazenando a referência…");
    setReferenceMessageError(false);
    try {
      let uploadFile = file;
      if (file.name.toLowerCase().endsWith(".ibt")) {
        setReferenceMessage("Lendo o IBT aqui no navegador e procurando a volta completa mais rápida…");
        const converted = ibtToBestLapCsv(await file.arrayBuffer());
        uploadFile = new File([converted.csv], `${file.name.replace(/\.ibt$/i, "")}-best-lap.csv`, { type: "text/csv" });
        setReferenceMessage(`Volta de ${formatLapTime(converted.duration)} extraída. Enviando a referência…`);
      }
      const parsedUpload = parseTelemetryCsv(await uploadFile.text());
      if (isSf23(selected.car.name) && traceUsesOvertake(parsedUpload)) throw new Error("A referência usa P2P/Overtake. Escolha uma volta sem esse recurso.");
      const form = new FormData();
      form.set("file", uploadFile);
      form.set("carId", String(selected.car.id));
      form.set("trackId", String(selected.track.id));
      const response = await fetch("/api/telemetry/reference", { method: "POST", body: form });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? "Erro no envio da referência");
      invalidatePanels();
      const parsedReference = parseTelemetryCsv(result.reference.csv);
      if (isSf23(selected.car.name) && traceUsesOvertake(parsedReference)) throw new Error("A referência armazenada usa P2P/Overtake. Escolha uma volta sem esse recurso.");
      setReference(result.reference);
      setReferenceTrace(parsedReference);
      setReferenceMessage(null);
    } catch (reason) {
      setReferenceMessage(reason instanceof Error ? reason.message : String(reason));
      setReferenceMessageError(true);
    } finally {
      setUploading(false);
    }
  }

  const history = embedded && !testWeek && weeklyContexts.length ? <WeekHistory contexts={weeklyContexts} /> : null;
  if (loading) return history ?? <div className="ngt-state">Identificando carros e pistas da semana…</div>;
  if (!data && error) return <>{history}<div className="ngt-state" data-tone="error">{error}<button type="button" className="ngt-link-button" onClick={retry}>Tentar novamente</button></div></>;
  if (!ranked.length) return history ?? <div className="ngt-state">Nenhuma atividade encontrada na semana vigente.</div>;

  const top = ranked.slice(0, 3);
  const cards = selected && !top.some((item) => item.key === selected.key) ? [...top.slice(0, 2), selected] : top;
  const category = selected?.car.category ?? null;
  const trackLength = comparison?.trackLengthMeters ?? trace?.trackLengthMeters ?? null;

  // Critério da escolha (restaurado de 94c4d8d) + legenda da volta (data/hora) + aviso de GPS.
  const lapWhen = selected?.bestLap ? lapWhenLabel(selected.bestLap.startTime) : null;
  const gpsNote = trace && selected?.bestLap ? (gpsOk ? "O traçado desta volta está completo no GPS." : "O GPS desta volta tem falhas, então o mapa pode ficar incompleto.") : null;
  const eligibility = selected ? selectionExplanation(selected) : "";

  const uploadButton = (label: string) => (
    <label className="ngt-link-button" aria-disabled={uploading}>
      {uploading ? "Enviando…" : label}
      <input type="file" accept=".csv,.ibt,text/csv,application/octet-stream" disabled={uploading} onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) void uploadReference(file);
        event.target.value = "";
      }} />
    </label>
  );

  const markers: LapMapMarker[] = (comparison?.sections ?? []).map((section) => ({
    id: section.id,
    distance: (section.start + section.end) / 2,
    label: sectionMarkerLabel(section.corners),
    tone: isLossSection(section) ? "loss" : "gain",
  }));

  const selectBadge = (badge: EmbeddedBadge, trackHint?: string) => {
    setActiveBadge(badge);
    const matchingBadge = ranked.filter((item) => badgeOfCombination(item) === badge);
    if (trackHint) {
      const needle = normalizeMatch(trackHint);
      const byTrack = matchingBadge.find((item) => {
        const t = normalizeMatch(item.track.name);
        return t.includes(needle) || needle.includes(t);
      });
      if (byTrack) { setSelectedKey(byTrack.key); return; }
    }
    if (matchingBadge[0]) setSelectedKey(matchingBadge[0].key);
  };

  return (
    <div className={embedded ? "ngt-screen ngt-embedded" : "ngt-screen"}>
      {embedded ? (
        <div className="ngo-telem-head-stack">
          {testWeek ? (
            <span className="ng-kicker">{data?.week?.seasonName} · Semana 13 · Testes</span>
          ) : weeklyContexts.length > 0 ? (
            <div className="ngo-ctx-badges" role="group" aria-label="Contextos da semana">
              {weeklyContexts.map((ctx) => {
                const badge = badgeOfWeekContext(ctx);
                const isActive = activeBadge === badge && (!selected || normalizeMatch(selected.track.name).includes(normalizeMatch(ctx.track)) || normalizeMatch(ctx.track).includes(normalizeMatch(selected.track.name)) || badgeContexts.length <= 1);
                return (
                  <button
                    key={ctx.key}
                    type="button"
                    className="ngo-ctx-badge"
                    aria-pressed={isActive}
                    onClick={() => selectBadge(badge, ctx.track)}
                  >
                    <span className="ngo-context-bar" style={{ background: badge === "sf" ? "var(--ng-formula)" : "var(--ng-sports)" }} />
                    <span className="ngo-ctx-badge-text">
                      <span className="ngo-ctx-badge-track">{ctx.track}</span>
                      <span className="ngo-ctx-badge-sub">{ctx.series} · {ctx.avg === null ? "sem histórico" : `${ctx.races} corridas`}</span>
                    </span>
                    <span className="ngo-ctx-badge-avg">
                      <span style={{ color: ctx.avg === null ? "var(--ng-muted)" : ctx.avg >= 0 ? "var(--ng-gain)" : "var(--ng-loss)" }}>
                        {ctx.avg === null ? "—" : `${ctx.avg > 0 ? "+" : ""}${ctx.avg.toFixed(1).replace(".", ",")}`}
                      </span>
                      <small>iR médio</small>
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <SegmentedControl
              ariaLabel="Contexto da semana ativa"
              value={activeBadge}
              onChange={(b) => selectBadge(b)}
              options={[
                { value: "sf", label: "SF contexto" },
                { value: "gt3", label: "GT3 contexto" },
                { value: "imsa", label: "IMSA contexto" },
              ]}
            />
          )}
          {(testWeek || badgeContexts.length > 1) && selected && (
            <SelectPill
              icon={MapPin} ariaLabel="Sessão no contexto" label="Carro e pista"
              value={selected.key}
              options={badgeContexts.map((item) => ({ value: item.key, label: `${item.track.name} · ${item.car.name}` }))}
              onChange={(key) => { const item = badgeContexts.find((entry) => entry.key === key); if (item) selectContext(item); }}
            />
          )}
        </div>
      ) : ranked.length > 3 && (
        <div className="ngt-more-contexts">
          <span>{data?.week ? `${data.week.seasonName} · ${weekLabel(data.week.number)} · ${ranked.length} contextos com atividade` : `${ranked.length} contextos com atividade`}</span>
          <SelectPill icon={MapPin} ariaLabel="Outros contextos da semana" label="Carro e pista" value={selectedKey}
            options={ranked.map((item) => ({ value: item.key, label: `${item.track.name} · ${item.car.name}` }))}
            onChange={(key) => { const item = ranked.find((entry) => entry.key === key); if (item) selectContext(item); }} />
        </div>
      )}

      {!embedded && (
        <div className="ngt-contexts" role="group" aria-label="Contextos da semana">
          {cards.map((item) => {
            const cached = item.bestLap ? gapCache[item.bestLap.id] : undefined;
            const live = item.key === selectedKey && comparison ? comparison.estimatedGap : null;
            const gap = live ?? cached?.gap ?? null;
            const noReference = item.key === selectedKey && !referenceLoading && !referenceTrace;
            return (
              <button key={item.key} type="button" className="ngt-context" aria-pressed={item.key === selectedKey} onClick={() => selectContext(item)}
                title={`${item.track.name}${item.track.variant ? ` (${item.track.variant})` : ""} · ${item.car.name}`}>
                <span className="ngt-context-bar" data-category={item.car.category ?? undefined} />
                <div className="ngt-context-main">
                  <div className="ngt-context-track">{item.track.name}</div>
                  <div className="ngt-context-car">{item.car.name}{item.car.carClass ? ` · ${item.car.carClass}` : ""} · {item.lapsFound} voltas</div>
                </div>
                <div className="ngt-context-side">
                  <div className="ngt-context-best">{item.bestLap ? formatLapTime(item.bestLap.lapTime) : "—"}</div>
                  <div className="ngt-context-gap" data-tone={gap === null ? undefined : gap > 0 ? "loss" : "gain"}>
                    {gap !== null ? `${formatSignedSeconds(gap)} vs. ref.` : noReference ? "sem referência" : "abra para calcular"}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {embedded && !selected && (
        <div className="ngt-state">Sem atividade nesta semana para este contexto.</div>
      )}

      {embedded && selected && !comparison && (
        <div className="ngt-state" role={error || referenceMessageError ? "alert" : "status"}>
          {traceLoading || referenceLoading ? "Carregando a comparação de telemetria…"
            : error ? <>{error} <button type="button" className="ngt-link-button" onClick={retry}>Tentar novamente</button></>
            : !selected.bestLap ? "Ainda não há uma volta elegível com telemetria para este carro e pista."
            : referenceMessage ? <>{referenceMessage} <button type="button" className="ngt-link-button" onClick={retry}>Tentar novamente</button></>
            : !referenceTrace ? <>Ainda não há referência de corrida para este carro e pista. {uploadButton("Enviar referência")}</>
            : "Não foi possível alinhar amostras suficientes entre a sua volta e a referência."}
        </div>
      )}

      {selected && (
        <div className={embedded ? "ngt-lap-grid ngt-lap-grid-embedded" : "ngt-lap-grid"}>
          {!embedded && (
            <Panel className="ngt-tall" kicker="Volta representativa" title="Tempo perdido e o que você fez nos pedais"
              subtitle={<>
                <div>{eligibility}{gpsNote ? ` ${gpsNote}` : ""}</div>
                {lapWhen && <div className="ngt-lapwhen">{`${lapWhen[0].toUpperCase()}${lapWhen.slice(1)} · ${formatLapTime(selected.bestLap!.lapTime)} · passe o mouse no gráfico para comparar`}</div>}
                {referenceTrace && reference && (
                  <div className="ngt-refline"><span>Referência: {reference.filename} · enviada em {new Date(reference.uploadedAt).toLocaleDateString("pt-BR")}</span>{uploadButton("Trocar referência")}</div>
                )}
                {referenceMessage && <div className="ngt-refline" data-tone={referenceMessageError ? "error" : undefined}><span>{referenceMessage}</span></div>}
              </>}
              actions={comparison ? <div className="ngt-legend"><span><i />Sua volta</span><span><i data-line="ref" />Referência</span></div> : undefined}>
              {traceLoading || (referenceLoading && trace) ? <div className="ngt-empty-chart">Carregando a telemetria da volta…</div>
                : error ? <div className="ngt-empty-chart" role="alert">{error}<button type="button" className="ngt-link-button" onClick={retry}>Tentar novamente</button></div>
                : !selected.bestLap ? <div className="ngt-empty-chart">{selected.noBestLapReason === "only_overtake_laps" ? "Todas as voltas limpas desta semana usaram P2P/Overtake, então nenhuma foi escolhida como representativa. Faça uma volta limpa sem Overtake." : "Ainda não há uma volta limpa com telemetria para este carro e pista nesta semana."}</div>
                : !referenceTrace ? <div className="ngt-empty-chart">Ainda não há volta de referência para este carro e pista. Envie um CSV ou IBT do iRacing (uma volta limpa, sem P2P) para ver onde você perde tempo.{uploadButton("Enviar referência")}</div>
                : trace && comparison ? <RepresentativeLapChart trace={trace} referenceTrace={referenceTrace} comparison={comparison} sectionName={(d) => sectionNameAt(comparison, d)} hover={hover} onHover={setHover} />
                : trace ? <div className="ngt-empty-chart">Não foi possível alinhar amostras suficientes entre a sua volta e a referência.</div>
                : null}
            </Panel>
          )}
          <Panel className={embedded ? "ngt-map-compact" : "ngt-tall"} kicker="Track Position" title={`${selected.track.name} · ${selected.car.name}`} subtitle={embedded ? "Clique em uma curva no mapa ou na lista abaixo para ver o detalhe." : "A bolinha segue o ponto do gráfico · gire para ampliar, arraste para mover"}>
            <div className={embedded ? "ngt-map-wrap ngt-map-wrap-embedded" : "ngt-map-wrap"}>
              {trace ? <LapMap trace={trace} referenceTrace={referenceTrace} trackId={selected.track.id} variant="position" hoverDistance={hover} markers={markers} onMarkerClick={openSectionById} width={embedded ? 560 : 380} height={embedded ? 210 : 330} preferLandscape={embedded} />
                : <div className="ngt-map-empty">{traceLoading ? "Carregando o mapa…" : "Mapa indisponível sem telemetria."}</div>}
            </div>
          </Panel>
        </div>
      )}

      {comparison && <CornerByCorner comparison={comparison} filter={filter} onFilter={(value) => { setFilter(value); setOpenId(null); }} biggestLossId={biggestLossId} onOpen={openSectionById} micro={microSummary} compact={embedded} />}

      {comparison && openSection && trace && referenceTrace && (
        <SectionPopup section={openSection} index={openIndex} total={visibleSections.length} trace={trace} referenceTrace={referenceTrace}
          trackId={selected?.track.id ?? null} trackLengthMeters={trackLength} category={category} isBiggestLoss={openSection.id === biggestLossId}
          extraChips={ownMicro && referenceMicro ? [microSectionChip(ownMicro.distances, referenceMicro.distances, openSection)] : undefined}
          onPrev={prev} onNext={next} onClose={closePopup} />
      )}
    </div>
  );
}
