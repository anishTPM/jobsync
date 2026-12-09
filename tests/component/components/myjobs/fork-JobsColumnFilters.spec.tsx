// Fork addition: the per-column filter bar above the My Jobs table.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { JobsColumnFilters } from "@/components/myjobs/jobs-container/JobsColumnFilters";
import { EMPTY_COLUMN_FILTERS } from "@/lib/jobs/columnFilters";

window.HTMLElement.prototype.scrollIntoView = vi.fn();
window.HTMLElement.prototype.hasPointerCapture = vi.fn();
global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as never;

const props = {
  companies: [
    { id: "1", label: "Zeta", value: "zeta", createdBy: "u" },
    { id: "2", label: "Acme", value: "acme", createdBy: "u" },
  ],
  locations: [{ id: "l1", label: "Pune", value: "pune", createdBy: "u" }],
  statuses: [{ id: "s1", label: "Applied", value: "applied" }, { id: "s2", label: "Interview", value: "interview" }],
  sources: [{ id: "x1", label: "LinkedIn", value: "linkedin" }],
} as never as Omit<Parameters<typeof JobsColumnFilters>[0], "value" | "onChange">;

describe("Jobs column filter bar", () => {
  it("shows a control for each column and no Clear button when empty", () => {
    render(<JobsColumnFilters value={EMPTY_COLUMN_FILTERS} onChange={vi.fn()} {...props} />);
    for (const name of ["applied date", "title", "company", "location", "status", "match", "source"]) {
      expect(screen.getByLabelText(`Filter by ${name}`)).toBeInTheDocument();
    }
    expect(screen.queryByText("Clear filters")).not.toBeInTheDocument();
  });

  it("searches and picks companies", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<JobsColumnFilters value={EMPTY_COLUMN_FILTERS} onChange={onChange} {...props} />);
    await user.click(screen.getByLabelText("Filter by company"));
    await user.type(screen.getByPlaceholderText("Search company..."), "ac");
    expect(screen.queryByText("Zeta")).not.toBeInTheDocument();
    await user.click(screen.getByText("Acme"));
    expect(onChange).toHaveBeenCalledWith({ ...EMPTY_COLUMN_FILTERS, companies: ["acme"] });
  });

  it("debounces the title box", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onChange = vi.fn();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<JobsColumnFilters value={EMPTY_COLUMN_FILTERS} onChange={onChange} {...props} />);
    await user.type(screen.getByLabelText("Filter by title"), "tpm");
    expect(onChange).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(400);
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_COLUMN_FILTERS, title: "tpm" });
    vi.useRealTimers();
  });

  it("shows what is picked and clears everything", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(
      <JobsColumnFilters
        value={{ ...EMPTY_COLUMN_FILTERS, statuses: ["applied", "interview"], appliedFrom: "2026-11-01", appliedTo: "2026-11-30" }}
        onChange={onChange}
        {...props}
      />,
    );
    expect(screen.getByLabelText("Filter by status")).toHaveTextContent("Applied");
    expect(screen.getByLabelText("Filter by status")).toHaveTextContent("+1");
    expect(screen.getByLabelText("Filter by applied date")).toHaveTextContent("1 Nov 2026 – 30 Nov 2026");
    await user.click(screen.getByText("Clear filters"));
    expect(onChange).toHaveBeenCalledWith(EMPTY_COLUMN_FILTERS);
  });
});
