import { useId, type CSSProperties } from "react";
import { NumberInput } from "./NumberInput";

interface Props {
  label: string;
  /** null means there is no value yet: the box is empty and the slider rests in the middle. */
  value: number | null;
  min: number;
  max: number;
  step: number;
  digits: number;
  onChange: (value: number) => void;
  /** A value to mark on the slider, such as the one it started from. */
  mark?: number | null;
  /** Shown after the label, such as "was 0.46". */
  remark?: string;
}

/** A slider and a number box for the same value. */
export function SliderField({ label, value, min, max, step, digits, onChange, mark = null, remark }: Props) {
  const id = useId();
  const place = mark === null ? 0 : Math.min(Math.max((mark - min) / (max - min), 0), 1);
  return (
    <div className="slider">
      <label htmlFor={id}>
        {label}
        {remark && <span className="slider-remark"> ({remark})</span>}
      </label>
      <NumberInput id={id} value={value} min={min} max={max} step={step} digits={digits} onChange={onChange} />
      <span className="slider-track">
        <input
          type="range"
          aria-label={`${label}, slider`}
          aria-valuetext={value === null ? "missing" : undefined}
          min={min}
          max={max}
          step={step}
          value={value ?? (min + max) / 2}
          onChange={(event) => onChange(Number(event.target.value))}
        />
        {mark !== null && <span className="slider-mark" style={{ "--place": place } as CSSProperties} aria-hidden="true" />}
      </span>
      <span className="note num slider-limits" aria-hidden="true">
        <span>{min.toFixed(digits)}</span>
        <span>{max.toFixed(digits)}</span>
      </span>
    </div>
  );
}
