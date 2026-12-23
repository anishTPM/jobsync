export type JobStatsRange = 7 | 30;

export type JobStatsFunnelStage = { key: string; label: string; count: number };

export type JobStatsAutomation = {
  id: string;
  name: string;
  jobBoard: string;
  runs: number;
  failedRuns: number;
  scanned: number;
  fresh: number;
  belowThreshold: number;
  saved: number;
  applied: number;
};

export type JobStatsSummary = {
  rangeDays: JobStatsRange;
  totals: {
    runs: number;
    failedRuns: number;
    scanned: number;
    previousScanned: number;
    // Scanned minus what was already saved. "new" is a reserved word.
    fresh: number;
    scored: number;
    belowThreshold: number;
    saved: number;
    previousSaved: number;
    savedByAutomation: number;
    savedByYou: number;
    savedByAgent: number;
    applied: number;
    previousApplied: number;
    // Jobs the AI scored; null when none were.
    averageMatch: number | null;
  };
  funnel: JobStatsFunnelStage[];
  // Oldest first; one entry per calendar day in the viewer's timezone.
  days: { date: string; saved: number; applied: number }[];
  sources: { label: string; saved: number }[];
  automations: JobStatsAutomation[];
  companies: { label: string; saved: number }[];
  outcomes: { interviews: number; offers: number; rejections: number };
  review: {
    // Every unreviewed job, whenever it was found.
    waitingNow: number;
    // Jobs found in the range, by what was decided about them.
    waiting: number;
    accepted: number;
    dismissed: number;
  };
};
