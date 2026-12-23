"use server";

import db from "@/lib/db";
import { requireUser } from "./shared";
import { handleError } from "@/lib/utils";
import { UNANALYZED_MATCH_FILTER } from "@/lib/ai/jobMatch/matchResult";
import { summarizeJobStats } from "@/lib/jobStats/summarize";
import type { JobStatsRange, JobStatsSummary } from "@/models/jobStats.model";

const DAY_MS = 24 * 60 * 60 * 1000;

const COUNTED_STAGE_STATUSES = [
  "interview",
  "offer",
  "offer-accepted",
  "offer-declined",
  "rejected",
];

function validTimeZone(timeZone: string): string {
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone });
    return timeZone;
  } catch {
    return "UTC";
  }
}

// since is the viewer's local midnight rangeDays - 1 days ago, computed on the
// client because only the client knows its calendar.
export async function getJobStats(input: {
  rangeDays: JobStatsRange;
  since: Date;
  timeZone: string;
}): Promise<
  | { success: true; data: JobStatsSummary }
  | { success: false; message: string }
> {
  try {
    const user = await requireUser();
    if (input.rangeDays !== 7 && input.rangeDays !== 30) {
      return { success: false, message: "Invalid range" };
    }
    const requestedSince = new Date(input.since).getTime();
    if (Number.isNaN(requestedSince)) {
      return { success: false, message: "Invalid start date" };
    }
    const now = new Date();
    // A day of slack covers the viewer's offset from UTC.
    const earliest = now.getTime() - (input.rangeDays + 1) * DAY_MS;
    const since = new Date(Math.max(requestedSince, earliest));
    const previousSince = new Date(since.getTime() - input.rangeDays * DAY_MS);
    // End of the viewer's today: applied dates can be later than now.
    const until = new Date(since.getTime() + input.rangeDays * DAY_MS);

    const userId = user.id;
    const current = { gte: since, lt: until };
    const previous = { gte: previousSince, lt: since };

    const [
      runs,
      savedJobs,
      appliedJobs,
      stages,
      automations,
      previousRuns,
      previousUnlinkedJobs,
      previousApplied,
      match,
      waitingNow,
    ] = await Promise.all([
      db.automationRun.findMany({
        where: { automation: { userId }, startedAt: current },
        select: {
          automationId: true,
          startedAt: true,
          status: true,
          jobsSearched: true,
          jobsDeduplicated: true,
          jobsProcessed: true,
          jobsMatched: true,
          jobsSaved: true,
          funnelStats: true,
        },
      }),
      db.job.findMany({
        where: { userId, createdAt: current },
        select: {
          createdAt: true,
          automationId: true,
          discoveryStatus: true,
          createdVia: true,
          applied: true,
          JobSource: { select: { label: true } },
          Company: { select: { label: true } },
        },
      }),
      db.job.findMany({
        where: { userId, applied: true, appliedDate: current },
        select: { appliedDate: true, automationId: true },
      }),
      db.jobStage.findMany({
        where: {
          Job: { userId },
          occurredAt: current,
          StageType: { Status: { value: { in: COUNTED_STAGE_STATUSES } } },
        },
        select: {
          jobId: true,
          StageType: { select: { Status: { select: { value: true } } } },
        },
      }),
      db.automation.findMany({
        where: { userId },
        select: { id: true, name: true, jobBoard: true },
      }),
      db.automationRun.aggregate({
        where: { automation: { userId }, startedAt: previous },
        _sum: { jobsSearched: true, jobsSaved: true },
      }),
      db.job.count({
        where: { userId, automationId: null, createdAt: previous },
      }),
      db.job.count({
        where: { userId, applied: true, appliedDate: previous },
      }),
      // An unanalyzed job's matchScore is a keyword rank, not a match percent.
      db.job.aggregate({
        where: {
          userId,
          createdAt: current,
          matchScore: { not: null },
          OR: [{ matchData: null }, { NOT: UNANALYZED_MATCH_FILTER }],
        },
        _avg: { matchScore: true },
      }),
      db.job.count({
        where: {
          userId,
          automationId: { not: null },
          discoveryStatus: "new",
          applied: false,
        },
      }),
    ]);

    const averageMatch = match._avg.matchScore;
    return {
      success: true,
      data: summarizeJobStats(
        {
          runs,
          savedJobs: savedJobs.map(({ JobSource, Company, ...job }) => ({
            ...job,
            source: JobSource?.label ?? null,
            company: Company.label,
          })),
          appliedJobs: appliedJobs.flatMap(({ appliedDate, automationId }) =>
            appliedDate ? [{ appliedDate, automationId }] : [],
          ),
          stages: stages.map((stage) => ({
            jobId: stage.jobId,
            status: stage.StageType.Status.value,
          })),
          automations,
          previous: {
            scanned: previousRuns._sum.jobsSearched ?? 0,
            saved: (previousRuns._sum.jobsSaved ?? 0) + previousUnlinkedJobs,
            applied: previousApplied,
          },
          averageMatch: averageMatch === null ? null : Math.round(averageMatch),
          waitingNow,
        },
        {
          rangeDays: input.rangeDays,
          since,
          timeZone: validTimeZone(input.timeZone),
        },
      ),
    };
  } catch (error) {
    // handleError types success as boolean; re-wrap to keep the union narrow.
    const { message } = handleError(error, "Failed to load job stats.");
    return { success: false, message };
  }
}
