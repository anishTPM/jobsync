import { dayKey, rangeDayKeys } from "@/lib/aiUsage/summarize";
import type {
  JobStatsAutomation,
  JobStatsFunnelStage,
  JobStatsRange,
  JobStatsSummary,
} from "@/models/jobStats.model";

export type RunRecord = {
  automationId: string;
  startedAt: Date;
  status: string;
  jobsSearched: number;
  jobsDeduplicated: number;
  jobsProcessed: number;
  jobsMatched: number;
  jobsSaved: number;
  funnelStats: string | null;
};

export type SavedJobRecord = {
  createdAt: Date;
  automationId: string | null;
  discoveryStatus: string | null;
  createdVia: string | null;
  applied: boolean;
  source: string | null;
  company: string;
};

export type AppliedJobRecord = { appliedDate: Date; automationId: string | null };

export type StageRecord = { jobId: string; status: string };

export type AutomationRecord = { id: string; name: string; jobBoard: string };

export type JobStatsInput = {
  runs: RunRecord[];
  savedJobs: SavedJobRecord[];
  appliedJobs: AppliedJobRecord[];
  stages: StageRecord[];
  automations: AutomationRecord[];
  previous: { scanned: number; saved: number; applied: number };
  averageMatch: number | null;
  waitingNow: number;
};

const TOP_COMPANIES = 5;
const NO_SOURCE_LABEL = "No source";
const FAILED_RUN_STATUSES = ["failed", "blocked", "rate_limited"];
const OFFER_STATUSES = ["offer", "offer-accepted", "offer-declined"];

const sumOf = <T>(rows: T[], pick: (row: T) => number) =>
  rows.reduce((total, row) => total + pick(row), 0);

const belowThresholdOf = (run: RunRecord) =>
  Math.max(0, run.jobsProcessed - run.jobsMatched);

const isFailedRun = (run: RunRecord) => FAILED_RUN_STATUSES.includes(run.status);

const isDiscovered = (job: SavedJobRecord) =>
  job.automationId !== null || job.discoveryStatus !== null;

// The run stores its relevance-floor count only inside this JSON. Every scored
// job was relevant, so that is the least it can be when the JSON is missing.
export function relevantOf(run: RunRecord): number {
  if (!run.funnelStats) return run.jobsProcessed;
  try {
    const stages: unknown = JSON.parse(run.funnelStats);
    if (!Array.isArray(stages)) return run.jobsProcessed;
    const floor = stages.find((stage) => stage?.key === "floor")?.count;
    return typeof floor === "number" ? floor : run.jobsProcessed;
  } catch {
    return run.jobsProcessed;
  }
}

// Labels that differ only in case ("greenhouse" the board, "Greenhouse" the
// saved source) are one row; the first spelling seen wins.
function tally(entries: { label: string; saved: number }[]) {
  const totals = new Map<string, { label: string; saved: number }>();
  for (const { label, saved } of entries) {
    if (saved === 0) continue;
    const key = label.trim().toLowerCase();
    const row = totals.get(key);
    if (row) row.saved += saved;
    else totals.set(key, { label: label.trim(), saved });
  }
  return [...totals.values()].sort(
    (a, b) => b.saved - a.saved || a.label.localeCompare(b.label),
  );
}

const capitalize = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

function summarizeAutomations(input: JobStatsInput): JobStatsAutomation[] {
  return input.automations
    .map((automation) => {
      const runs = input.runs.filter((r) => r.automationId === automation.id);
      return {
        ...automation,
        runs: runs.length,
        failedRuns: runs.filter(isFailedRun).length,
        scanned: sumOf(runs, (r) => r.jobsSearched),
        fresh: sumOf(runs, (r) => r.jobsDeduplicated),
        belowThreshold: sumOf(runs, belowThresholdOf),
        saved: sumOf(runs, (r) => r.jobsSaved),
        applied: input.appliedJobs.filter(
          (job) => job.automationId === automation.id,
        ).length,
      };
    })
    .filter((a) => a.runs > 0 || a.applied > 0)
    .sort(
      (a, b) =>
        b.saved - a.saved ||
        b.scanned - a.scanned ||
        a.name.localeCompare(b.name),
    );
}

