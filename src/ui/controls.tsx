import { useId, type CSSProperties, type ReactNode } from 'react';
import { useUi } from '../state/ui';
import { Icon } from './icons';

interface SectionProps {
  title: string;
  children: ReactNode;
  /** Extra controls on the right of the heading (e.g. a reset button). */
  aside?: ReactNode;
  /** Key for remembering the open state; defaults to the title. */
  id?: string;
  defaultOpen?: boolean;
  /** false: always open, no toggle. */
  collapsible?: boolean;
}

export function Section({ title, children, aside, id, defaultOpen = true, collapsible = true }: SectionProps) {
  const key = id ?? title;
  const stored = useUi((s) => s.sections[key]);
  const setSection = useUi((s) => s.setSection);
  const bodyId = useId();
  const open = !collapsible || (stored ?? defaultOpen);
  return (
    <section className={`section${open ? ' open' : ''}`}>
      <div className="section-head">
        {collapsible ? (
          <button type="button" className="section-toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setSection(key, !open)}>
            <Icon name="down" size={14} className="chev" />
            <h3>{title}</h3>
          </button>
        ) : (
          <h3>{title}</h3>
        )}
        {aside && open && <div className="section-aside">{aside}</div>}
      </div>
      {open && (
        <div className="section-body" id={bodyId}>
          {children}
        </div>
      )}
    </section>
  );
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="hint-text">{children}</p>;
}

/** Small "reset" button shown next to a value that differs from its default. */
function ResetButton({ label, onClick, title }: { label: string; onClick: () => void; title: string }) {
  return (
    <button type="button" className="reset-btn" onClick={onClick} title={title} aria-label={`Reset ${label}`}>
      <Icon name="replay" size={12} />
    </button>
  );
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
  /** Default value: enables the reset button and double-click to reset. */
  def?: number;
}

export function Slider({ label, value, min, max, step = 0.01, disabled, format, onChange, testId, def }: SliderProps) {
  const id = useId();
  const fill = max > min ? ((value - min) / (max - min)) * 100 : 0;
  const show = format ?? String;
  const reset = def !== undefined && Math.abs(value - def) > step / 2 ? def : null;
  return (
    <div className={`field slider${disabled ? ' disabled' : ''}`}>
      <div className="field-head">
        <label htmlFor={id}>{label}</label>
        {reset !== null && !disabled && <ResetButton label={label} onClick={() => onChange(reset)} title={`Reset to ${show(reset)} (or double-click the slider)`} />}
        <output htmlFor={id} className="value">
          {show(value)}
        </output>
      </div>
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
        onDoubleClick={() => def !== undefined && onChange(def)}
      />
    </div>
  );
}

export const pct = (v: number) => `${Math.round(v * 100)}%`;
export const signed = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`;
export const fixed = (d: number) => (v: number) => v.toFixed(d);

interface ToggleProps {
  label: ReactNode;
  /** Optional second line under the label. */
  description?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
  testId?: string;
}

export function Toggle({ label, description, checked, disabled, onChange, testId }: ToggleProps) {
  const id = useId();
  return (
    <div className={`field toggle-row${disabled ? ' disabled' : ''}`}>
      <label htmlFor={id} className="toggle-text">
        <span className="label">{label}</span>
        {description && <span className="desc">{description}</span>}
      </label>
      <button type="button" role="switch" id={id} className="toggle" aria-checked={checked} disabled={disabled} data-testid={testId} onClick={() => onChange(!checked)} />
    </div>
  );
}

interface SegmentedProps<T extends string> {
  label?: string;
  value: T;
  options: readonly T[];
  labels?: Partial<Record<T, ReactNode>>;
  disabled?: boolean;
  onChange: (v: T) => void;
  testId?: string;
}

export function Segmented<T extends string>({ label, value, options, labels, disabled, onChange, testId }: SegmentedProps<T>) {
  const id = useId();
  return (
    <div className={`field${disabled ? ' disabled' : ''}`}>
      {label && (
        <span className="label" id={id}>
          {label}
        </span>
      )}
      <div className="segmented" role="group" aria-labelledby={label ? id : undefined} data-testid={testId}>
        {options.map((o) => (
          <button key={o} type="button" aria-pressed={o === value} disabled={disabled} onClick={() => onChange(o)}>
            {labels?.[o] ?? o}
          </button>
        ))}
      </div>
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
    <div className={`field${disabled ? ' disabled' : ''}`}>
      <label htmlFor={id} className="label">
        {label}
      </label>
      <div className="select-wrap">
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
        <Icon name="down" size={14} className="select-chev" />
      </div>
    </div>
  );
}
