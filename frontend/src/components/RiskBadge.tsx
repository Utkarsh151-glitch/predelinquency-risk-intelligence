export type RiskBand = "HIGH" | "MEDIUM" | "LOW";

export function RiskBadge({ band }: { band: RiskBand }) {
  return <span className={`risk risk-${band.toLowerCase()}`}>{band}</span>;
}
