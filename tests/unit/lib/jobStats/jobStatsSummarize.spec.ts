import {
  relevantOf,
  summarizeJobStats,
  type JobStatsInput,
  type RunRecord,
  type SavedJobRecord,
} from "@/lib/jobStats/summarize";

const opts = {
  rangeDays: 7 as const,
  since: new Date("2026-12-16T18:30:00Z"), // 17 Dec, midnight in Kolkata
  timeZone: "Asia/Kolkata",
};

const run = (over: Partial<RunRecord> = {}): RunRecord => ({
  automationId: "a1",
  startedAt: new Date("2026-12-20T06:00:00Z"),
  status: "completed",
  jobsSearched: 100,
  jobsDeduplicated: 40,
  jobsProcessed: 10,
  jobsMatched: 4,
  jobsSaved: 4,
  funnelStats: JSON.stringify([{ key: "floor", label: "Relevant", count: 15 }]),
  ...over,
});

const job = (over: Partial<SavedJobRecord> = {}): SavedJobRecord => ({
  createdAt: new Date("2026-12-20T06:00:00Z"),
  automationId: null,
  discoveryStatus: null,
  createdVia: null,
  applied: false,
  source: "LinkedIn",
  company: "Acme",
  ...over,
});

const input = (over: Partial<JobStatsInput> = {}): JobStatsInput => ({
  runs: [],
  savedJobs: [],
  appliedJobs: [],
  stages: [],
  automations: [
    { id: "a1", name: "PM roles", jobBoard: "greenhouse" },
    { id: "a2", name: "Fintech", jobBoard: "lever" },
  ],
  previous: { scanned: 0, saved: 0, applied: 0 },
  averageMatch: null,
  waitingNow: 0,
  ...over,
});

