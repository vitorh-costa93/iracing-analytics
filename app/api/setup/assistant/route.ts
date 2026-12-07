import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { modelFor } from "@/lib/ai-models";
import { logAiUsage, parseOpenAiUsage } from "@/lib/ai-usage";
import { setupDisplayName } from "@/lib/setup-names";
import { categoryOf, diffSetups, type DecodedRow } from "@/lib/setup-diff";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

type AssistantMessage = {
  role: "user" | "assistant";
  content: string;
  images?: string[];
};

const MAX_MESSAGES = 12;
const MAX_MESSAGE_LENGTH = 4000;
const MAX_IMAGES_PER_MESSAGE = 4;
const MAX_OUTPUT_TOKENS = 2400;
const MAX_TOOL_ROUNDS = 5;

function sanitizeImages(images: unknown): string[] {
  if (!Array.isArray(images)) return [];
  return images
    .filter((img): img is string => typeof img === "string" && /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(img) && img.length <= 2_500_000)
    .slice(0, MAX_IMAGES_PER_MESSAGE);
}

function effectiveKind(filename: string, setupKind: string | null): "fixed" | "commercial" | "open" | "unknown" {
  if (/_fixed\b|_qual\b/i.test(filename) || setupKind === "fixed") return "fixed";
  if (setupKind === "commercial" || /(\bTS\b|P1Doks|VRS|HYMO|Majors|Apex)/i.test(filename)) return "commercial";
  if (setupKind === "open") return "open";
  return "unknown";
}

function isWetFile(f: string) { return /\bwet\b/i.test(f); }
function isQualFile(f: string) { return /\bqual(i)?\b|_q_/i.test(f); }

const TOOLS = [
  {
    type: "function",
    name: "analyze_setup_patterns",
    description: "Agrega estatisticamente TODOS os setups decodificados de um carro no banco (comerciais vs. fixed): identifica parâmetros invariantes (base sólida), parâmetros que variam por pista, tabela por pista dos ajustes-chave e frequência de mudanças Comercial vs. Fixed na mesma pista. Use sempre que o usuário pedir padrões, análise entre várias pistas ou comparação comercial vs. fixed.",
    parameters: {
      type: "object",
      properties: {
        car_query: { type: "string", description: "Nome parcial ou completo do carro (ex.: 'SF23', 'Porsche 963', 'GT3')." },
        session_scope: { type: "string", enum: ["race_dry", "qual", "wet", "all"], description: "Recorte de sessão (padrão 'race_dry' para corrida no seco)." },
      },
      required: ["car_query"],
    },
  },
  {
    type: "function",
    name: "list_setups",
    description: "Lista os setups do piloto na base de dados (todos os carros e pistas), filtrando por carro, pista ou tipo efetivo (fixed, commercial, open, unknown).",
    parameters: {
      type: "object",
      properties: {
        car_query: { type: "string", description: "Filtro parcial pelo nome do carro." },
        track_query: { type: "string", description: "Filtro parcial pelo nome da pista." },
        setup_kind: { type: "string", enum: ["fixed", "commercial", "open", "unknown"], description: "Tipo efetivo do setup." },
        only_decoded: { type: "boolean", description: "Se true, retorna apenas setups com parâmetros decodificados." },
      },
    },
  },
  {
    type: "function",
    name: "inspect_or_compare_setups",
    description: "Lê os parâmetros reais de 1 setup específico ou compara até 6 setups por ID ou por carro+pista.",
    parameters: {
      type: "object",
      properties: {
        setup_ids: { type: "array", items: { type: "string" }, description: "IDs específicos de setups (até 6)." },
        car_query: { type: "string", description: "Filtro parcial pelo carro (usado quando setup_ids não é informado)." },
        track_query: { type: "string", description: "Filtro parcial pela pista (opcional)." },
      },
    },
  },
  {
    type: "function",
    name: "query_race_history",
    description: "Consulta o histórico de corridas do piloto (posição, largada, Δ iRating, incidentes, melhor volta) filtrando por carro, pista ou categoria.",
    parameters: {
      type: "object",
      properties: {
        car_query: { type: "string", description: "Filtro parcial pelo nome do carro." },
        track_query: { type: "string", description: "Filtro parcial pelo nome da pista." },
        category: { type: "string", enum: ["sports_car", "formula_car"], description: "Categoria de licença." },
        limit: { type: "integer", description: "Quantidade máxima de corridas (padrão 15, máximo 40)." },
      },
    },
  },
] as const;

