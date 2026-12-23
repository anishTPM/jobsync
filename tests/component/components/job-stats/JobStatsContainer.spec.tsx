import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import JobStatsContainer from "@/components/job-stats/JobStatsContainer";
import { getJobStats } from "@/actions/jobStats.actions";
import type { JobStatsAutomation, JobStatsSummary } from "@/models/jobStats.model";

vi.mock("@/actions/jobStats.actions", () => ({ getJobStats: vi.fn() }));
vi.mock("@nivo/bar", () => ({ ResponsiveBar: () => <div data-testid="daily-chart" /> }));
vi.mock("next-themes", () => ({ useTheme: () => ({ resolvedTheme: "dark" }) }));

const automation = (i: number): JobStatsAutomation => ({
  id: `a${i}`, name: `Automation ${i}`, jobBoard: "greenhouse",
  runs: 7, failedRuns: 1, scanned: 900, fresh: 80, belowThreshold: 21, saved: 5, applied: 2,
});

const summary = (over: Partial<JobStatsSummary> = {}): JobStatsSummary => ({
  rangeDays: 7,
  totals: {
    runs: 14, failedRuns: 2, scanned: 4210, previousScanned: 3508, fresh: 361, scored: 120,
    belowThreshold: 84, saved: 44, previousSaved: 40, savedByAutomation: 36, savedByYou: 5,
    savedByAgent: 3, applied: 9, previousApplied: 0, averageMatch: 84,
  },
  funnel: [
    { key: "scanned", label: "Scanned", count: 4210 },
    { key: "fresh", label: "New", count: 361 },
  ],
  days: [{ date: "2026-12-23", saved: 4, applied: 1 }],
  sources: [{ label: "Greenhouse", saved: 30 }],
  automations: [automation(1)],
  companies: [{ label: "Acme", saved: 6 }],
  outcomes: { interviews: 3, offers: 1, rejections: 2 },
  review: { waitingNow: 57, waiting: 20, accepted: 11, dismissed: 5 },
  ...over,
});

const mockStats = getJobStats as any;

describe("JobStatsContainer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStats.mockResolvedValue({ success: true, data: summary() });
  });

  it("loads 7 days first and refetches for 30", async () => {
    render(<JobStatsContainer />);
    await screen.findByText("Jobs scanned");
    expect(mockStats.mock.calls[0][0].rangeDays).toBe(7);
    expect(mockStats.mock.calls[0][0].since.getHours()).toBe(0);
    await userEvent.click(screen.getByRole("button", { name: "30 days" }));
    await waitFor(() => expect(mockStats.mock.calls.at(-1)[0].rangeDays).toBe(30));
  });

  it("shows the four headline numbers with their breakdowns", async () => {
    render(<JobStatsContainer />);
    expect(await screen.findByText("+20% vs previous 7 days")).toBeInTheDocument();
    expect(screen.getByText("14 runs, 2 failed")).toBeInTheDocument();
    expect(screen.getByText("70% of 120 jobs scored by AI")).toBeInTheDocument();
    expect(screen.getByText("36 by automations · 5 by you · 3 by chat or API")).toBeInTheDocument();
    expect(screen.getByText("Average AI match 84%")).toBeInTheDocument();
    // Applied had an empty previous period, so only two cards show a change.
    expect(screen.getAllByText(/vs previous/)).toHaveLength(2);
  });

  it("links each automation to its page", async () => {
    render(<JobStatsContainer />);
    const row = (await screen.findByRole("link", { name: "Automation 1" })).closest("tr")!;
    expect(within(row).getByRole("link")).toHaveAttribute("href", "/dashboard/automations/a1");
    expect(within(row).getByText("21")).toBeInTheDocument();
  });

  it("shows ten automations until asked for all", async () => {
    const automations = Array.from({ length: 12 }, (_, i) => automation(i + 1));
    mockStats.mockResolvedValue({ success: true, data: summary({ automations }) });
    render(<JobStatsContainer />);
    await screen.findByText("Automation 10");
    expect(screen.queryByText("Automation 11")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show all 12 automations" }));
    expect(screen.getByText("Automation 12")).toBeInTheDocument();
  });

  it("says so when there was no activity", async () => {
    const s = summary();
    mockStats.mockResolvedValue({
      success: true,
      data: {
        ...s,
        totals: { ...s.totals, runs: 0, saved: 0, applied: 0 },
        outcomes: { interviews: 0, offers: 0, rejections: 0 },
      },
    });
    render(<JobStatsContainer />);
    expect(await screen.findByText("No job activity in the last 7 days.")).toBeInTheDocument();
  });

  it.each([
    ["a failure result", () => mockStats.mockResolvedValue({ success: false, message: "x" })],
    ["a thrown action", () => mockStats.mockRejectedValue(new Error("network"))],
  ])("reports %s instead of spinning", async (_name, arrange) => {
    arrange();
    render(<JobStatsContainer />);
    expect(await screen.findByText("Couldn't load job stats.")).toBeInTheDocument();
  });
});
