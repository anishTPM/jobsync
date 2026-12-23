"use client";

import { useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import type { JobStatsSummary } from "@/models/jobStats.model";
import { formatNumber } from "./format";

const NUM = "text-right tabular-nums";
const COLLAPSED_ROWS = 10;

export default function AutomationStatsTable({
  automations,
}: Pick<JobStatsSummary, "automations">) {
  const [showAll, setShowAll] = useState(false);
  const rows = showAll ? automations : automations.slice(0, COLLAPSED_ROWS);

  return (
    <section className="overflow-hidden rounded-lg border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3.5">
        <h2 className="text-[15px] font-semibold">By automation</h2>
        <span className="text-xs text-muted-foreground">
          Most jobs saved first
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-[13px]">
          <thead>
            <tr className="border-b text-xs text-muted-foreground [&>th]:px-2 [&>th]:py-2.5 [&>th]:font-medium">
              <th className="!pl-5 text-left">Automation</th>
              <th className={NUM}>Runs</th>
              <th className={NUM}>Failed</th>
              <th className={NUM}>Scanned</th>
              <th className={NUM}>New</th>
              <th className={NUM}>Below threshold</th>
              <th className={NUM}>Saved</th>
              <th className={cn("!pr-5", NUM)}>Applied</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr
                key={a.id}
                className="border-b last:border-b-0 [&>td]:px-2 [&>td]:py-2.5"
              >
                <td className="!pl-5">
                  <Link
                    href={`/dashboard/automations/${a.id}`}
                    className="font-medium hover:underline"
                  >
                    {a.name}
                  </Link>
                  <span className="ml-2 text-xs capitalize text-muted-foreground">
                    {a.jobBoard}
                  </span>
                </td>
                <td className={NUM}>{formatNumber(a.runs)}</td>
                <td
                  className={cn(
                    NUM,
                    a.failedRuns > 0
                      ? "text-red-700 dark:text-red-400"
                      : "text-muted-foreground",
                  )}
                >
                  {formatNumber(a.failedRuns)}
                </td>
                <td className={NUM}>{formatNumber(a.scanned)}</td>
                <td className={NUM}>{formatNumber(a.fresh)}</td>
                <td className={NUM}>{formatNumber(a.belowThreshold)}</td>
                <td className={cn("font-medium", NUM)}>
                  {formatNumber(a.saved)}
                </td>
                <td className={cn("!pr-5", NUM)}>{formatNumber(a.applied)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {automations.length > COLLAPSED_ROWS && (
        <button
          type="button"
          onClick={() => setShowAll((shown) => !shown)}
          className="w-full border-t px-5 py-3 text-left text-xs text-primary hover:underline"
        >
          {showAll ? "Show fewer" : `Show all ${automations.length} automations`}
        </button>
      )}
    </section>
  );
}
