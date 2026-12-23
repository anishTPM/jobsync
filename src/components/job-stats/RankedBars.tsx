import { formatNumber } from "./format";

export default function RankedBars({
  title,
  rows,
  emptyText,
}: {
  title: string;
  rows: { label: string; saved: number }[];
  emptyText: string;
}) {
  const max = Math.max(1, ...rows.map((row) => row.saved));
  return (
    <section className="overflow-hidden rounded-lg border">
      <div className="flex items-center justify-between border-b px-5 py-3.5">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        <span className="text-xs text-muted-foreground">Jobs saved</span>
      </div>
      <div className="py-1.5">
        {rows.length === 0 && (
          <p className="px-5 py-2 text-[13px] text-muted-foreground">
            {emptyText}
          </p>
        )}
        {rows.map((row) => (
          <div
            key={row.label}
            className="flex items-center gap-2.5 px-5 py-2 text-[13px]"
          >
            <span className="w-[130px] shrink-0 truncate" title={row.label}>
              {row.label}
            </span>
            <span className="block h-1.5 grow overflow-hidden rounded-full bg-muted">
              <span
                className="block h-1.5 bg-teal-500"
                style={{ width: `${(row.saved / max) * 100}%` }}
              />
            </span>
            <span className="w-[52px] text-right font-medium tabular-nums">
              {formatNumber(row.saved)}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
