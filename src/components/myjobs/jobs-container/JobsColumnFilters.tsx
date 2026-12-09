"use client";

// Fork: the per-column filter bar above the My Jobs table. Each control
// filters on its own; together they narrow the list (AND), on the server.
import { useEffect, useState } from "react";
import { format } from "date-fns";
import type { DateRange } from "react-day-picker";
import { CalendarDays, Search, X } from "lucide-react";
import { Button } from "../../ui/button";
import { Calendar } from "../../ui/calendar";
import { Input } from "../../ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { cn } from "@/lib/utils";
import {
  EMPTY_COLUMN_FILTERS,
  MATCH_BUCKETS,
  dayStart,
  hasColumnFilters,
  toDayString,
  type JobColumnFilters,
} from "@/lib/jobs/columnFilters";
import type { Company, JobLocation, JobSource, JobStatus } from "@/models/job.model";
import { MultiSelectFilter, type FilterOption } from "./MultiSelectFilter";

const toOptions = (items: { value: string; label: string }[]): FilterOption[] =>
  [...items]
    .map((i) => ({ value: i.value, label: i.label }))
    .sort((a, b) => a.label.localeCompare(b.label));

function AppliedRangeFilter({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const range: DateRange | undefined =
    from || to ? { from: from ? dayStart(from) : undefined, to: to ? dayStart(to) : undefined } : undefined;
  const fmt = (d: string) => format(dayStart(d), "d MMM yyyy");
  const text = from && to ? (from === to ? fmt(from) : `${fmt(from)} – ${fmt(to)}`) : from ? `From ${fmt(from)}` : to ? `Until ${fmt(to)}` : "";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label="Filter by applied date"
          className={cn("h-8 gap-1.5 font-normal", text && "border-primary/60 bg-primary/5")}
        >
          <CalendarDays className="h-3.5 w-3.5 opacity-60" />
          <span className="text-muted-foreground">Applied{text ? ":" : ""}</span>
          {text && <span className="truncate">{text}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="range"
          numberOfMonths={2}
          selected={range}
          defaultMonth={range?.from ?? new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1)}
          onSelect={(r) => onChange(r?.from ? toDayString(r.from) : "", r?.to ? toDayString(r.to) : "")}
        />
        <div className="flex items-center justify-between gap-2 border-t p-2 text-xs text-muted-foreground">
          <span>Pick a From day, then a To day. Jobs with no applied date are left out.</span>
          {(from || to) && (
            <Button type="button" variant="ghost" size="sm" className="h-7 shrink-0 text-xs" onClick={() => onChange("", "")}>
              Clear
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function TitleFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const [prev, setPrev] = useState(value);
  if (value !== prev) {
    // Cleared or changed from outside (Clear all, back button).
    setPrev(value);
    setDraft(value);
  }

  useEffect(() => {
    if (draft === value) return;
    const t = setTimeout(() => onChange(draft), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        aria-label="Filter by title"
        placeholder="Title contains…"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        className={cn("h-8 w-48 pl-7 text-sm", draft && "border-primary/60")}
      />
    </div>
  );
}

export function JobsColumnFilters({
  value,
  onChange,
  companies,
  locations,
  statuses,
  sources,
}: {
  value: JobColumnFilters;
  onChange: (next: JobColumnFilters) => void;
  companies: Company[];
  locations: JobLocation[];
  statuses: JobStatus[];
  sources: JobSource[];
}) {
  const set = <K extends keyof JobColumnFilters>(key: K, v: JobColumnFilters[K]) =>
    onChange({ ...value, [key]: v });

  return (
    <div className="flex flex-wrap items-center gap-2 px-6 pb-3" role="group" aria-label="Filter jobs by column">
      <AppliedRangeFilter
        from={value.appliedFrom}
        to={value.appliedTo}
        onChange={(appliedFrom, appliedTo) => onChange({ ...value, appliedFrom, appliedTo })}
      />
      <TitleFilter value={value.title} onChange={(v) => set("title", v)} />
      <MultiSelectFilter label="Company" options={toOptions(companies)} selected={value.companies} onChange={(v) => set("companies", v)} />
      <MultiSelectFilter label="Location" options={toOptions(locations)} selected={value.locations} onChange={(v) => set("locations", v)} />
      <MultiSelectFilter label="Status" options={statuses.map((s) => ({ value: s.value, label: s.label }))} selected={value.statuses} onChange={(v) => set("statuses", v)} searchable={false} />
      <MultiSelectFilter label="Match" options={MATCH_BUCKETS.map((b) => ({ value: b.value, label: b.label }))} selected={value.match} onChange={(v) => set("match", v as JobColumnFilters["match"])} searchable={false} />
      <MultiSelectFilter label="Source" options={toOptions(sources)} selected={value.sources} onChange={(v) => set("sources", v)} />
      {hasColumnFilters(value) && (
        <Button type="button" variant="ghost" size="sm" className="h-8 gap-1 text-xs" onClick={() => onChange(EMPTY_COLUMN_FILTERS)}>
          <X className="h-3.5 w-3.5" />
          Clear filters
        </Button>
      )}
    </div>
  );
}
