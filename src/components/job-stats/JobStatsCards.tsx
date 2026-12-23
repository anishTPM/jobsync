import { cn } from "@/lib/utils";
import { formatChange } from "@/components/ai-usage/format";
import type { JobStatsSummary } from "@/models/jobStats.model";
import { formatNumber, formatShare, plural } from "./format";

function StatCard({
  label,
  value,
  children,
}: {
  label: string;
  value: number;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border px-5 py-4">
      <div className="text-[13px] font-medium text-muted-foreground">
        {label}
      </div>
      <div className="text-[26px] font-semibold tracking-tight">
        {formatNumber(value)}
      </div>
      {children}
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <div className="text-xs text-muted-foreground">{children}</div>;
}

function Change({
  value,
  previous,
  rangeDays,
}: {
  value: number;
  previous: number;
  rangeDays: number;
}) {
  const change = formatChange(value, previous);
  if (!change) return null;
  return (
    <div
      className={cn(
        "text-xs",
        change.up
          ? "text-green-700 dark:text-green-400"
          : "text-muted-foreground",
      )}
    >
      {`${change.text} vs previous ${rangeDays} days`}
    </div>
  );
}

export default function JobStatsCards({
  totals: t,
  rangeDays,
}: Pick<JobStatsSummary, "totals" | "rangeDays">) {
  const added = [
    `${formatNumber(t.savedByAutomation)} by automations`,
    `${formatNumber(t.savedByYou)} by you`,
    ...(t.savedByAgent > 0
      ? [`${formatNumber(t.savedByAgent)} by chat or API`]
      : []),
  ].join(" · ");

  return (
    <div className="grid grid-cols-1 gap-4 @xl/job-stats:grid-cols-2 @3xl/job-stats:grid-cols-4">
      <StatCard label="Jobs scanned" value={t.scanned}>
        <Change
          value={t.scanned}
          previous={t.previousScanned}
          rangeDays={rangeDays}
        />
        <Note>{`${formatNumber(t.fresh)} new · the rest were repeats or already in your list`}</Note>
        <Note>
          {t.failedRuns > 0
            ? `${plural(t.runs, "run")}, ${formatNumber(t.failedRuns)} failed`
            : plural(t.runs, "run")}
        </Note>
      </StatCard>
      <StatCard label="Below threshold" value={t.belowThreshold}>
        <Note>
          {`${formatShare(t.belowThreshold, t.scored)} of ${plural(t.scored, "job")} scored by AI`}
        </Note>
        <Note>Not saved, so each run can score the same job again</Note>
      </StatCard>
      <StatCard label="Jobs saved" value={t.saved}>
        <Change
          value={t.saved}
          previous={t.previousSaved}
          rangeDays={rangeDays}
        />
        <Note>{added}</Note>
        {t.averageMatch !== null && (
          <Note>{`Average AI match ${t.averageMatch}%`}</Note>
        )}
      </StatCard>
      <StatCard label="Applied" value={t.applied}>
        <Change
          value={t.applied}
          previous={t.previousApplied}
          rangeDays={rangeDays}
        />
        <Note>By applied date</Note>
      </StatCard>
    </div>
  );
}
