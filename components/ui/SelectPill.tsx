"use client";

import type { LucideIcon } from "lucide-react";
import type { CSSProperties } from "react";

export type SelectPillOption<T extends string> = { value: T; label: string; disabled?: boolean };

/** Shared visual and accessible labels for native filters, including touch and keyboard input. */
export function SelectPill<T extends string>({ icon: Icon, options, value, onChange, label, ariaLabel, disabled, className, style }: {
  options: ReadonlyArray<SelectPillOption<T>>;
  value: T;
  onChange: (value: T) => void;
  label?: string;
  ariaLabel: string;
  icon: LucideIcon;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span className={className ? `ng-select ng-filter ${className}` : "ng-select ng-filter"} style={style}>
      <Icon size={17} aria-hidden />
      <span className="ng-filter-title" aria-hidden>{label ?? ariaLabel}</span>
      <select
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        title={options.find(option => option.value === value)?.label}
        onChange={(event) => onChange(event.target.value as T)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>
        ))}
      </select>
      <span className="ng-select-arrow" aria-hidden>▾</span>
    </span>
  );
}