type CatalogMaps = {
  driverId: string;
  driverName: string;
  cars: Map<number, string>;
  tracks: Map<number, string>;
};

async function loadCatalog(): Promise<CatalogMaps> {
  const { data: driver, error } = await supabaseAdmin
    .from("drivers")
    .select("id,name")
    .order("updated_at", { ascending: false })
    .limit(1)
    .single();
  if (error || !driver) throw new Error("Piloto não encontrado na base.");

  const [carsRes, tracksRes] = await Promise.all([
    supabaseAdmin.from("cars").select("id,name"),
    supabaseAdmin.from("tracks").select("id,name,variant"),
  ]);
  const cars = new Map<number, string>((carsRes.data ?? []).map((c) => [Number(c.id), String(c.name)]));
  const tracks = new Map<number, string>(
    (tracksRes.data ?? []).map((t) => [Number(t.id), `${t.name}${t.variant ? ` (${t.variant})` : ""}`])
  );
  return { driverId: String(driver.id), driverName: String(driver.name ?? "Piloto"), cars, tracks };
}

function norm(v: unknown): string {
  return typeof v === "string" ? v.trim().toLowerCase() : "";
}

function isReadoutParam(section: string, label: string): boolean {
  if (categoryOf(label, section) === "display") return true;
  if (/tread|temp|hot pressure|fuel|remaining/i.test(`${section} ${label}`)) return true;
  return false;
}

