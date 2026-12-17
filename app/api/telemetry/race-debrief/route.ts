import { currentTraceSeason, telemetryCalendar } from "@/lib/telemetry-calendar";
import { CACHE_TAGS, cachedJson, cachedQuery } from "@/lib/cache";
import { withDurableCache } from "@/lib/durable-cache";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { readOrFetchTelemetryText, readTelemetryText } from "@/lib/telemetry-storage";
import { parseTelemetryCsv, type Trace } from "@/lib/telemetry-trace";
import { detectLapCorners } from "@/lib/lap-corners";
import { compareLaps } from "@/lib/lap-analysis";
import { detectSteeringCorrections, type TractionSample } from "@/lib/traction-events";
import { detectMicrocorrections } from "@/lib/microcorrections";
import { analyzeSelfConsistency, type SelfSection } from "@/lib/self-consistency";
import { describeSelfSection, rightAndWrong, strengthsAndImprovements } from "@/lib/debrief-talk";
import { buildSectorReport } from "@/lib/sector-report";
import { raceWinnerGap } from "@/lib/winner-gap";
import { classifyRaceLaps, lapSetKey, canAnalyzeRaceLaps, parseLapTimeText, type RaceLapRow } from "@/lib/race-debrief-laps";
import { buildBestPasses } from "@/lib/debrief-best-pass";
import { sectorSpreadRatio } from "@/lib/sector-consistency";

/**
 * Race Debrief do Night Grid (redesign etapa 4, 26/09/2026; mockup docs/redesign-mockup/Debrief.dc.html).
 *
 * Supabase-first, sem nenhuma chamada ao Garage61: a corrida vem de race_results (iRStats), a sessão
 * de driving_sessions (session_type = 3), as voltas da tabela laps (só sessionType 3 do evento) e a
 * telemetria do Storage (lib/telemetry-storage.ts, com o teto diário). Volta sem telemetry_path não é
 * baixada ao vivo: a tela diz quantas voltas ficaram sem telemetria armazenada.
 *
 * Cache: race_debriefs com rating_category = "race:<irstats_race_id>" (uma linha por corrida, chave
 * nova, sem tocar nas linhas por categoria que o Meu Debrief antigo usa). Versionado por
 * CACHE_VERSION e invalidado quando o conjunto de voltas com telemetria muda (telemetria chegou
 * depois). No máximo MAX_CACHED_RACES linhas "race:"; as mais antigas saem. Fora de produção o cache
 * não é gravado (só lido), para testes locais não escreverem no banco de produção; um cache em
 * memória evita recalcular a cada abertura. O cache guarda só a análise de voltas e telemetria;
 * race_results e iRating entram fora dele, em composeDebrief (auditoria B, 26/09/2026).
 * A lista inclui abandonos. Só corridas com cinco voltas completas passam pela análise.
 */
export const maxDuration = 120;
// Lê request.url, então o Next.js já deveria tratar como dinâmico sozinho -- declarado explícito por
// segurança, depois do mesmo bug (rota estática congelada) confirmado em active-week/route.ts.
export const dynamic = "force-dynamic";

const CACHE_VERSION = 5; // Tempos registrados em ambos os lados da comparação.
const CACHE_PREFIX = "race:";
const MAX_CACHED_RACES = 30;
const LIST_LIMIT = 40; // ~6 semanas de corridas: o seletor alcança corridas que já têm telemetria armazenada
const MAX_ANALYZED_LAPS = 15;
const ANALYSIS_POINTS = 1500;
const SESSION_MATCH_WINDOW_MS = 3 * 3600_000;
const LAPS_PAGE = 1000;

const memoryCache = new Map<string, unknown>();

type RaceRow = {
  id: string; irstats_race_id: number; raced_at: string; series_name: string | null; car_name: string | null; track_name: string | null;
  car_id: number | null; track_id: number | null; category: string | null; grid_position: number | null; finish_position: number | null;
  laps: number | null; incidents: number | null; irating_delta: number | null; fastest_lap_time: string | null; winner_fastest_lap_time: string | null;
};
type SessionRow = { id: number; garage61_event_id: string | null; car_id: number; track_id: number; started_at: string };

