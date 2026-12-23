export type Band = "LOW" | "MEDIUM" | "HIGH";
export const BANDS: Band[] = ["LOW", "MEDIUM", "HIGH"];

export interface Cutoffs {
  medium: number;
  high: number;
}

/** The same rule as risk_level() in app/config.py: a probability exactly on a cut-off belongs to the higher band. */
export const bandOf = (probability: number, { medium, high }: Cutoffs): Band =>
  probability >= high ? "HIGH" : probability >= medium ? "MEDIUM" : "LOW";
