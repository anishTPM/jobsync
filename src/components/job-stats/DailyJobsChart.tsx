"use client";

import { useTheme } from "next-themes";
import { ResponsiveBar } from "@nivo/bar";
import { format, parseISO } from "date-fns";
import type { JobStatsSummary } from "@/models/jobStats.model";
import { formatNumber } from "./format";

const SERIES = [
  { key: "saved", label: "Saved", light: "#2563EB", dark: "#60A5FA" },
  { key: "applied", label: "Applied", light: "#16A34A", dark: "#4ADE80" },
] as const;

export default function DailyJobsChart({ days }: Pick<JobStatsSummary, "days">) {
  const { resolvedTheme } = useTheme();
  const theme = resolvedTheme === "light" ? "light" : "dark";
  // About five labels whatever the range, always ending on today.
  const step = Math.max(1, Math.round(days.length / 5));
  const tickValues = days
    .filter((_, i) => (days.length - 1 - i) % step === 0)
    .map((day) => day.date);
  const max = Math.max(0, ...days.flatMap((day) => [day.saved, day.applied]));
  const seriesOf = (id: string) => SERIES.find((s) => s.key === id) ?? SERIES[0];

  return (
    <section className="flex flex-col gap-4 rounded-lg border p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold">Saved and applied per day</h2>
        <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
          {SERIES.map((series) => (
            <span key={series.key} className="flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-sm"
                style={{ background: series[theme] }}
              />
              {series.label}
            </span>
          ))}
        </div>
      </div>
      <div className="h-[200px]">
        <ResponsiveBar
          data={days}
          keys={SERIES.map((series) => series.key)}
          indexBy="date"
          groupMode="grouped"
          margin={{ top: 8, right: 20, bottom: 28, left: 40 }}
          padding={0.25}
          colors={(bar) => seriesOf(String(bar.id))[theme]}
          enableLabel={false}
          enableGridY
          axisTop={null}
          axisRight={null}
          axisLeft={{
            tickSize: 0,
            tickPadding: 8,
            // Jobs are whole: a quiet week must not get a 0.5 tick.
            tickValues: Math.max(1, Math.min(4, max)),
            format: (v) => (Number.isInteger(v) ? formatNumber(Number(v)) : ""),
          }}
          axisBottom={{
            tickSize: 0,
            tickPadding: 8,
            tickValues,
            format: (v: string) => format(parseISO(v), "MMM d"),
          }}
          tooltipLabel={(bar) =>
            `${seriesOf(String(bar.id)).label} · ${format(parseISO(String(bar.indexValue)), "MMM d")}`
          }
          theme={{
            text: { fill: "#94A3B8" },
            grid: {
              line: { stroke: theme === "dark" ? "#1E293B" : "#E2E8F0" },
            },
            tooltip: { container: { background: "#1E293B", color: "#FFFFFF" } },
          }}
        />
      </div>
    </section>
  );
}