// 28/09/2026: mesma constatação de active-week/route.ts -- event_type=1 sozinho não distingue uma
// corrida online de uma corrida offline contra IA (usada pra testar overlay); ambas podem ter
// session_type=3. O campo real é o "name" bruto do evento na API interna do Garage61 ("Offline (AI)"),
// capturado em driving_sessions.event_name só pelo bookmarklet -- null (sync/incremental, API pública,
// ou eventos antigos ainda não revisitados pelo bookmarklet) nunca é tratado como offline aqui.
function isOfflineEventName(name: string | null | undefined) {
  return typeof name === "string" && name.trim().toLowerCase().startsWith("offline");
}

async function currentDriverId() {
  const { data: driver } = await supabaseAdmin.from("drivers").select("id").order("updated_at", { ascending: false }).limit(1).single();
  if (!driver) throw new Error("Piloto não encontrado");
  return driver.id as string;
}

async function loadRaces(driverId: string): Promise<RaceRow[]> {
  const { data, error } = await supabaseAdmin
    .from("race_results")
    .select("id,irstats_race_id,raced_at,series_name,car_name,track_name,car_id,track_id,category,grid_position,finish_position,laps,incidents,irating_delta,fastest_lap_time,winner_fastest_lap_time")
    .eq("driver_id", driverId)
    .order("raced_at", { ascending: false })
    .limit(LIST_LIMIT);
  if (error) throw error;
  return (data ?? []) as RaceRow[];
}

/** Sessão Garage61 de CORRIDA (session_type = 3) mais próxima de cada resultado do iRStats. */
async function matchSessions(driverId: string, races: RaceRow[]) {
  const withIds = races.filter((race) => race.car_id && race.track_id);
  if (!withIds.length) return new Map<string, SessionRow>();
  const times = withIds.map((race) => new Date(race.raced_at).getTime());
  const { data, error } = await supabaseAdmin
    .from("driving_sessions")
    .select("id,garage61_event_id,car_id,track_id,started_at,event_name")
    .eq("driver_id", driverId).eq("session_type", 3)
    .not("garage61_event_id", "is", null)
    .gte("started_at", new Date(Math.min(...times) - SESSION_MATCH_WINDOW_MS).toISOString())
    .lte("started_at", new Date(Math.max(...times) + SESSION_MATCH_WINDOW_MS).toISOString());
  if (error) throw error;
  // Só evento online conta: uma sessão offline nunca deve ser escolhida como a sessão de uma corrida,
  // mesmo que esteja mais próxima no tempo do que a sessão online real.
  const sessions = ((data ?? []) as (SessionRow & { event_name: string | null })[]).filter(
    (session) => !isOfflineEventName(session.event_name)
  );
  const result = new Map<string, SessionRow>();
  for (const race of withIds) {
    const racedAt = new Date(race.raced_at).getTime();
    const candidates = sessions.filter((session) => session.car_id === race.car_id && session.track_id === race.track_id && Math.abs(new Date(session.started_at).getTime() - racedAt) <= SESSION_MATCH_WINDOW_MS);
    if (!candidates.length) continue;
    const native = candidates.find(session => session.garage61_event_id === `iracing:${race.irstats_race_id}`);
    result.set(race.id, native ?? candidates.reduce((best, session) => (Math.abs(new Date(session.started_at).getTime() - racedAt) < Math.abs(new Date(best.started_at).getTime() - racedAt) ? session : best)));
  }
  return result;
}

