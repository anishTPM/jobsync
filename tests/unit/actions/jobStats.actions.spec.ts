import { getJobStats } from "@/actions/jobStats.actions";
import prisma from "@/lib/db";
import { requireUser } from "@/actions/shared";

vi.mock("@/lib/db", () => ({
  default: {
    automationRun: { findMany: vi.fn(), aggregate: vi.fn() },
    job: { findMany: vi.fn(), count: vi.fn(), aggregate: vi.fn() },
    jobStage: { findMany: vi.fn() },
    automation: { findMany: vi.fn() },
  },
}));
vi.mock("@/actions/shared", () => ({ requireUser: vi.fn() }));

const db = prisma as any;
const since = new Date("2026-12-16T18:30:00Z");
const request = { rangeDays: 7 as const, since, timeZone: "Asia/Kolkata" };

describe("getJobStats", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-23T08:00:00Z"));
    (requireUser as any).mockResolvedValue({ id: "user-1" });
    for (const model of ["automationRun", "job", "jobStage", "automation"]) {
      db[model].findMany.mockResolvedValue([]);
    }
    db.automationRun.aggregate.mockResolvedValue({ _sum: { jobsSearched: 50, jobsSaved: 4 } });
    db.job.count.mockResolvedValue(3);
    db.job.aggregate.mockResolvedValue({ _avg: { matchScore: 81.6 } });
  });
  afterEach(() => vi.useRealTimers());

  it("scopes every query to the user", async () => {
    await getJobStats(request);
    const wheres = Object.values(db).flatMap((model: any) =>
      Object.values(model).flatMap((fn: any) => fn.mock.calls.map(([arg]: any) => arg.where)),
    );
    expect(wheres).toHaveLength(10);
    for (const where of wheres as any[]) {
      expect(where.userId ?? where.automation?.userId ?? where.Job?.userId).toBe("user-1");
    }
  });

  it("compares with the equally long period before", async () => {
    const res = await getJobStats(request);
    const previous = { gte: new Date("2026-12-09T18:30:00Z"), lt: since };
    expect(db.automationRun.aggregate.mock.calls[0][0].where.startedAt).toEqual(previous);
    expect(res.success && res.data.totals).toMatchObject({
      previousScanned: 50,
      previousSaved: 7,
      previousApplied: 3,
      averageMatch: 82,
    });
  });

  it("treats empty sums and averages as nothing yet", async () => {
    db.automationRun.aggregate.mockResolvedValue({ _sum: { jobsSearched: null, jobsSaved: null } });
    db.job.aggregate.mockResolvedValue({ _avg: { matchScore: null } });
    db.job.count.mockResolvedValue(0);
    const res = await getJobStats(request);
    expect(res.success && res.data.totals).toMatchObject({ previousScanned: 0, previousSaved: 0, averageMatch: null });
  });

  it("rejects a bad range or start date, and falls back to UTC for a bad timezone", async () => {
    expect((await getJobStats({ ...request, rangeDays: 90 as any })).success).toBe(false);
    expect((await getJobStats({ ...request, since: new Date("nope") })).success).toBe(false);
    expect((await getJobStats({ ...request, timeZone: "Not/AZone" })).success).toBe(true);
  });

  it("clamps a since further back than the range allows", async () => {
    await getJobStats({ ...request, since: new Date("2020-01-01T00:00:00Z") });
    expect(db.automationRun.findMany.mock.calls[0][0].where.startedAt.gte).toEqual(new Date("2026-12-15T08:00:00Z"));
  });

  it("returns the not-authenticated failure", async () => {
    (requireUser as any).mockRejectedValue(new Error("Not authenticated"));
    expect(await getJobStats(request)).toEqual({ success: false, message: "Not authenticated" });
  });
});
