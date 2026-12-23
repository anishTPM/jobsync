"use client";

import { useEffect, useState } from "react";
import { startOfDay, subDays } from "date-fns";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { getJobStats } from "@/actions/jobStats.actions";
import type { JobStatsRange, JobStatsSummary } from "@/models/jobStats.model";
import JobStatsCards from "./JobStatsCards";
import JobFunnel from "./JobFunnel";
import DailyJobsChart from "./DailyJobsChart";
import AutomationStatsTable from "./AutomationStatsTable";
import RankedBars from "./RankedBars";
import ProgressCard from "./ProgressCard";

const RANGES: JobStatsRange[] = [7, 30];

const isEmpty = ({ totals, outcomes }: JobStatsSummary) =>
  totals.runs + totals.saved + totals.applied === 0 &&
  outcomes.interviews + outcomes.offers + outcomes.rejections === 0;

export default function JobStatsContainer() {
  const [range, setRange] = useState<JobStatsRange>(7);
  const [summary, setSummary] = useState<JobStatsSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);

  const [prevRange, setPrevRange] = useState(range);
  if (range !== prevRange) {
    setPrevRange(range);
    setLoading(true);
  }

  useEffect(() => {
    let cancelled = false;
    // Local midnight of the oldest day: only the browser knows its calendar.
    const since = startOfDay(subDays(new Date(), range - 1));
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    getJobStats({ rangeDays: range, since, timeZone })
      .then((res) => {
        if (cancelled) return;
        setFailed(!res.success);
        if (res.success) setSummary(res.data);
      })
      // A thrown action (server restart, dropped network) must not spin forever.
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [range]);

  return (
    <div className="@container/job-stats flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-semibold">Job Stats</h2>
          <p className="text-sm text-muted-foreground">
            What your automations scanned, what was saved and what you applied
            to.
          </p>
        </div>
        <div
          role="group"
          aria-label="Date range"
          className="flex gap-0.5 rounded-md bg-muted p-1"
        >
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={range === r}
              onClick={() => setRange(r)}
              className={cn(
                "h-8 rounded px-3 text-[13px]",
                range === r
                  ? "bg-background font-medium shadow-sm"
                  : "text-muted-foreground",
              )}
            >
              {`${r} days`}
            </button>
          ))}
        </div>
      </div>

      {loading && !summary && (
        <div className="flex justify-center py-16">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      )}
      {failed && (
        <p className="text-sm text-muted-foreground">
          Couldn&apos;t load job stats.
        </p>
      )}

      {summary && !failed && (
        <div className={cn("flex flex-col gap-5", loading && "opacity-60")}>
          {isEmpty(summary) ? (
            <div className="rounded-lg border px-5 py-10 text-center text-sm text-muted-foreground">
              {`No job activity in the last ${summary.rangeDays} days.`}
            </div>
          ) : (
            <>
              <JobStatsCards
                totals={summary.totals}
                rangeDays={summary.rangeDays}
              />
              <DailyJobsChart days={summary.days} />
              <div className="grid grid-cols-1 gap-4 @3xl/job-stats:grid-cols-2">
                <JobFunnel funnel={summary.funnel} />
                <ProgressCard
                  outcomes={summary.outcomes}
                  review={summary.review}
                />
                <RankedBars
                  title="Saved by source"
                  rows={summary.sources}
                  emptyText="No jobs saved in this period."
                />
                <RankedBars
                  title="Top companies"
                  rows={summary.companies}
                  emptyText="No jobs saved in this period."
                />
              </div>
              {summary.automations.length > 0 && (
                <AutomationStatsTable automations={summary.automations} />
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
