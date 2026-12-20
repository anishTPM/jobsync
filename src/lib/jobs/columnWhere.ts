import { UNANALYZED_MATCH_FILTER } from "@/lib/ai/jobMatch/matchResult";
import { MATCH_BUCKETS, type JobColumnQuery } from "@/lib/jobs/columnFilters";

// Fork: AND conditions for the per-column filter bar. Input comes from the
// client, so every part is re-checked here.
const MATCH_VALUES: string[] = MATCH_BUCKETS.map((b) => b.value);
const strList = (v: unknown) =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string" && x !== "").slice(0, 200)
    : [];
const instant = (v: unknown) => {
  if (typeof v !== "string") return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

export const buildColumnConditions = (columns?: JobColumnQuery) => {
  const and: Record<string, any>[] = [];
  if (!columns) return and;

  const from = instant(columns.appliedFromIso);
  const to = instant(columns.appliedToIso);
  if (from || to) {
    and.push({
      appliedDate: { ...(from && { gte: from }), ...(to && { lt: to }) },
    });
  }

  const title = typeof columns.title === "string" ? columns.title.trim().slice(0, 200) : "";
  if (title) {
    and.push({ JobTitle: { label: { contains: title, mode: "insensitive" } } });
  }

  const companies = strList(columns.companies);
  if (companies.length) and.push({ Company: { value: { in: companies } } });
  const locations = strList(columns.locations);
  if (locations.length) and.push({ Location: { value: { in: locations } } });
  const sources = strList(columns.sources);
  if (sources.length) and.push({ JobSource: { value: { in: sources } } });
  const statuses = strList(columns.statuses);
  if (statuses.length) and.push({ Status: { value: { in: statuses } } });

  // Same rule as the Match column and its sort: a hidden pre-rank is not a
  // score, so those jobs count as "Not scored".
  const match = strList(columns.match).filter((m) => MATCH_VALUES.includes(m));
  if (match.length && match.length < MATCH_VALUES.length) {
    const scored = { OR: [{ matchData: null }, { NOT: UNANALYZED_MATCH_FILTER }] };
    const or: Record<string, any>[] = [];
    if (match.includes("high")) or.push({ AND: [scored, { matchScore: { gte: 70 } }] });
    if (match.includes("medium")) or.push({ AND: [scored, { matchScore: { gte: 40, lt: 70 } }] });
    if (match.includes("low")) or.push({ AND: [scored, { matchScore: { lt: 40 } }] });
    if (match.includes("none")) or.push({ OR: [{ matchScore: null }, UNANALYZED_MATCH_FILTER] });
    and.push({ OR: or });
  }
  return and;
};