async function runTool(name: string, rawArgs: string, catalog: CatalogMaps): Promise<string> {
  let args: Record<string, unknown> = {};
  try { args = JSON.parse(rawArgs || "{}") as Record<string, unknown>; } catch { args = {}; }

  if (name === "analyze_setup_patterns") {
    const carQ = norm(args.car_query);
    const scope = norm(args.session_scope) || "race_dry";

    const { data, error } = await supabaseAdmin
      .from("setup_files")
      .select("id,car_id,track_id,setup_kind,source,filename,decoded_params")
      .eq("driver_id", catalog.driverId)
      .not("decoded_params", "is", null)
      .order("created_at", { ascending: false })
      .limit(300);
    if (error) return JSON.stringify({ error: error.message });

    type SetupRow = { id: string; car_id: number; track_id: number; setup_kind: string | null; source: string; filename: string; decoded_params: DecodedRow[] };
    const matched = ((data ?? []) as SetupRow[]).filter((r) => {
      const carName = (catalog.cars.get(Number(r.car_id)) ?? "").toLowerCase();
      return (!carQ || carName.includes(carQ)) && Array.isArray(r.decoded_params) && r.decoded_params.length > 0;
    });

    const scopeMatch = (f: string) => {
      if (scope === "all") return true;
      if (scope === "wet") return isWetFile(f);
      if (scope === "qual") return isQualFile(f) && !isWetFile(f);
      return !isWetFile(f) && !isQualFile(f);
    };

    const fixeds = matched.filter((r) => effectiveKind(r.filename, r.setup_kind) === "fixed" && (scope === "all" || !isWetFile(r.filename)));
    const commercialsRaw = matched.filter((r) => effectiveKind(r.filename, r.setup_kind) === "commercial" && scopeMatch(r.filename));

    // Deduplica por (track_id + nome limpo) para evitar contar o mesmo setup gravado 2x em sessões repetidas.
    const seen = new Set<string>();
    const commercials: SetupRow[] = [];
    for (const c of commercialsRaw) {
      const clean = setupDisplayName(c.filename);
      const key = `${c.track_id}|${clean}`;
      if (seen.has(key)) continue;
      seen.add(key);
      commercials.push(c);
    }

    if (commercials.length === 0) {
      return JSON.stringify({ message: `Nenhum setup comercial decodificado encontrado para '${args.car_query}' no recorte '${scope}'.` });
    }

    const keyOf = (p: DecodedRow) => `${p.section ?? ""} > ${p.label ?? ""}`;
    const commMap = new Map<string, Set<string>>();
    const fixedMap = new Map<string, Set<string>>();

    for (const s of commercials) {
      for (const p of s.decoded_params) {
        if (!p.label || p.metric_value === undefined || isReadoutParam(String(p.section ?? ""), String(p.label))) continue;
        const k = keyOf(p);
        if (!commMap.has(k)) commMap.set(k, new Set());
        commMap.get(k)!.add(String(p.metric_value));
      }
    }
    for (const s of fixeds) {
      for (const p of s.decoded_params) {
        if (!p.label || p.metric_value === undefined || isReadoutParam(String(p.section ?? ""), String(p.label))) continue;
        const k = keyOf(p);
        if (!fixedMap.has(k)) fixedMap.set(k, new Set());
        fixedMap.get(k)!.add(String(p.metric_value));
      }
    }

    const invariants: Array<{ param: string; commercial: string; fixed: string[] }> = [];
    const lowVariation: Array<{ param: string; values: string[]; fixed: string[] }> = [];
    const perTrackVariation: Array<{ param: string; distinct_count: number; sample: string[] }> = [];

    for (const [k, vals] of commMap.entries()) {
      const arr = [...vals];
      const fArr = [...(fixedMap.get(k) ?? [])].slice(0, 4);
      if (arr.length === 1) invariants.push({ param: k, commercial: arr[0], fixed: fArr });
      else if (arr.length <= 3) lowVariation.push({ param: k, values: arr, fixed: fArr });
      else perTrackVariation.push({ param: k, distinct_count: arr.length, sample: arr.slice(0, 5) });
    }

    // Pareamento mesma pista: Comercial vs Fixed
    const fixedByTrack = new Map<number, SetupRow>();
    for (const f of fixeds) {
      if (!fixedByTrack.has(f.track_id) || /_fixed\b/i.test(f.filename)) fixedByTrack.set(f.track_id, f);
    }

    let pairedCount = 0;
    const diffFreq = new Map<string, { count: number; examples: string[] }>();
    for (const c of commercials) {
      const f = fixedByTrack.get(c.track_id);
      if (!f) continue;
      pairedCount += 1;
      const fParams = new Map(f.decoded_params.map((p) => [keyOf(p), String(p.metric_value ?? "")]));
      for (const p of c.decoded_params) {
        if (!p.label || p.metric_value === undefined || isReadoutParam(String(p.section ?? ""), String(p.label))) continue;
        const k = keyOf(p);
        const fv = fParams.get(k);
        const cv = String(p.metric_value);
        if (fv !== undefined && fv !== cv) {
          const entry = diffFreq.get(k) ?? { count: 0, examples: [] };
          entry.count += 1;
          if (entry.examples.length < 2) {
            entry.examples.push(`${catalog.tracks.get(c.track_id) ?? c.track_id}: ${fv} -> ${cv}`);
          }
          diffFreq.set(k, entry);
        }
      }
    }

    const alwaysOrOftenChanged = [...diffFreq.entries()]
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 28)
      .map(([param, info]) => ({ param, changed_in: `${info.count}/${pairedCount}`, examples: info.examples }));

    // Resumo compacto por pista dos parâmetros-chave de ajuste
    const getParam = (rows: DecodedRow[], secRe: RegExp, lblRe: RegExp) =>
      rows.find((p) => secRe.test(String(p.section ?? "")) && lblRe.test(String(p.label ?? "")))?.metric_value;

    const byTrack = commercials.slice(0, 22).map((c) => ({
      track: catalog.tracks.get(c.track_id) ?? `Pista ${c.track_id}`,
      setup: setupDisplayName(c.filename),
      wing: getParam(c.decoded_params, /rear aero/i, /wing/i) ?? null,
      flap: getParam(c.decoded_params, /front aero/i, /flap/i) ?? null,
      gurney: getParam(c.decoded_params, /rear aero/i, /gurney/i) ?? null,
      front_rh: getParam(c.decoded_params, /left front/i, /ride height/i) ?? null,
      rear_rh: getParam(c.decoded_params, /left rear/i, /ride height/i) ?? null,
      front_spring_or_tbar: getParam(c.decoded_params, /left front/i, /torsion bar|spring rate/i) ?? null,
      rear_spring: getParam(c.decoded_params, /left rear/i, /spring rate/i) ?? null,
      arb_f_pos: getParam(c.decoded_params, /^front$/i, /arb position/i) ?? null,
      arb_r_pos: getParam(c.decoded_params, /^rear$/i, /arb position/i) ?? null,
      diff_preload: getParam(c.decoded_params, /differential/i, /preload/i) ?? null,
      brake_bias: getParam(c.decoded_params, /front|brake/i, /brake.*bias/i) ?? null,
    }));

    return JSON.stringify({
      commercial_count: commercials.length,
      fixed_count: fixeds.length,
      same_track_pairs: pairedCount,
      invariants_100pct: invariants.slice(0, 15),
      low_variation_base: lowVariation.slice(0, 15),
      high_variation_params_count: perTrackVariation.length,
      commercial_vs_fixed_frequency: alwaysOrOftenChanged,
      per_track_summary: byTrack,
    });
  }

  if (name === "list_setups") {
    const carQ = norm(args.car_query);
    const trackQ = norm(args.track_query);
    const kind = norm(args.setup_kind);
    const onlyDecoded = Boolean(args.only_decoded);

    let query = supabaseAdmin
      .from("setup_files")
      .select("id,car_id,track_id,season_id,setup_kind,source,filename,decoded_at,created_at")
      .eq("driver_id", catalog.driverId)
      .order("created_at", { ascending: false })
      .limit(300);
    if (onlyDecoded) query = query.not("decoded_params", "is", null);

    const { data, error } = await query;
    if (error) return JSON.stringify({ error: error.message });

    const items = (data ?? [])
      .map((row) => {
        const filename = String(row.filename ?? "");
        return {
          id: String(row.id),
          name: setupDisplayName(filename),
          car: catalog.cars.get(Number(row.car_id)) ?? `Carro ${row.car_id}`,
          track: catalog.tracks.get(Number(row.track_id)) ?? `Pista ${row.track_id}`,
          effective_kind: effectiveKind(filename, row.setup_kind ? String(row.setup_kind) : null),
          source: String(row.source ?? ""),
          season_id: row.season_id != null ? String(row.season_id) : null,
          decoded: Boolean(row.decoded_at),
        };
      })
      .filter((item) =>
        (!carQ || item.car.toLowerCase().includes(carQ))
        && (!trackQ || item.track.toLowerCase().includes(trackQ))
        && (!kind || item.effective_kind === kind)
      );

    return JSON.stringify({ total_matched: items.length, setups: items.slice(0, 80) });
  }

  if (name === "inspect_or_compare_setups") {
    const setupIds = Array.isArray(args.setup_ids)
      ? args.setup_ids.filter((id): id is string => typeof id === "string" && id.length > 0).slice(0, 6)
      : [];
    const carQ = norm(args.car_query);
    const trackQ = norm(args.track_query);

    let rows: Array<{ id: string; car_id: number; track_id: number; setup_kind: string | null; source: string; filename: string; decoded_params: DecodedRow[] | null }> = [];
    if (setupIds.length > 0) {
      const { data, error } = await supabaseAdmin
        .from("setup_files")
        .select("id,car_id,track_id,setup_kind,source,filename,decoded_params")
        .eq("driver_id", catalog.driverId)
        .in("id", setupIds);
      if (error) return JSON.stringify({ error: error.message });
      rows = (data ?? []) as typeof rows;
    } else {
      const { data, error } = await supabaseAdmin
        .from("setup_files")
        .select("id,car_id,track_id,setup_kind,source,filename,decoded_params")
        .eq("driver_id", catalog.driverId)
        .not("decoded_params", "is", null)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) return JSON.stringify({ error: error.message });
      const filtered = ((data ?? []) as typeof rows).filter((r) => {
        const carName = (catalog.cars.get(Number(r.car_id)) ?? "").toLowerCase();
        const trackName = (catalog.tracks.get(Number(r.track_id)) ?? "").toLowerCase();
        return (!carQ || carName.includes(carQ)) && (!trackQ || trackName.includes(trackQ));
      });
      const fixed = filtered.filter((r) => effectiveKind(r.filename, r.setup_kind) === "fixed").slice(0, 2);
      const others = filtered.filter((r) => effectiveKind(r.filename, r.setup_kind) !== "fixed").slice(0, 6 - fixed.length);
      rows = [...fixed, ...others];
    }

    const valid = rows.filter((r) => Array.isArray(r.decoded_params) && r.decoded_params.length > 0);
    if (valid.length === 0) {
      return JSON.stringify({ message: "Nenhum setup com parâmetros decodificados encontrado para os filtros informados." });
    }

    if (valid.length === 1) {
      const s = valid[0];
      const params = (s.decoded_params ?? [])
        .filter((p) => p.label && p.metric_value !== undefined && !isReadoutParam(String(p.section ?? ""), String(p.label)))
        .slice(0, 90)
        .map((p) => ({
          section: p.section ?? "",
          label: p.label ?? "",
          value: String(p.metric_value),
          category: categoryOf(String(p.label), String(p.section ?? "")),
        }));
      return JSON.stringify({
        setup: {
          id: s.id,
          name: setupDisplayName(s.filename),
          car: catalog.cars.get(Number(s.car_id)) ?? `Carro ${s.car_id}`,
          track: catalog.tracks.get(Number(s.track_id)) ?? `Pista ${s.track_id}`,
          effective_kind: effectiveKind(s.filename, s.setup_kind),
        },
        parameters: params,
      });
    }

    const base = valid[0];
    const comparisons = valid.slice(1).map((target) => {
      const diff = diffSetups(base.decoded_params ?? [], target.decoded_params ?? []);
      return {
        compared_to: {
          id: target.id,
          name: setupDisplayName(target.filename),
          car: catalog.cars.get(Number(target.car_id)) ?? `Carro ${target.car_id}`,
          track: catalog.tracks.get(Number(target.track_id)) ?? `Pista ${target.track_id}`,
          effective_kind: effectiveKind(target.filename, target.setup_kind),
        },
        settable_changes: diff
          .filter((c) => c.settable)
          .slice(0, 45)
          .map((c) => ({ category: c.category, section: c.section, label: c.label, base: c.before, target: c.after })),
      };
    });

    return JSON.stringify({
      base: {
        id: base.id,
        name: setupDisplayName(base.filename),
        car: catalog.cars.get(Number(base.car_id)) ?? `Carro ${base.car_id}`,
        track: catalog.tracks.get(Number(base.track_id)) ?? `Pista ${base.track_id}`,
        effective_kind: effectiveKind(base.filename, base.setup_kind),
      },
      comparisons,
    });
  }

  if (name === "query_race_history") {
    const carQ = norm(args.car_query);
    const trackQ = norm(args.track_query);
    const category = norm(args.category);
    const limit = Math.min(40, Math.max(1, Number(args.limit) || 15));

    let query = supabaseAdmin
      .from("race_results")
      .select("raced_at,car_id,track_id,series_name,rating_category,start_position,finish_position,irating_delta,incidents,best_lap_time")
      .eq("driver_id", catalog.driverId)
      .order("raced_at", { ascending: false })
      .limit(250);
    if (category) query = query.eq("rating_category", category);

    const { data, error } = await query;
    if (error) return JSON.stringify({ error: error.message });

    const races = (data ?? [])
      .map((r) => ({
        date: r.raced_at ? new Date(String(r.raced_at)).toISOString().slice(0, 10) : null,
        car: catalog.cars.get(Number(r.car_id)) ?? `Carro ${r.car_id}`,
        track: catalog.tracks.get(Number(r.track_id)) ?? `Pista ${r.track_id}`,
        series: String(r.series_name ?? ""),
        category: String(r.rating_category ?? ""),
        grid: r.start_position,
        finish: r.finish_position,
        irating_delta: r.irating_delta,
        incidents: r.incidents,
        best_lap: r.best_lap_time,
      }))
      .filter((r) => (!carQ || r.car.toLowerCase().includes(carQ)) && (!trackQ || r.track.toLowerCase().includes(trackQ)));

    const slice = races.slice(0, limit);
    const totalDelta = races.reduce((acc, r) => acc + (Number(r.irating_delta) || 0), 0);
    return JSON.stringify({ total_matched: races.length, total_irating_delta: totalDelta, races: slice });
  }

  return JSON.stringify({ error: `Tool desconhecida: ${name}` });
}

