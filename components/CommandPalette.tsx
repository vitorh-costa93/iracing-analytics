"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, GitCompare, History, LayoutDashboard, RefreshCw, Search, SlidersHorizontal } from "lucide-react";
import { runDataSync } from "@/lib/data-sync-action";

type CommandItem = {
  id: string;
  label: string;
  description: string;
  icon: typeof LayoutDashboard;
  run: () => void;
};

export default function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const items = useMemo<CommandItem[]>(() => [
    { id: "overview", label: "Visão Geral", description: "KPIs da temporada, Race Survival e últimas corridas", icon: LayoutDashboard, run: () => router.push("/") },
    { id: "debrief", label: "Deep Dive · Race Debrief", description: "Análise curva a curva, consistência e campo da corrida", icon: Activity, run: () => router.push("/telemetry?tab=debrief") },
    { id: "compare", label: "Deep Dive · Comparação de carros", description: "Diferença entre carros por trecho e evolução do gap", icon: GitCompare, run: () => router.push("/telemetry?tab=compare") },
    { id: "history", label: "Deep Dive · Histórico", description: "Matriz Ritmo × Conversão e histórico por pista/carro", icon: History, run: () => router.push("/telemetry?tab=history") },
    { id: "setup", label: "Setup Lab", description: "Engenheiro de pista, comparador A/B e Assistente IA", icon: SlidersHorizontal, run: () => router.push("/setup") },
    { id: "sync", label: "Atualizar dados", description: "Revalidar resultados e telemetria das fontes", icon: RefreshCw, run: () => { void runDataSync(); } },
  ], [router]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => item.label.toLowerCase().includes(q) || item.description.toLowerCase().includes(q));
  }, [items, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  useEffect(() => {
    setActiveIndex((idx) => (filtered.length ? Math.min(idx, filtered.length - 1) : 0));
  }, [filtered.length]);

  if (!open) return null;

  function execute(item: CommandItem | undefined) {
    if (!item) return;
    onClose();
    item.run();
  }

  return (
    <div className="ng-cmd-backdrop t-backdrop-in" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        className="ng-cmd-dialog t-modal-in"
        role="dialog"
        aria-modal="true"
        aria-label="Navegação rápida"
        onKeyDown={(e) => {
          if (e.key === "Escape") { e.preventDefault(); onClose(); }
          else if (e.key === "ArrowDown") { e.preventDefault(); setActiveIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActiveIndex((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0)); }
          else if (e.key === "Enter") { e.preventDefault(); execute(filtered[activeIndex]); }
        }}
      >
        <div className="ng-cmd-head">
          <Search size={16} aria-hidden />
          <input
            ref={inputRef}
            type="text"
            className="ng-cmd-input"
            placeholder="Ir para tela ou executar ação…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Buscar comando ou tela"
          />
          <kbd className="ng-kbd">ESC</kbd>
        </div>
        <div className="ng-cmd-list" role="listbox" aria-label="Comandos disponíveis">
          {filtered.length === 0 ? (
            <div className="ng-cmd-empty">Nenhum comando encontrado para “{query}”.</div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  data-active={active ? "true" : undefined}
                  className="ng-cmd-item"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => execute(item)}
                >
                  <Icon size={16} strokeWidth={1.75} aria-hidden />
                  <div className="ng-cmd-item-text">
                    <span className="ng-cmd-item-label">{item.label}</span>
                    <span className="ng-cmd-item-desc">{item.description}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
