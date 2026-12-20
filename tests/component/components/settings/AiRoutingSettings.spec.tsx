import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import AiRoutingSettings from "@/components/settings/AiRoutingSettings";

const getUserSettings = vi.fn();
const updateAiRoutes = vi.fn();
const toastError = vi.fn();

vi.mock("@/actions/userSettings.actions", () => ({
  getUserSettings: () => getUserSettings(),
  updateAiRoutes: (r: unknown) => updateAiRoutes(r),
}));
vi.mock("@/lib/toast", () => ({ toastSuccess: vi.fn(), toastError: (m: string) => toastError(m) }));

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
});

async function pick(trigger: HTMLElement, optionName: string) {
  fireEvent.keyDown(trigger, { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: optionName }));
}

describe("AiRoutingSettings", () => {
  beforeEach(() => {
    updateAiRoutes.mockReset().mockResolvedValue({ success: true });
    toastError.mockReset();
    getUserSettings.mockResolvedValue({
      success: true,
      data: { settings: { ai: {
        provider: "ollama", model: "qwen3.5:9b",
        routes: { analyze: { fallback: { provider: "gemini", model: "gemini-2.0-flash" } } },
      } } },
    });
    global.fetch = vi.fn(() => Promise.resolve({ ok: true, json: async () => ({ data: [{ id: "gpt-4o-mini" }] }) })) as unknown as typeof fetch;
  });

  it("lists every operation with the default model and a saved route", async () => {
    render(<AiRoutingSettings />);
    expect(await screen.findByText("AI Assistant chat")).toBeInTheDocument();
    expect(screen.getByText(/AI Match, cover letter/)).toBeInTheDocument();
    expect(screen.getByText("Analyze a discovered job")).toBeInTheDocument();
    expect(screen.getByText("Automation runs (scoring jobs)")).toBeInTheDocument();
    expect(screen.getByText("Ollama · qwen3.5:9b")).toBeInTheDocument();
    expect(screen.getByDisplayValue("gemini-2.0-flash")).toBeInTheDocument();
  });

  it("saves a fallback picked for the chat", async () => {
    render(<AiRoutingSettings />);
    await screen.findByText("AI Assistant chat");
    const chatRow = screen.getByText("AI Assistant chat").closest("div.p-4") as HTMLElement;
    await pick(within(chatRow).getByLabelText("fallback provider"), "OpenAI");
    fireEvent.change(within(chatRow).getByLabelText("fallback model"), { target: { value: "gpt-4o-mini" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(updateAiRoutes).toHaveBeenCalled());
    expect(updateAiRoutes.mock.calls[0][0]).toMatchObject({
      chat: { fallback: { provider: "openai", model: "gpt-4o-mini" } },
      analyze: { fallback: { provider: "gemini", model: "gemini-2.0-flash" } },
    });
  });

  it("won't save a provider with no model", async () => {
    render(<AiRoutingSettings />);
    await screen.findByText("AI Assistant chat");
    const chatRow = screen.getByText("AI Assistant chat").closest("div.p-4") as HTMLElement;
    await pick(within(chatRow).getByLabelText("primary provider"), "DeepSeek");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(updateAiRoutes).not.toHaveBeenCalled();
  });
});
