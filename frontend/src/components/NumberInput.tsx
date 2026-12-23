import { useState } from "react";

interface Props {
  id: string;
  /** null leaves the box empty. */
  value: number | null;
  min: number;
  max: number;
  step: number;
  digits: number;
  onChange: (value: number) => void;
}

/** A number box. Typing is applied once it is a number inside the range; leaving the box shows the applied value again. */
export function NumberInput({ id, value, min, max, step, digits, onChange }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const type = (text: string) => {
    setDraft(text);
    const typed = Number(text);
    if (text.trim() !== "" && typed >= min && typed <= max) onChange(Number(typed.toFixed(digits)));
  };
  return (
    <input
      id={id}
      className="num"
      type="number"
      min={min}
      max={max}
      step={step}
      value={draft ?? value?.toFixed(digits) ?? ""}
      onChange={(event) => type(event.target.value)}
      onBlur={() => setDraft(null)}
    />
  );
}