describe("summarizeJobStats", () => {
  it("returns zeros and a full set of days when nothing happened", () => {
    const res = summarizeJobStats(input(), opts);
    expect(res.totals).toMatchObject({ scanned: 0, saved: 0, applied: 0, averageMatch: null });
    expect(res.days).toHaveLength(7);
    expect(res.days[0].date).toBe("2026-12-17");
    expect(res.days.at(-1)!.date).toBe("2026-12-23");
    expect(res.automations).toEqual([]);
    expect(res.sources).toEqual([]);
  });

  it("adds up scanned, new and below-threshold jobs across runs", () => {
    const res = summarizeJobStats(
      input({ runs: [run(), run({ automationId: "a2", jobsProcessed: 5, jobsMatched: 5, jobsSaved: 5 })] }),
      opts,
    );
    expect(res.totals).toMatchObject({ runs: 2, scanned: 200, fresh: 80, scored: 15, belowThreshold: 6 });
  });

  it("counts an automation save once, though it has both a run and a job row", () => {
    const res = summarizeJobStats(
      input({
        runs: [run({ jobsSaved: 1 })],
        savedJobs: [job({ automationId: "a1", discoveryStatus: "new", source: "Greenhouse" })],
      }),
      opts,
    );
    expect(res.totals.saved).toBe(1);
    expect(res.sources).toEqual([{ label: "Greenhouse", saved: 1 }]);
  });

  it("splits saved jobs by who added them, keeping jobs of a deleted automation", () => {
    const res = summarizeJobStats(
      input({
        runs: [run({ jobsSaved: 4 })],
        savedJobs: [
          job(),
          job({ createdVia: "claude-desktop" }),
          job({ discoveryStatus: "accepted", source: "Ashby" }),
        ],
      }),
      opts,
    );
    expect(res.totals).toMatchObject({ saved: 7, savedByAutomation: 5, savedByYou: 1, savedByAgent: 1 });
  });

  it("merges a board and a source that differ only in case, and names a missing source", () => {
    const res = summarizeJobStats(
      input({ runs: [run({ jobsSaved: 2 })], savedJobs: [job({ source: "GREENHOUSE" }), job({ source: null })] }),
      opts,
    );
    expect(res.sources).toEqual([
      { label: "GREENHOUSE", saved: 3 },
      { label: "No source", saved: 1 },
    ]);
  });

  it("puts each event on the viewer's calendar day", () => {
    const lateEvening = new Date("2026-12-20T19:00:00Z"); // 21 Dec, 00:30 in Kolkata
    const res = summarizeJobStats(
      input({
        runs: [run({ startedAt: lateEvening, jobsSaved: 2 })],
        savedJobs: [job({ createdAt: lateEvening })],
        appliedJobs: [{ appliedDate: lateEvening, automationId: null }],
      }),
      opts,
    );
    expect(res.days.find((d) => d.date === "2026-12-21")).toMatchObject({ saved: 3, applied: 1 });
    expect(res.days.find((d) => d.date === "2026-12-20")).toMatchObject({ saved: 0, applied: 0 });
  });

  it("builds the funnel, counting only automation-found jobs as applied", () => {
    const res = summarizeJobStats(
      input({
        runs: [run()],
        savedJobs: [job({ automationId: "a1", discoveryStatus: "accepted", applied: true }), job({ applied: true })],
      }),
      opts,
    );
    expect(res.funnel.map((s) => [s.key, s.count])).toEqual([
      ["scanned", 100], ["fresh", 40], ["relevant", 15], ["scored", 10], ["strong", 4], ["saved", 4], ["applied", 1],
    ]);
  });

  it("lists active automations by jobs saved, with failed runs and applications", () => {
    const res = summarizeJobStats(
      input({
        runs: [
          run({ jobsSaved: 1 }),
          run({ status: "failed", jobsSearched: 0, jobsDeduplicated: 0, jobsProcessed: 0, jobsMatched: 0, jobsSaved: 0 }),
          run({ automationId: "a2", jobsSaved: 9 }),
        ],
        appliedJobs: [{ appliedDate: new Date("2026-12-19T06:00:00Z"), automationId: "a1" }],
      }),
      opts,
    );
    expect(res.automations.map((a) => a.id)).toEqual(["a2", "a1"]);
    expect(res.automations[1]).toMatchObject({ runs: 2, failedRuns: 1, scanned: 100, saved: 1, applied: 1 });
  });

  it("counts each job once per outcome, whichever interview rounds it had", () => {
    const res = summarizeJobStats(
      input({
        stages: [
          { jobId: "j1", status: "interview" },
          { jobId: "j1", status: "interview" },
          { jobId: "j1", status: "offer" },
          { jobId: "j1", status: "offer-accepted" },
          { jobId: "j2", status: "rejected" },
        ],
      }),
      opts,
    );
    expect(res.outcomes).toEqual({ interviews: 1, offers: 1, rejections: 1 });
  });

  it("does not leave an applied job waiting for review", () => {
    const found = { automationId: "a1", discoveryStatus: "new" };
    const res = summarizeJobStats(
      input({
        savedJobs: [
          job(found),
          job({ ...found, applied: true }),
          job({ ...found, discoveryStatus: "dismissed" }),
          job(),
        ],
        waitingNow: 12,
      }),
      opts,
    );
    expect(res.review).toEqual({ waitingNow: 12, waiting: 1, accepted: 0, dismissed: 1 });
  });

  it("keeps the five companies with the most saved jobs", () => {
    const names = ["A", "B", "C", "D", "E", "F", "F"];
    const res = summarizeJobStats(input({ savedJobs: names.map((company) => job({ company })) }), opts);
    expect(res.companies).toHaveLength(5);
    expect(res.companies[0]).toEqual({ label: "F", saved: 2 });
  });
});

describe("relevantOf", () => {
  it.each([null, "not json", "{}", "[null]", JSON.stringify([{ key: "fetched", count: 9 }])])(
    "falls back to the scored count for %s",
    (funnelStats) => {
      expect(relevantOf(run({ funnelStats, jobsProcessed: 7 }))).toBe(7);
    },
  );
});
