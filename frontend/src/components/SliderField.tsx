import { useId, useState } from "react";

interface Props {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  digits: number;
  onChange: (value: number) => void;
}

/** A slider and a number box for the same value. Typing is applied once it is a number inside the range. */
export function SliderField({ label, value, min, max, step, digits, onChange }: Props) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const type = (text: string) => {
    setDraft(text);
    const typed = Number(text);
    if (text.trim() !== "" && typed >= min && typed <= max) onChange(Number(typed.toFixed(digits)));
  };
  return (
    <div className="slider">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="num"
        type="number"
        min={min}
        max={max}
        step={step}
        value={draft ?? value.toFixed(digits)}
        onChange={(event) => type(event.target.value)}
        onBlur={() => setDraft(null)}
      />
      <input
        type="range"
        aria-label={`${label}, slider`}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => {
          setDraft(null);
          onChange(Number(event.target.value));
        }}
      />
      <span className="note num slider-limits" aria-hidden="true">
        <span>{min.toFixed(digits)}</span>
        <span>{max.toFixed(digits)}</span>
      </span>
    </div>
  );
}
