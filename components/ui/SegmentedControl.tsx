"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

export type SegmentedOption<T extends string> = { value: T; label: ReactNode; disabled?: boolean };

/** Seletor segmentado do mockup (ex.: Sports Car / Formula Car, Pista / Carro): trilho com
 * pílula deslizante (.ng-segmented-thumb) acompanhando a opção ativa. */
export function SegmentedControl<T extends string>({ options, value, onChange, ariaLabel, className }: {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef(new Map<T, HTMLButtonElement>());
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);

  const measure = useCallback(() => {
    const btn = btnRefs.current.get(value);
    if (!btn || btn.offsetWidth <= 0) {
      setThumb(null);
      return;
    }
    const next = { left: btn.offsetLeft, width: btn.offsetWidth };
    setThumb((prev) => (prev && prev.left === next.left && prev.width === next.width ? prev : next));
  }, [value]);

  useLayoutEffect(() => {
    measure();
  }, [measure, options]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);

  return (
    <div
      ref={rootRef}
      className={className ? `ng-segmented ${className}` : "ng-segmented"}
      role="group"
      aria-label={ariaLabel}
      data-has-thumb={thumb ? "true" : undefined}
    >
      {thumb && (
        <span
          className="ng-segmented-thumb"
          aria-hidden
          style={{ width: thumb.width, transform: `translateX(${thumb.left}px)` }}
        />
      )}
      {options.map((option) => (
        <button
          key={option.value}
          ref={(el) => {
            if (el) btnRefs.current.set(option.value, el);
            else btnRefs.current.delete(option.value);
          }}
          type="button"
          aria-pressed={option.value === value}
          disabled={option.disabled}
          onClick={() => { if (option.value !== value) onChange(option.value); }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
