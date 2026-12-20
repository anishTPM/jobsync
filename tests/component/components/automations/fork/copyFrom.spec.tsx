// Fork addition: "Copy from…" on Step 2's titles, keywords and locations.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TargetingFields } from "@/components/automations/ats-search-step/TargetingFields";
import { copySources, mergeValues } from "@/components/automations/ats-search-step/copyFrom";
import { toastInfo, toastSuccess } from "@/lib/toast";

vi.mock("@/actions/jobtitle.actions", () => ({ getAllJobTitles: vi.fn().mockResolvedValue([]), createJobTitle: vi.fn() }));
vi.mock("@/actions/tag.actions", () => ({ getAllTags: vi.fn().mockResolvedValue([]), createTag: vi.fn() }));
vi.mock("@/actions/jobLocation.actions", () => ({ getAllJobLocations: vi.fn().mockResolvedValue([]) }));
vi.mock("@/actions/job.actions", () => ({ createLocation: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toastInfo: vi.fn(), toastError: vi.fn(), toastSuccess: vi.fn() }));

window.HTMLElement.prototype.scrollIntoView = vi.fn();
window.HTMLElement.prototype.hasPointerCapture = vi.fn();

const cfg = (board: string, c: object) => JSON.stringify({ [board]: { companies: [], ...c } });
const automations = [
  { id: "a1", name: "India office · Lever", sourceConfig: cfg("lever", { targetTitles: ["Program Manager", "TPM"], keywords: ["Agile"], locations: ["Pune", "Bengaluru"] }) },
  { id: "a2", name: "Remote India · Ashby", sourceConfig: cfg("ashby", { targetTitles: ["Product Manager"], locations: ["India", "Remote"] }) },
  { id: "a3", name: "Being edited", sourceConfig: cfg("greenhouse", { targetTitles: ["Should not show"] }) },
  { id: "a4", name: "Broken", sourceConfig: "not json" },
];

describe("copySources / mergeValues", () => {
  it("lists other automations that have values for the field, from any board", () => {
    expect(copySources(automations, "targetTitles", "a3").map((s) => s.name)).toEqual([
      "India office · Lever",
      "Remote India · Ashby",
    ]);
    expect(copySources(automations, "keywords").map((s) => s.id)).toEqual(["a1"]);
  });

  it("adds only values not already present, ignoring case", () => {
    expect(mergeValues(["tpm", "Scrum"], ["TPM", "Program Manager", "program manager"])).toEqual({
      next: ["tpm", "Scrum", "Program Manager"],
      added: 1,
    });
  });
});

describe("Copy from… in Step 2", () => {
  beforeEach(() => vi.clearAllMocks());

  it("adds the picked automation's titles to the field", async () => {
    const onChange = vi.fn();
    render(
      <TargetingFields
        value={{ companies: [], targetTitles: ["TPM"] }}
        onChange={onChange}
        automations={automations}
        excludeId="a3"
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Copy job titles from another automation" }));
    expect(screen.queryByText("Being edited")).not.toBeInTheDocument();
    await user.click(screen.getByText("India office · Lever"));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ targetTitles: ["TPM", "Program Manager"] }));
    expect(toastSuccess).toHaveBeenCalledWith("Added 1 job title from “India office · Lever”");
  });

  it("copies locations and says so when nothing is new", async () => {
    const onChange = vi.fn();
    render(
      <TargetingFields
        value={{ companies: [], locations: ["india", "remote"] }}
        onChange={onChange}
        automations={automations}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Copy locations from another automation" }));
    await user.click(screen.getByText("Remote India · Ashby"));
    expect(onChange).not.toHaveBeenCalled();
    expect(toastInfo).toHaveBeenCalled();
  });

  it("hides the menu when no other automation has values for the field", () => {
    render(<TargetingFields value={{ companies: [] }} onChange={vi.fn()} automations={[automations[1]]} />);
    expect(screen.queryByRole("button", { name: "Copy keywords from another automation" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy job titles from another automation" })).toBeInTheDocument();
  });
});
