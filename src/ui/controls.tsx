import { useId, type CSSProperties, type ReactNode } from 'react';

export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="section">
      <h3>
        {title}
        {aside}
      </h3>
      {children}
    </section>
  );
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="hint-text">{children}</p>;
}

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  format?: (v: number) => string;
  onChange: (v: number) => void;
  testId?: string;
}

export function Slider({ label, value, min, max, step = 0.01, disabled, format, onChange, testId }: SliderProps) {
  const id = useId();
  const fill = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        data-testid={testId}
        style={{ '--fill': `${fill}%` } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="value">{format ? format(value) : String(value)}</span>
    </div>
  );
}

export const pct = (v: number) => `${Math.round(v * 100)}%`;
export const signed = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`;
export const fixed = (d: number) => (v: number) => v.toFixed(d);

interface ToggleProps {
  label: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
  testId?: string;
}

export function Toggle({ label, checked, disabled, onChange, testId }: ToggleProps) {
  const id = useId();
  return (
    <div className="field check">
      <span className="label" id={id}>
        {label}
      </span>
      <button
        type="button"
        role="switch"
        className="toggle"
        aria-checked={checked}
        aria-labelledby={id}
        disabled={disabled}
        data-testid={testId}
        onClick={() => onChange(!checked)}
      />
    </div>
  );
}

interface SegmentedProps<T extends string> {
  label?: string;
  value: T;
  options: readonly T[];
  labels?: Partial<Record<T, string>>;
  disabled?: boolean;
  onChange: (v: T) => void;
  testId?: string;
}

export function Segmented<T extends string>({ label, value, options, labels, disabled, onChange, testId }: SegmentedProps<T>) {
  const id = useId();
  const group = (
    <div className="segmented" role="group" aria-labelledby={label ? id : undefined} data-testid={testId}>
      {options.map((o) => (
        <button key={o} type="button" aria-pressed={o === value} disabled={disabled} onClick={() => onChange(o)}>
          {labels?.[o] ?? o}
        </button>
      ))}
    </div>
  );
  if (!label) return group;
  return (
    <div className="field" style={{ gridTemplateColumns: '96px minmax(0, 1fr)' }}>
      <span className="label" id={id}>
        {label}
      </span>
      {group}
    </div>
  );
}

interface SelectProps<T extends string | number> {
  label: string;
  value: T;
  options: readonly T[];
  labels?: (v: T) => string;
  disabled?: boolean;
  onChange: (v: T) => void;
  testId?: string;
}

export function Select<T extends string | number>({ label, value, options, labels, disabled, onChange, testId }: SelectProps<T>) {
  const id = useId();
  return (
    <div className="field" style={{ gridTemplateColumns: '96px minmax(0, 1fr)' }}>
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        value={String(value)}
        disabled={disabled}
        data-testid={testId}
        onChange={(e) => {
          const hit = options.find((o) => String(o) === e.target.value);
          if (hit !== undefined) onChange(hit);
        }}
      >
        {options.map((o) => (
          <option key={String(o)} value={String(o)}>
            {labels ? labels(o) : String(o)}
          </option>
        ))}
      </select>
    </div>
  );
}
