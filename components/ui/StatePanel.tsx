"use client";

import type { ReactNode } from "react";
import { AlertTriangle, Inbox, RefreshCw } from "lucide-react";

/** Placeholder estruturado (padrão boardui skeleton + transitions-dev) para evitar CLS em carregamentos. */
export function SkeletonPanel({ rows = 3, cards = 0, label = "Carregando dados…" }: { rows?: number; cards?: number; label?: string }) {
  return (
    <div className="ng-skeleton-stack" role="status" aria-live="polite" aria-label={label}>
      <span className="t-skeleton" style={{ width: "36%", height: 14 }} />
      {cards > 0 && (
        <div className="ng-skeleton-grid">
          {Array.from({ length: cards }).map((_, idx) => (
            <span key={idx} className="t-skeleton" style={{ width: "100%", height: 74 }} />
          ))}
        </div>
      )}
      {Array.from({ length: rows }).map((_, idx) => (
        <span key={idx} className="t-skeleton" style={{ width: idx === rows - 1 ? "72%" : "100%", height: 18 }} />
      ))}
    </div>
  );
}

/** Painel unificado para estado vazio ou erro com ação de recuperação (padrão affectui empty-state). */
export function StatePanel({
  tone = "empty",
  title,
  description,
  onRetry,
  retryLabel = "Tentar novamente",
  action,
}: {
  tone?: "empty" | "error";
  title: string;
  description?: ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
  action?: ReactNode;
}) {
  return (
    <div className="ng-state-panel" data-tone={tone} role={tone === "error" ? "alert" : "status"}>
      <span className="ng-state-icon" aria-hidden>
        {tone === "error" ? <AlertTriangle size={18} strokeWidth={1.75} /> : <Inbox size={18} strokeWidth={1.75} />}
      </span>
      <p className="ng-state-title">{title}</p>
      {description && <p className="ng-state-desc">{description}</p>}
      {onRetry && (
        <button type="button" className="ngt-link-button" onClick={onRetry}>
          <RefreshCw size={13} strokeWidth={1.75} />
          <span>{retryLabel}</span>
        </button>
      )}
      {action}
    </div>
  );
}
