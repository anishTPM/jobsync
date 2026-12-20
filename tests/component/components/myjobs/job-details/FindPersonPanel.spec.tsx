import { FindPersonPanel } from "@/components/myjobs/job-details/FindPersonPanel";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  getPeopleFinderStatus,
  planPeopleSearch,
  reenablePeopleFinder,
  searchPeople,
} from "@/actions/peopleFinder.actions";
import type { PeopleFinderStatus, RankedPerson } from "@/models/peopleFinder.model";

vi.mock("@/actions/peopleFinder.actions", () => ({
  getPeopleFinderStatus: vi.fn(),
  planPeopleSearch: vi.fn(),
  reenablePeopleFinder: vi.fn(),
  searchPeople: vi.fn(),
  addFoundPerson: vi.fn(),
  findPersonEmail: vi.fn(),
  draftOutreachNote: vi.fn(),
}));

vi.mock("@/lib/toast", () => ({ toastSuccess: vi.fn(), toastError: vi.fn() }));

const status = (patch: Partial<PeopleFinderStatus> = {}): PeopleFinderStatus => ({
  hasKey: true,
  keySource: "settings",
  quota: { search: { used: 3, limit: 28, left: 25 }, email: { used: 0, limit: 28, left: 28 } },
  resetsAt: "2026-12-21T00:00:00.000Z",
  disabledReason: null,
  ...patch,
});

const plan = {
  company: "Fiserv",
  location: "Pune",
  source: "ai" as const,
  queries: [
    { role: "recruiter" as const, title: "Talent Acquisition", why: "screens applicants" },
    { role: "hiring_manager" as const, title: "Director Product" },
  ],
};

const found: RankedPerson = {
  key: "k1",
  name: "Priya Sharma",
  headline: "Talent Acquisition Partner",
  company: "Fiserv",
  location: "Pune",
  linkedinUrl: "https://www.linkedin.com/in/priya",
  photoUrl: null,
  suggestedRole: "recruiter",
  score: 92,
  reason: "Recruits for product roles at Fiserv.",
  existingContactId: null,
  alreadyOnJob: false,
};

describe("FindPersonPanel", () => {
  const user = userEvent.setup({ skipHover: true });

  it("shows what is left of today's free calls", async () => {
    vi.mocked(getPeopleFinderStatus).mockResolvedValue({ success: true, status: status() });
    render(<FindPersonPanel jobId="j1" onClose={vi.fn()} onContactsChanged={vi.fn()} />);
    expect(await screen.findByTestId("people-finder-quota")).toHaveTextContent("25/28 searches");
  });

  it("points to Settings when no Monid key is saved, and blocks searching", async () => {
    vi.mocked(getPeopleFinderStatus).mockResolvedValue({ success: true, status: status({ hasKey: false }) });
    vi.mocked(planPeopleSearch).mockResolvedValue({ success: true, plan });
    render(<FindPersonPanel jobId="j1" onClose={vi.fn()} onContactsChanged={vi.fn()} />);
    expect(await screen.findByRole("link", { name: /Settings → API Keys/ })).toHaveAttribute("href", "/dashboard/settings");
    await user.click(screen.getByRole("button", { name: /Plan who to look for/ }));
    expect(await screen.findByRole("button", { name: /Search \(uses up to 2/ })).toBeDisabled();
  });

  it("plans, lets the user untick a query, and searches only the ticked ones", async () => {
    vi.mocked(getPeopleFinderStatus).mockResolvedValue({ success: true, status: status() });
    vi.mocked(planPeopleSearch).mockResolvedValue({ success: true, plan });
    vi.mocked(searchPeople).mockResolvedValue({
      success: true,
      people: [found],
      rankedBy: "ai",
      callsUsed: 1,
      fromCache: 0,
      skipped: [],
      status: status(),
    });
    render(<FindPersonPanel jobId="j1" onClose={vi.fn()} onContactsChanged={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: /Plan who to look for/ }));
    expect(await screen.findByDisplayValue("Talent Acquisition")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Include Hiring Manager search" }));
    await user.click(screen.getByRole("button", { name: /Search \(uses up to 1 free search\)/ }));

    await waitFor(() =>
      expect(searchPeople).toHaveBeenCalledWith(
        "j1",
        [{ role: "recruiter", title: "Talent Acquisition", why: "screens applicants" }],
        { useLocation: true },
      ),
    );
    expect(await screen.findByText("Priya Sharma")).toBeInTheDocument();
    expect(screen.getByText(/ranked by your AI model/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add to contacts/ })).toBeEnabled();
  });

  it("shows the billing guard and lets the user switch it back on", async () => {
    vi.mocked(getPeopleFinderStatus).mockResolvedValue({
      success: true,
      status: status({ disabledReason: "Monid reported a charge of $0.0050." }),
    });
    vi.mocked(reenablePeopleFinder).mockResolvedValue({ success: true, status: status() });
    render(<FindPersonPanel jobId="j1" onClose={vi.fn()} onContactsChanged={vi.fn()} />);

    expect(await screen.findByText("Monid reported a charge of $0.0050.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /switch it back on/ }));
    await waitFor(() => expect(screen.queryByText("Monid reported a charge of $0.0050.")).not.toBeInTheDocument());
  });
});
