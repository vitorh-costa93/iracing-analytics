"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

const INT_RE = /^([+-]?)(\d{1,3}(?:\.\d{3})*|\d+)$/;

function parseFormattedInt(raw: string): { target: number; hadPlus: boolean; useGrouping: boolean } | null {
  const trimmed = raw.trim();
  const match = INT_RE.exec(trimmed);
  if (!match) return null;
  const [, sign, digits] = match;
  const num = Number(digits.replace(/\./g, ""));
  if (!Number.isFinite(num)) return null;
  return {
    target: sign === "-" ? -num : num,
    hadPlus: sign === "+",
    useGrouping: digits.includes(".") || num >= 1000,
  };
}

function formatLikeSource(n: number, hadPlus: boolean, useGrouping: boolean): string {
  const rounded = Math.round(n);
  const absFormatted = useGrouping
    ? Math.abs(rounded).toLocaleString("pt-BR")
    : String(Math.abs(rounded));
  if (rounded < 0) return `-${absFormatted}`;
  if (rounded > 0 && hadPlus) return `+${absFormatted}`;
  if (rounded === 0 && hadPlus) return "0";
  return absFormatted;
}

/** Anima números inteiros formatados (ex.: "5.249", "+27", "-869") com ease-out cubic,
 * respeitando `prefers-reduced-motion: reduce`. Valores não numéricos passam intactos. */
export function useCountUpDisplay(value: ReactNode, durationMs = 460): ReactNode {
  const parsed = typeof value === "string" ? parseFormattedInt(value) : null;
  const target = parsed?.target ?? null;
  const [displayNum, setDisplayNum] = useState<number | null>(target);
  const currentRef = useRef<number | null>(target);

  useEffect(() => {
    if (target === null) {
      currentRef.current = null;
      setDisplayNum(null);
      return;
    }

    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      currentRef.current = target;
      setDisplayNum(target);
      return;
    }

    const from = currentRef.current ?? 0;
    if (from === target) {
      setDisplayNum(target);
      return;
    }

    let rafId = 0;
    const start = performance.now();

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = from + (target - from) * eased;
      currentRef.current = next;
      setDisplayNum(next);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        currentRef.current = target;
        setDisplayNum(target);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [target, durationMs]);

  if (!parsed || displayNum === null) return value;
  return formatLikeSource(displayNum, parsed.hadPlus, parsed.useGrouping);
}
