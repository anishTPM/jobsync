// Fork: per-column filters for the My Jobs list (the bar above the table).
// Kept in the URL under f_* keys so they survive opening a job and coming back.

export const MATCH_BUCKETS = [
  { value: "high", label: "High (70%+)" },
  { value: "medium", label: "Medium (40–69%)" },
  { value: "low", label: "Low (under 40%)" },
  { value: "none", label: "Not scored" },
] as const;

export type MatchBucket = (typeof MATCH_BUCKETS)[number]["value"];

/** What the filter bar edits. Dates are local calendar days, YYYY-MM-DD. */
export type JobColumnFilters = {
  appliedFrom: string;
  appliedTo: string;
  title: string;
  companies: string[];
  locations: string[];
  statuses: string[];
  match: MatchBucket[];
  sources: string[];
};

/** What the server receives: the day range already turned into instants. */
export type JobColumnQuery = Omit<JobColumnFilters, "appliedFrom" | "appliedTo"> & {
  appliedFromIso?: string; // inclusive, local midnight of the From day
  appliedToIso?: string; // exclusive, local midnight after the To day
};

export const EMPTY_COLUMN_FILTERS: JobColumnFilters = {
  appliedFrom: "",
  appliedTo: "",
  title: "",
  companies: [],
  locations: [],
  statuses: [],
  match: [],
  sources: [],
};

const PARAM = {
  appliedFrom: "f_from",
  appliedTo: "f_to",
  title: "f_title",
  companies: "f_company",
  locations: "f_location",
  statuses: "f_status",
  match: "f_match",
  sources: "f_source",
} as const;

const LIST_KEYS = ["companies", "locations", "statuses", "match", "sources"] as const;
const MAX_VALUES = 200;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const BUCKETS: string[] = MATCH_BUCKETS.map((b) => b.value);

const cleanList = (v: unknown): string[] =>
  Array.isArray(v)
    ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()))].slice(0, MAX_VALUES)
    : [];

export function normalizeColumnFilters(input?: Partial<JobColumnFilters> | null): JobColumnFilters {
  const day = (v: unknown) => (typeof v === "string" && DAY.test(v) ? v : "");
  let appliedFrom = day(input?.appliedFrom);
  let appliedTo = day(input?.appliedTo);
  if (appliedFrom && appliedTo && appliedFrom > appliedTo) [appliedFrom, appliedTo] = [appliedTo, appliedFrom];
  return {
    appliedFrom,
    appliedTo,
    title: typeof input?.title === "string" ? input.title.slice(0, 200) : "",
    companies: cleanList(input?.companies),
    locations: cleanList(input?.locations),
    statuses: cleanList(input?.statuses),
    match: cleanList(input?.match).filter((m) => BUCKETS.includes(m)) as MatchBucket[],
    sources: cleanList(input?.sources),
  };
}

// Values are lowercase slugs that may hold commas, so lists are repeated keys.
export function parseColumnFilters(params: URLSearchParams): JobColumnFilters {
  return normalizeColumnFilters({
    appliedFrom: params.get(PARAM.appliedFrom) ?? "",
    appliedTo: params.get(PARAM.appliedTo) ?? "",
    title: params.get(PARAM.title) ?? "",
    companies: params.getAll(PARAM.companies),
    locations: params.getAll(PARAM.locations),
    statuses: params.getAll(PARAM.statuses),
    match: params.getAll(PARAM.match) as MatchBucket[],
    sources: params.getAll(PARAM.sources),
  });
}

export function writeColumnFilters(params: URLSearchParams, filters: JobColumnFilters): URLSearchParams {
  const next = new URLSearchParams(params);
  const f = normalizeColumnFilters(filters);
  for (const key of ["appliedFrom", "appliedTo", "title"] as const) {
    const value = key === "title" ? f.title.trim() : f[key];
    if (value) next.set(PARAM[key], value);
    else next.delete(PARAM[key]);
  }
  for (const key of LIST_KEYS) {
    next.delete(PARAM[key]);
    for (const v of f[key]) next.append(PARAM[key], v);
  }
  return next;
}

export const countColumnFilters = (f: JobColumnFilters) =>
  Number(!!(f.appliedFrom || f.appliedTo)) +
  Number(!!f.title.trim()) +
  LIST_KEYS.reduce((n, k) => n + Number(f[k].length > 0), 0);

export const hasColumnFilters = (f: JobColumnFilters) => countColumnFilters(f) > 0;

/** Local calendar day "YYYY-MM-DD" -> that day's local midnight. */
export function dayStart(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function toDayString(date: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

/** Runs in the browser, so the day range follows the user's own time zone. */
export function toColumnQuery(f: JobColumnFilters): JobColumnQuery | undefined {
  if (!hasColumnFilters(f)) return undefined;
  const { appliedFrom, appliedTo, ...rest } = f;
  const to = appliedTo ? dayStart(appliedTo) : null;
  if (to) to.setDate(to.getDate() + 1);
  return {
    ...rest,
    title: rest.title.trim(),
    appliedFromIso: appliedFrom ? dayStart(appliedFrom).toISOString() : undefined,
    appliedToIso: to ? to.toISOString() : undefined,
  };
}