function buildFunnel(
  input: JobStatsInput,
  savedByAutomation: number,
): JobStatsFunnelStage[] {
  const { runs } = input;
  return [
    { key: "scanned", label: "Scanned", count: sumOf(runs, (r) => r.jobsSearched) },
    { key: "fresh", label: "New", count: sumOf(runs, (r) => r.jobsDeduplicated) },
    { key: "relevant", label: "Relevant", count: sumOf(runs, relevantOf) },
    { key: "scored", label: "Scored by AI", count: sumOf(runs, (r) => r.jobsProcessed) },
    { key: "strong", label: "Above threshold", count: sumOf(runs, (r) => r.jobsMatched) },
    { key: "saved", label: "Saved", count: savedByAutomation },
    {
      key: "applied",
      label: "Applied",
      count: input.savedJobs.filter((job) => isDiscovered(job) && job.applied)
        .length,
    },
  ];
}

function buildDays(
  input: JobStatsInput,
  unlinkedJobs: SavedJobRecord[],
  opts: { since: Date; rangeDays: number; timeZone: string },
) {
  const days = rangeDayKeys(opts.since, opts.rangeDays, opts.timeZone).map(
    (date) => ({ date, saved: 0, applied: 0 }),
  );
  const byDate = new Map(days.map((day) => [day.date, day]));
  const dayOf = (date: Date) => byDate.get(dayKey(date, opts.timeZone));

  for (const run of input.runs) {
    const day = dayOf(run.startedAt);
    if (day) day.saved += run.jobsSaved;
  }
  for (const job of unlinkedJobs) {
    const day = dayOf(job.createdAt);
    if (day) day.saved += 1;
  }
  for (const job of input.appliedJobs) {
    const day = dayOf(job.appliedDate);
    if (day) day.applied += 1;
  }
  return days;
}

const jobsReaching = (stages: StageRecord[], statuses: string[]) =>
  new Set(
    stages.filter((s) => statuses.includes(s.status)).map((s) => s.jobId),
  ).size;

export function summarizeJobStats(
  input: JobStatsInput,
  opts: { rangeDays: JobStatsRange; since: Date; timeZone: string },
): JobStatsSummary {
  const { runs, savedJobs } = input;
  const boards = new Map(input.automations.map((a) => [a.id, a.jobBoard]));

  // Automation saves come from run history, not from Job rows: clearing
  // dismissed jobs must not shrink how many were saved that week. Jobs without
  // an automation have no run to count them, including those left behind by a
  // deleted automation, so they are counted from their rows.
  const unlinkedJobs = savedJobs.filter((job) => job.automationId === null);
  const orphaned = unlinkedJobs.filter(isDiscovered).length;
  const addedJobs = unlinkedJobs.filter((job) => !isDiscovered(job));
  const savedByAutomation = sumOf(runs, (r) => r.jobsSaved) + orphaned;
  const savedByAgent = addedJobs.filter((job) => job.createdVia).length;
  const discovered = savedJobs.filter(isDiscovered);

  return {
    rangeDays: opts.rangeDays,
    totals: {
      runs: runs.length,
      failedRuns: runs.filter(isFailedRun).length,
      scanned: sumOf(runs, (r) => r.jobsSearched),
      previousScanned: input.previous.scanned,
      fresh: sumOf(runs, (r) => r.jobsDeduplicated),
      scored: sumOf(runs, (r) => r.jobsProcessed),
      belowThreshold: sumOf(runs, belowThresholdOf),
      saved: savedByAutomation + addedJobs.length,
      previousSaved: input.previous.saved,
      savedByAutomation,
      savedByYou: addedJobs.length - savedByAgent,
      savedByAgent,
      applied: input.appliedJobs.length,
      previousApplied: input.previous.applied,
      averageMatch: input.averageMatch,
    },
    funnel: buildFunnel(input, savedByAutomation),
    days: buildDays(input, unlinkedJobs, opts),
    sources: tally([
      ...unlinkedJobs.map((job) => ({
        label: job.source ?? NO_SOURCE_LABEL,
        saved: 1,
      })),
      ...runs.map((run) => ({
        label: capitalize(boards.get(run.automationId) ?? NO_SOURCE_LABEL),
        saved: run.jobsSaved,
      })),
    ]),
    automations: summarizeAutomations(input),
    companies: tally(
      savedJobs.map((job) => ({ label: job.company, saved: 1 })),
    ).slice(0, TOP_COMPANIES),
    outcomes: {
      interviews: jobsReaching(input.stages, ["interview"]),
      offers: jobsReaching(input.stages, OFFER_STATUSES),
      rejections: jobsReaching(input.stages, ["rejected"]),
    },
    review: {
      waitingNow: input.waitingNow,
      waiting: discovered.filter(
        (job) => job.discoveryStatus === "new" && !job.applied,
      ).length,
      accepted: discovered.filter((job) => job.discoveryStatus === "accepted")
        .length,
      dismissed: discovered.filter((job) => job.discoveryStatus === "dismissed")
        .length,
    },
  };
}
