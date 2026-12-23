export const formatNumber = (n: number) => n.toLocaleString("en-US");

export const plural = (n: number, one: string, many = `${one}s`) =>
  `${formatNumber(n)} ${n === 1 ? one : many}`;

// Small shares stay visible instead of rounding to a misleading 0%.
export function formatShare(part: number, whole: number): string {
  if (whole === 0) return "—";
  const pct = (part / whole) * 100;
  if (pct > 0 && pct < 1) return "<1%";
  return `${Math.round(pct)}%`;
}