type ResponsesOutputItem = {
  type?: string;
  id?: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  content?: Array<{ type?: string; text?: string }>;
};

export async function POST(request: NextRequest) {
  const t0 = Date.now();
  const model = modelFor("engineer");
  let totalIn = 0, totalCached = 0, totalOut = 0;

  try {
    const apiKey = process.env.OPENAI_KEY;
    if (!apiKey) {
      return NextResponse.json({ status: "error", message: "OPENAI_KEY não configurada." }, { status: 500 });
    }

    const body = (await request.json()) as { messages?: AssistantMessage[] };
    const rawMessages = Array.isArray(body.messages) ? body.messages.slice(-MAX_MESSAGES) : [];
    const normalized = rawMessages
      .filter((m) => m && (m.role === "user" || m.role === "assistant"))
      .map((m) => ({
        role: m.role,
        content: typeof m.content === "string" ? m.content.trim().slice(0, MAX_MESSAGE_LENGTH) : "",
        images: m.role === "user" ? sanitizeImages(m.images) : [],
      }))
      .filter((m) => m.content.length > 0 || m.images.length > 0);

    if (normalized.length === 0) {
      return NextResponse.json({ status: "error", message: "Envie uma mensagem ou imagem para o assistente." }, { status: 400 });
    }

    let userImageTurns = 0;
    const keepImagesAt = new Set<number>();
    for (let i = normalized.length - 1; i >= 0; i--) {
      if (normalized[i].role === "user" && normalized[i].images.length > 0 && userImageTurns < 2) {
        keepImagesAt.add(i);
        userImageTurns += 1;
      }
    }

    const catalog = await loadCatalog();
    const instructions = [
      `Você é o Assistente IA Sênior de Engenharia de Pista do Racing Analytics para o piloto ${catalog.driverName}, conectado diretamente à base completa no Supabase.`,
      "Aqui você NÃO fica preso ao carro+pista selecionado no topo — use as ferramentas para cruzar todos os carros, pistas, setups (fixos vs. comerciais) e histórico de corridas.",
      "Regras de qualidade analítica:",
      "1. Para perguntas sobre padrões entre setups comerciais e fixed, variação por pista ou base sólida: chame primeiro `analyze_setup_patterns` (que agrega todos os setups do carro no banco, incluindo os de `ibt_setup`).",
      "2. Para dúvidas sobre uma pista específica ou comparação pontual entre 2–6 arquivos: use `list_setups` + `inspect_or_compare_setups`.",
      "3. Estruture as respostas com clareza de engenheiro de pista: comece direto pelos achados principais com números exatos (ex.: '24/24 pares', '131/124 kPa'), use tabelas Markdown bem formatadas ao comparar pistas/parâmetros e explique o porquê físico de cada ajuste.",
      "4. Suporta leitura de prints (garagem do iRacing ou telemetria) enviados via imagem. Nunca invente parâmetros que não estejam nos dados das ferramentas ou nos prints.",
    ].join("\n");

    const inputItems: Array<Record<string, unknown>> = normalized.map((msg, idx) => {
      if (msg.role === "user" && keepImagesAt.has(idx)) {
        const parts: Array<{ type: "input_text"; text: string } | { type: "input_image"; image_url: string; detail: "auto" }> = [];
        if (msg.content) parts.push({ type: "input_text", text: msg.content });
        for (const url of msg.images) parts.push({ type: "input_image", image_url: url, detail: "auto" });
        return { role: "user", content: parts };
      }
      return { role: msg.role, content: msg.content };
    });

    let reply: string | null = null;
    let previousResponseId: string | undefined;
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const response = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          instructions,
          input: inputItems,
          ...(previousResponseId ? { previous_response_id: previousResponseId } : {}),
          tools: TOOLS,
          tool_choice: round < MAX_TOOL_ROUNDS ? "auto" : "none",
          reasoning: { effort: "medium" },
          max_output_tokens: MAX_OUTPUT_TOKENS,
        }),
      });

      const data = (await response.json()) as {
        id?: string;
        output_text?: string;
        output?: ResponsesOutputItem[];
        usage?: unknown;
        error?: { message?: string };
      };

      const usage = parseOpenAiUsage(data.usage);
      totalIn += usage.inputTokens ?? 0;
      totalCached += usage.cachedTokens ?? 0;
      totalOut += usage.outputTokens ?? 0;

      if (!response.ok) {
        await logAiUsage({ task: "engineer", model, ok: false, inputTokens: totalIn, cachedTokens: totalCached, outputTokens: totalOut, durationMs: Date.now() - t0, error: data.error?.message ?? `HTTP ${response.status}` });
        return NextResponse.json({ status: "error", message: data.error?.message ?? "Erro ao consultar o assistente de IA." }, { status: 502 });
      }

      const output = data.output ?? [];
      const toolCalls = output.filter((item) => item.type === "function_call" && item.name && item.call_id);

      if (toolCalls.length > 0 && round < MAX_TOOL_ROUNDS) {
        if (!data.id) throw new Error("Resposta da API sem identificador para continuar as ferramentas.");
        const results = await Promise.all(
          toolCalls.map(async (tc) => ({
            type: "function_call_output",
            call_id: tc.call_id,
            output: await runTool(tc.name!, tc.arguments ?? "{}", catalog),
          }))
        );
        previousResponseId = data.id;
        inputItems.splice(0, inputItems.length, ...results);
        continue;
      }

      const textParts = output
        .filter((item) => item.type === "message")
        .flatMap((item) => item.content ?? [])
        .map((c) => c.text ?? "")
        .filter(Boolean);
      reply = (data.output_text || textParts.join("\n")).trim() || null;
      break;
    }

    if (!reply) {
      await logAiUsage({ task: "engineer", model, ok: false, inputTokens: totalIn, cachedTokens: totalCached, outputTokens: totalOut, durationMs: Date.now() - t0, error: "empty_reply" });
      return NextResponse.json({ status: "error", message: "O assistente não retornou resposta." }, { status: 502 });
    }

    await logAiUsage({ task: "engineer", model, ok: true, inputTokens: totalIn, cachedTokens: totalCached, outputTokens: totalOut, durationMs: Date.now() - t0 });
    return NextResponse.json({ status: "ok", reply });
  } catch (error) {
    await logAiUsage({ task: "engineer", model, ok: false, inputTokens: totalIn, cachedTokens: totalCached, outputTokens: totalOut, durationMs: Date.now() - t0, error: error instanceof Error ? error.message : String(error) });
    return NextResponse.json({ status: "error", message: "Não foi possível consultar o assistente agora." }, { status: 500 });
  }
}