/** Voltas de corrida (sessionType 3) dos eventos, paginadas. */
type Coverage = { event: string; car_id: number; telemetry_path: string | null };
async function loadRaceLaps<Summary extends boolean>(driverId: string, sessions: SessionRow[], races: RaceRow[], summary: Summary) {
  type Lap = Summary extends true ? Coverage : Coverage & RaceLapRow;
  // Também os eventos nativos do agente (`iracing:<irstats_race_id>`) de cada corrida, mesmo quando a
  // sessão escolhida é a do Garage61 (ou quando a sessão nativa ainda não foi gravada).
  const eventIds = [...new Set([
    ...sessions.map((session) => session.garage61_event_id),
    ...races.map((race) => `iracing:${race.irstats_race_id}`),
  ].filter((id): id is string => !!id))];
  const rows: Lap[] = [];
  if (!eventIds.length) return rows;
  for (let offset = 0; ; offset += LAPS_PAGE) {
    const { data, error } = await supabaseAdmin
      .from("laps")
      .select(summary ? "car_id,telemetry_path,event:garage61_payload->>event" : "id,car_id,lap_number,lap_time,clean,off_track,pit_in,pit_out,pit_lane,incomplete,missing,telemetry_path,event:garage61_payload->>event")
      .eq("driver_id", driverId)
      .in("garage61_payload->>event", eventIds)
      .eq("garage61_payload->>sessionType", "3")
      .range(offset, offset + LAPS_PAGE - 1);
    if (error) throw error;
    rows.push(...((data ?? []) as unknown as Lap[]));
    if (!data || data.length < LAPS_PAGE) break;
  }
  return rows;
}

/**
 * Voltas da corrida: as da sessão escolhida; se for a sessão do Garage61 e o agente (evento
 * `iracing:<id>`) tiver mais voltas com telemetria, usa as do agente. Sem sessão casada, usa as do
 * agente se existirem. Nunca soma as duas fontes (seriam a mesma volta duplicada).
 */
function lapsOfSession<L extends Coverage>(allLaps: L[], session: SessionRow | undefined, race?: RaceRow) {
  const sessionLaps = session ? allLaps.filter((lap) => lap.event === session.garage61_event_id && lap.car_id === session.car_id) : [];
  if (!race) return sessionLaps;
  const nativeEvent = `iracing:${race.irstats_race_id}`;
  if (session?.garage61_event_id === nativeEvent) return sessionLaps;
  const nativeLaps = allLaps.filter((lap) => lap.event === nativeEvent && (!race.car_id || lap.car_id === race.car_id));
  const withTelemetry = (laps: { telemetry_path: string | null }[]) => laps.filter((lap) => lap.telemetry_path).length;
  return withTelemetry(nativeLaps) > withTelemetry(sessionLaps) ? nativeLaps : sessionLaps;
}

function raceLabel(race: RaceRow) {
  const date = new Date(race.raced_at).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
  return `${date} · ${race.track_name ?? "Pista"} · ${race.car_name ?? "Carro"}`;
}

function decimate(trace: Trace, maxPoints: number): Trace {
  const stride = Math.max(1, Math.ceil(trace.points.length / maxPoints));
  return stride === 1 ? trace : { ...trace, points: trace.points.filter((_, index) => index % stride === 0) };
}

function coversLap(trace: Trace) {
  const first = trace.points[0]?.distance ?? 100;
  const last = trace.points[trace.points.length - 1]?.distance ?? 0;
  return trace.points.length > 200 && first <= 3 && last >= 97;
}

/** Mesmo mapeamento do Comparar Carros (app/api/telemetry/car-comparison/route.ts): lib/traction-events.ts
 * usa uma forma de amostra mínima e agnóstica de fonte, reaproveitada aqui para o mesmo detector
 * validado de microcorreções (corner-relative baseline), em vez do limiar absoluto que reintroduziu o
 * "conta o chacoalhão da pista" (28/09/2026). */
function toRaceTractionSamples(points: Trace["points"]): TractionSample[] {
  return points.map((point) => ({
    distance: point.distance, throttle: point.throttle ?? undefined, rpm: point.rpm ?? undefined, gear: point.gear ?? undefined,
    speedMs: point.speed ?? undefined, steeringRad: point.steering ?? undefined, yawRate: point.yawRate ?? undefined,
  }));
}


/** Parte das freadas (volta × trecho) a menos de 3 m da mediana daquele trecho. */
function brakeRepeatShare(sections: SelfSection[], trackLengthMeters: number | null) {
  if (!trackLengthMeters) return null;
  let within = 0, total = 0;
  for (const section of sections) {
    if (!section.brakeZone) continue;
    const onsets = section.samples.map((sample) => sample.brakeOnset).filter((value): value is number => value !== null).sort((a, b) => a - b);
    if (onsets.length < 3) continue;
    const median = onsets[Math.floor(onsets.length / 2)];
    for (const onset of onsets) { total += 1; if ((Math.abs(onset - median) / 100) * trackLengthMeters <= 3) within += 1; }
  }
  return total >= 6 ? within / total : null;
}

