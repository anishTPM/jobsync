import type { JobStatsSummary } from "@/models/jobStats.model";
import { formatNumber, formatShare } from "./format";

export default function JobFunnel({ funnel }: Pick<JobStatsSummary, "funnel">) {
  const max = Math.max(1, ...funnel.map((stage) => stage.count));
  return (
    <section className="overflow-hidden rounded-lg border">
      <div className="flex items-center justify-between border-b px-5 py-3.5">
        <h2 className="text-[15px] font-semibold">Automation funnel</h2>
        <span className="text-xs text-muted-foreground">
          Jobs · Kept from last step
        </span>
      </div>
      <div className="py-1.5">
        {funnel.map((stage, i) => (
          <div
            key={stage.key}
            className="flex items-center gap-2.5 px-5 py-2 text-[13px]"
          >
            <span className="w-[110px] shrink-0">{stage.label}</span>
            <span className="block h-1.5 grow overflow-hidden rounded-full bg-muted">
              <span
                className="block h-1.5 bg-blue-500"
                style={{ width: `${(stage.count / max) * 100}%` }}
              />
            </span>
            <span className="w-[60px] text-right font-medium tabular-nums">
              {formatNumber(stage.count)}
            </span>
            <span className="w-11 text-right tabular-nums text-muted-foreground">
              {i === 0 ? "" : formatShare(stage.count, funnel[i - 1].count)}
            </span>
          </div>
        ))}
      </div>
      <p className="border-t px-5 py-3 text-xs text-muted-foreground">
        Applied counts jobs found in this period. Saved can pass Above
        threshold when an automation also keeps jobs the AI didn&apos;t score.
      </p>
    </section>
  );
}