async function referenceFor(driverId: string, carId: number, trackId: number) {
  const { data, error } = await supabaseAdmin.from("telemetry_references").select("storage_path,uploaded_at,lap_time").eq("driver_id", driverId).eq("car_id", carId).eq("track_id", trackId).order("uploaded_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data?.storage_path ? data : null;
}

type Reference = Awaited<ReturnType<typeof referenceFor>>;
async function loadReference(data: NonNullable<Reference>, onBlocked: () => void): Promise<Trace | null> {
  const csv = await readTelemetryText(data.storage_path, "telemetry-references", data.uploaded_at, onBlocked);
  if (!csv) return null;
  try { return parseTelemetryCsv(csv, { maxPoints: Infinity }); } catch { return null; }
}

/**
 * Parte do debrief que depende só das voltas e da telemetria (vai para o cache race_debriefs).
 * Nada de race_results/iRating aqui (auditoria B, 26/09/2026): posição, incidentes, Δ iRating, melhor
 * volta oficial, vencedor e os pontos fortes/melhoria que usam esses números são montados a cada
 * abertura em composeDebrief, como o `winnerGap` da versão anterior (94c4d8d), para um reimport do
 * iRStats ou a correção de 2 dias da âncora de iRating aparecerem sem esperar o cache mudar.
 */
async function buildAnalysis(driverId: string, race: RaceRow, session: SessionRow | undefined, raceLaps: RaceLapRow[], source: Reference, onBlocked: () => void) {
  const trackRow = race.track_id ? await supabaseAdmin.from("tracks").select("name,variant").eq("id", race.track_id).maybeSingle() : { data: null };
  const classified = classifyRaceLaps(raceLaps);
  const clean = classified.kept;
  const bestFromLaps = clean.length ? Math.min(...clean.map((lap) => lap.lapTime)) : null;
  const cleanAverage = clean.length ? clean.reduce((sum, lap) => sum + lap.lapTime, 0) / clean.length : null;
  const chronological = [...clean].sort((a, b) => (a.lapNumber ?? 0) - (b.lapNumber ?? 0));
  const half = Math.floor(chronological.length / 2);
  const paceTrend = chronological.length >= 6
    ? chronological.slice(-half).reduce((sum, lap) => sum + lap.lapTime, 0) / half - chronological.slice(0, half).reduce((sum, lap) => sum + lap.lapTime, 0) / half
    : null;

  // Telemetria: as voltas limpas mais rápidas primeiro, até MAX_ANALYZED_LAPS. Storage-first, com o
  // MESMO fallback ao vivo do Garage61 que /api/garage61/laps/[id]/telemetry já usa (28/09/2026: "a
  // Semana Ativa tem a telemetria, mas o Race Debrief mostra 'sem telemetria'" -- essa tela só lia
  // laps.telemetry_path e nunca tentava buscar ao vivo uma volta que o backfill diário ainda não
  // alcançou; abrir aquele mesmo carro/pista na Semana Ativa já fazia esse fallback e guardava o
  // resultado, por isso o Race Debrief "via" telemetria depois -- só não buscava por conta própria).
  const candidateLaps = clean.slice().sort((a, b) => a.lapTime - b.lapTime).slice(0, MAX_ANALYZED_LAPS);
  const traces = (await Promise.all(candidateLaps.map(async (lap) => {
    const text = await readOrFetchTelemetryText(lap.id, race.track_id, lap.telemetryPath, { startTime: race.raced_at }, onBlocked);
    if (!text) return null;
    try {
      const full = parseTelemetryCsv(text, { maxPoints: Infinity });
      if (!coversLap(full)) return null;
      // lib/microcorrections.ts por passagem (denso, um número por volta) alimenta a comparação
      // rápida x lenta trecho a trecho abaixo -- precisa de sinal em toda volta, não só nos poucos
      // eventos "de verdade" que o detector com baseline abaixo deixa passar (ver o comentário dele).
      const microDistances = detectMicrocorrections(full.points.map((point) => ({ distance: point.distance, speed: point.speed, steering: point.steering })), lap.lapTime).distances;
      return { lap, trace: decimate(full, ANALYSIS_POINTS), tractionSamples: toRaceTractionSamples(full.points), microDistances };
    } catch { return null; }
  }))).filter((item): item is NonNullable<typeof item> => item !== null);
  const lapsWithoutTelemetry = clean.length - traces.length;

  // Microcorreções (número geral do KPI e da referência): detector corner-relative do Comparar Carros
  // (lib/traction-events.ts), sobre o mesmo pool de voltas acima. A baseline por trecho vem do próprio
  // pool, então corrigido só conta quando destoa do que ESTE piloto normalmente faz ali -- uma zebra/
  // bump que aparece igual em toda volta some da contagem por já estar na mediana. Trecho a trecho
  // (self-consistency logo abaixo) continua no detector denso por passagem -- são perguntas
  // estatísticas diferentes: "quantas vezes de verdade corrigi feio na corrida" (raro, com baseline)
  // vs. "em qual trecho eu mexo mais o volante nas voltas lentas que nas rápidas" (precisa de sinal
  // em toda volta pra comparar).
  const correctionEvents = traces.length ? detectSteeringCorrections(traces.map((item) => item.tractionSamples)) : [];
  const micro = traces.length ? { perLap: Number((correctionEvents.length / traces.length).toFixed(1)), laps: traces.length } : null;
  const fastest = traces.length ? traces.reduce((best, item) => (item.lap.lapTime < best.lap.lapTime ? item : best)) : null;
  const corners = fastest && race.track_id ? detectLapCorners(fastest.trace.points, trackRow.data?.name ?? race.track_name ?? "", trackRow.data?.variant ?? "") : [];
  const self = analyzeSelfConsistency(traces.map((item) => ({ lapNumber: item.lap.lapNumber, lapTime: item.lap.lapTime, trace: item.trace, microDistances: item.microDistances })), corners);

  // Referência do carro/pista: a volta que o PILOTO enviou (telemetry_references), não uma volta
  // "da classe". Tempo da volta e microcorreções dela -- entra no MESMO pool acima (uma volta a mais
  // não desloca a mediana por trecho de forma relevante) para ficar na mesma unidade do `micro` geral.
  let reference: { gap: number; microPerLap: number | null } | null = null;
  let referenceTrace: Trace | null = null;
  if (fastest && source) {
    const refFull = await loadReference(source, onBlocked);
    if (refFull && coversLap(refFull)) {
      referenceTrace = decimate(refFull, ANALYSIS_POINTS);
      const comparison = compareLaps(fastest.trace, referenceTrace, fastest.lap.lapTime, corners, source.lap_time);
      if (comparison) {
        const withReference = detectSteeringCorrections([...traces.map((item) => item.tractionSamples), toRaceTractionSamples(refFull.points)]);
        const refCount = withReference.filter((event) => event.lapIndex === traces.length).length;
        reference = { gap: comparison.referenceTime - fastest.lap.lapTime, microPerLap: refCount || null };
      }
    }
  }

  const sectorResult = session?.garage61_event_id && race.car_id && race.track_id
    ? await buildSectorReport(driverId, race.car_id, race.track_id, session.garage61_event_id).catch(() => null)
    : null;
  const sectorReport = sectorResult?.report ?? null;
  // Pior setor pelo mesmo critério relativo (desvio ÷ média) do relatório de setores, para a frase de
  // melhoria e o rodapé do painel apontarem o MESMO setor.
  const worstSector = sectorReport ? sectorReport.sectors.find((sector) => sector.sector === sectorReport.worstSector) ?? null : null;

  const sections = self?.sections ?? [];
  const telemetryLaps = traces.length;
  let selfNote: string | null = null;
  if (!session && !raceLaps.length) selfNote = "Não achei a sessão desta corrida no Garage61, então não há voltas nem telemetria para comparar você com você mesmo.";
  else if (telemetryLaps < 3) selfNote = `${telemetryLaps === 0 ? "Nenhuma volta limpa desta corrida tem" : telemetryLaps === 1 ? "Só 1 volta limpa desta corrida tem" : `Só ${telemetryLaps} voltas limpas desta corrida têm`} telemetria armazenada. Preciso de pelo menos 3 para comparar você com você mesmo.${lapsWithoutTelemetry ? ` ${lapsWithoutTelemetry} voltas limpas ainda estão sem telemetria no Storage.` : ""}`;
  else if (!self || !sections.length) selfNote = "Não consegui separar os trechos de curva desta pista com a telemetria disponível.";
  else if (!self.canCompareFastSlow) selfNote = `Com ${telemetryLaps} voltas com telemetria dá para medir quanto você varia, mas ainda não para separar as voltas rápidas das lentas (preciso de 5).`;
  else if (lapsWithoutTelemetry) selfNote = `${telemetryLaps} voltas com telemetria analisadas; ${lapsWithoutTelemetry} voltas limpas ainda estão sem telemetria armazenada.`;

  const boxes = rightAndWrong(sections);
  return {
    version: CACHE_VERSION,
    laps: { bestFromLaps, cleanAverage, cleanLaps: clean.length, paceTrend },
    referenceTime: source?.lap_time ?? null,
    referenceGap: reference ? Number(reference.gap.toFixed(3)) : null,
    micro: micro ? { perLap: micro.perLap, laps: micro.laps, reference: reference?.microPerLap ?? null } : null,
    sample: { telemetryLaps, lapsWithoutTelemetry, robust: telemetryLaps >= 10 },
    brakeRepeatShare: self ? brakeRepeatShare(sections, self.trackLengthMeters) : null,
    worstSector: worstSector ? { label: `S${worstSector.sector}`, spread: worstSector.stddev } : null,
    right: boxes.right, wrong: boxes.wrong,
    selfNote,
    sections: sections.map((section, index) => ({
      id: section.id, label: section.label, isSequence: section.isSequence, laps: section.laps, corners: section.corners,
      variation: section.variation, lever: section.lever, gainIfRepeat: section.gainIfRepeat,
      talk: describeSelfSection(section, index, self?.canCompareFastSlow ?? false),
    })),
    // Melhor passagem (mapa local + freio/acelerador) nos trechos com mais ganho (auditoria B7).
    // A curva da referência (auditoria, 27/09/2026: "linha contínua a sua, pontilhada a da referência,
    // mesmas cores para os dois") só entra quando a comparação de ritmo (compareLaps) já validou a
    // referência para esta corrida -- reaproveita a mesma volta decimada, sem ler o Storage de novo.
    bestPasses: buildBestPasses(sections, traces.map((item) => ({ lapNumber: item.lap.lapNumber, trace: item.trace })), referenceTrace),
    sectors: sectorReport
      ? {
        lapsAnalyzed: sectorReport.lapsAnalyzed, idealLap: sectorReport.idealLapSeconds, bestLap: sectorReport.actualBestLapSeconds, gap: sectorReport.gapToIdealSeconds, worstSector: sectorReport.worstSector,
        rows: sectorReport.sectors.map((sector) => ({ sector: sector.sector, best: sector.best, stddev: sector.stddev, mean: sector.mean, consistency: sector.consistency, ratio: Number(sectorSpreadRatio(sector.stddev, sector.mean).toFixed(5)) })),
      }
      : null,
    sectorsMessage: sectorReport ? null : sectorResult?.message ?? (session ? "Sem tempos de setor registrados para esta corrida." : "Sem a sessão do Garage61 não há tempos de setor."),
    discarded: classified.discarded,
  };
}

type Analysis = Awaited<ReturnType<typeof buildAnalysis>> & { lapSetKey?: string };

/** Junta a análise (em cache) com os dados de race_results/iRating lidos agora. */
async function composeDebrief(race: RaceRow, analysis: Analysis | null) {
  const { data: rating } = await supabaseAdmin.from("v_race_results_irating").select("irating_before,irating_after").eq("id", race.id).maybeSingle();
  const result = {
    id: race.id, irstatsRaceId: race.irstats_race_id, racedAt: race.raced_at, label: raceLabel(race), series: race.series_name,
    car: race.car_name, track: race.track_name, carId: race.car_id, trackId: race.track_id, category: race.category,
    grid: race.grid_position, finish: race.finish_position, incidents: race.incidents, laps: race.laps,
    iratingDelta: race.irating_delta, iratingBefore: rating?.irating_before ?? null, iratingAfter: rating?.irating_after ?? null,
  };
  const officialBest = race.laps === 0 ? null : parseLapTimeText(race.fastest_lap_time);
  if (!analysis) return {
    race: result, summaryOnly: true,
    pace: { bestLap: officialBest, cleanAverage: null, cleanLaps: 0, reference: null },
    sample: { telemetryLaps: 0, lapsWithoutTelemetry: 0, robust: false },
    micro: null, strengths: [], improvements: [], right: [], wrong: [], selfNote: null,
    sections: [], sectors: null, sectorsMessage: null, discarded: [],
  };
  const bestLap = officialBest ?? analysis.laps.bestFromLaps;
  const referenceGap = analysis.referenceTime != null && bestLap != null
    ? Number((analysis.referenceTime - bestLap).toFixed(3)) : analysis.referenceGap;
  const winner = raceWinnerGap(race.fastest_lap_time, race.winner_fastest_lap_time);
  const { strengths, improvements } = strengthsAndImprovements({
    gridPosition: race.grid_position, finishPosition: race.finish_position, incidents: race.incidents, laps: race.laps,
    bestLap, cleanAverage: analysis.laps.cleanAverage, paceTrend: analysis.laps.paceTrend,
    microPerLap: analysis.micro?.perLap ?? null, referenceMicroPerLap: analysis.micro?.reference ?? null,
    brakeRepeatShare: analysis.brakeRepeatShare, worstSector: analysis.worstSector, sections: analysis.sections,
  });
  return {
    race: result,
    pace: {
      bestLap, cleanAverage: analysis.laps.cleanAverage, cleanLaps: analysis.laps.cleanLaps,
      reference: referenceGap !== null ? { kind: "reference" as const, gap: referenceGap, estimated: analysis.referenceTime == null }
        : winner ? { kind: "winner" as const, gap: Number((-winner.seconds).toFixed(3)) } : null,
    },
    micro: analysis.micro,
    sample: analysis.sample,
    strengths, improvements, right: analysis.right, wrong: analysis.wrong,
    selfNote: analysis.selfNote,
    sections: analysis.sections,
    bestPasses: analysis.bestPasses,
    sectors: analysis.sectors,
    sectorsMessage: analysis.sectorsMessage,
    discarded: analysis.discarded,
  };
}

async function raceSelector(driverId: string, refresh: boolean) {
  const load = async () => {
    const races = await loadRaces(driverId);
    const analyzable = races.filter((race) => canAnalyzeRaceLaps(race.laps));
    const sessionsByRace = await matchSessions(driverId, analyzable);
    const allLaps = await loadRaceLaps(driverId, [...sessionsByRace.values()], analyzable, true);

    const list = races.map((race) => {
      const summaryOnly = !canAnalyzeRaceLaps(race.laps);
      const laps = summaryOnly ? [] : lapsOfSession(allLaps, sessionsByRace.get(race.id), race);
      return { id: race.id, label: raceLabel(race), summaryOnly, laps: race.laps, category: race.category, hasSession: sessionsByRace.has(race.id) || laps.length > 0, telemetryLaps: laps.filter((lap) => lap.telemetry_path).length };
    });
    return { races, list, sessions: [...sessionsByRace.entries()] };
  };
  return refresh ? load() : cachedQuery(["race-selector-v1", driverId, Math.floor(Date.now() / 120_000)],
    load, { tags: [CACHE_TAGS.results, CACHE_TAGS.laps], revalidate: 240 });
}

async function handleGet(request: Request) {
  try {
    const driverId = await currentDriverId();
    const params = new URL(request.url).searchParams;
    const { races, list, sessions } = await raceSelector(driverId, params.has("refresh") || request.headers.has("authorization"));
    if (!races.length) return cachedJson({ status: "ok", races: [], selectedId: null, debrief: null, message: "Nenhuma corrida registrada ainda." }, { sMaxAge: 60, tags: [CACHE_TAGS.results, CACHE_TAGS.laps, CACHE_TAGS.telemetryRef] });
    const requested = params.get("raceId");
    const selected = races.find((race) => race.id === requested || String(race.irstats_race_id) === requested)
      ?? races.find((race) => (list.find((item) => item.id === race.id)?.telemetryLaps ?? 0) >= 3)
      ?? races[0];
    const respond = (debrief: Awaited<ReturnType<typeof composeDebrief>>) =>
      cachedJson({ status: "ok", races: list, selectedId: selected.id, debrief }, { sMaxAge: 300, swr: 3600, tags: [CACHE_TAGS.results, CACHE_TAGS.laps, CACHE_TAGS.telemetryRef] });
    if (!canAnalyzeRaceLaps(selected.laps)) return respond(await composeDebrief(selected, null));
    const session = new Map(sessions).get(selected.id);
    const [allLaps, source] = await Promise.all([
      loadRaceLaps(driverId, session ? [session] : [], [selected], false),
      selected.car_id && selected.track_id ? referenceFor(driverId, selected.car_id, selected.track_id) : null,
    ]);
    const raceLaps = lapsOfSession(allLaps, session, selected);
    const key = `${CACHE_PREFIX}${selected.irstats_race_id}`;
    const setKey = lapSetKey(raceLaps) + (source ? "|" + source.uploaded_at + "|" + (source.lap_time ?? "estimated") : "");
    let blocked = false;

    const memoryKey = `${driverId}|${key}|${CACHE_VERSION}|${setKey}`;
    let analysis = (memoryCache.get(memoryKey) as Analysis | undefined) ?? null;
    if (!analysis) {
      const { data: cached } = await supabaseAdmin.from("race_debriefs").select("session_id,payload").eq("driver_id", driverId).eq("rating_category", key).maybeSingle();
      const payload = cached?.payload as Analysis | undefined;
      if (payload && payload.version === CACHE_VERSION && payload.lapSetKey === setKey && Number(cached?.session_id ?? 0) === Number(session?.id ?? 0)) analysis = payload;
    }
    if (!analysis) {
      const payload: Analysis = { ...(await buildAnalysis(driverId, selected, session, raceLaps, source, () => { blocked = true; })), lapSetKey: setKey };
      analysis = payload;
      if (!blocked && process.env.NODE_ENV === "production" && (session || raceLaps.length > 0)) {
        // Agent-only races have no matched Garage61 session: session_id 0 (column is NOT NULL; the read check normalizes null to 0).
        await supabaseAdmin.from("race_debriefs").upsert({ driver_id: driverId, rating_category: key, session_id: session?.id ?? 0, payload, computed_at: new Date().toISOString() }, { onConflict: "driver_id,rating_category" });
        const { data: rows } = await supabaseAdmin.from("race_debriefs").select("id,rating_category").eq("driver_id", driverId).like("rating_category", `${CACHE_PREFIX}%`).order("computed_at", { ascending: false });
        const entries = rows ?? [];
        if (entries.length > MAX_CACHED_RACES) {
          const calendar = await telemetryCalendar().catch(() => []);
          const current = new Set(races.filter(r => currentTraceSeason(calendar, { startTime: r.raced_at }))
            .map(r => CACHE_PREFIX + r.irstats_race_id));
          // Stable sort preserves recency within each group.
          entries.sort((a, b) => Number(current.has(b.rating_category)) - Number(current.has(a.rating_category)));
        }
        const stale = entries.slice(MAX_CACHED_RACES).map((row) => row.id);
        if (stale.length) await supabaseAdmin.from("race_debriefs").delete().in("id", stale);
      }
    }
    if (!blocked) memoryCache.set(memoryKey, analysis);
    if (memoryCache.size > 40) memoryCache.delete(memoryCache.keys().next().value!);

    const debrief = await composeDebrief(selected, analysis);
    if (blocked) return NextResponse.json({ status: "ok", races: list, selectedId: selected.id, debrief }, { headers: { "Cache-Control": "no-store" } });
    return respond(debrief);
  } catch (error) {
    return NextResponse.json({ status: "error", message: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}

export const GET = withDurableCache(handleGet, { version: "race-debrief-v5", tags: [CACHE_TAGS.results, CACHE_TAGS.laps, CACHE_TAGS.telemetryRef], ttlSeconds: 300 });
