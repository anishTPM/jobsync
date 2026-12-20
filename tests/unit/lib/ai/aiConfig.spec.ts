import { AiProvider } from "@/models/ai.model";
import { getDefaultModelForProvider, resolveAiConfig } from "@/lib/ai/aiConfig";
import type { AiSurface } from "@/lib/ai/numCtx";

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock("@/lib/db", () => ({ default: { userSettings: { findUnique } } }));

describe("resolveAiConfig", () => {
  it("defaults a missing settings row to Ollama", async () => {
    findUnique.mockResolvedValue(null);
    expect(await resolveAiConfig("u1", "analyze")).toStrictEqual({
      ok: true, configuredModel: undefined, config: { provider: "ollama", modelName: "qwen3.5:9b" },
    });
    expect(findUnique).toHaveBeenCalledWith({ where: { userId: "u1" } });
  });

  it("uses the provider default unless a configured model is required", async () => {
    findUnique.mockResolvedValue({ settings: JSON.stringify({ ai: { provider: "deepseek" } }) });
    expect(await resolveAiConfig("u1", "automation_match")).toStrictEqual({
      ok: true, configuredModel: undefined, config: { provider: "deepseek", modelName: "deepseek-chat" },
    });
    expect(await resolveAiConfig("u1", "chat", { requireConfigured: true })).toEqual({
      ok: false, reason: "no_model",
    });
  });

  it.each<[AiSurface, number | undefined]>([
    ["chat", 16384], ["chat_nested", 16384], ["analyze", undefined], ["automation_match", undefined],
  ])("keeps the configured model and context size for %s", async (surface, numCtx) => {
    findUnique.mockResolvedValue({ settings: JSON.stringify({ ai: { model: "custom:latest" } }) });
    expect(await resolveAiConfig("u1", surface, { requireConfigured: true })).toStrictEqual({
      ok: true, configuredModel: "custom:latest",
      config: { provider: "ollama", modelName: "custom:latest", ...(numCtx !== undefined && { numCtx }) },
    });
  });

  // Fork: per-operation routing (Settings → AI Routing)
  it("applies an operation's primary and fallback, and leaves other surfaces on the default", async () => {
    findUnique.mockResolvedValue({ settings: JSON.stringify({ ai: {
      provider: "ollama", model: "qwen3.5:9b",
      routes: {
        analyze: { primary: { provider: "gemini", model: "gemini-2.0-flash" }, fallback: { provider: "openai", model: "gpt-4o-mini" } },
        job_tools: { fallback: { provider: "deepseek", model: "deepseek-chat" } },
      },
    } }) });
    expect((await resolveAiConfig("u1", "analyze")).config).toStrictEqual({
      provider: "gemini", modelName: "gemini-2.0-flash", fallback: { provider: "openai", modelName: "gpt-4o-mini" },
    });
    expect((await resolveAiConfig("u1", "chat_nested")).config).toMatchObject({
      provider: "ollama", modelName: "qwen3.5:9b", fallback: { provider: "deepseek", modelName: "deepseek-chat" },
    });
    expect((await resolveAiConfig("u1", "automation_match")).config).toStrictEqual({ provider: "ollama", modelName: "qwen3.5:9b" });
  });

  it("drops a fallback that is the same model as the primary", async () => {
    findUnique.mockResolvedValue({ settings: JSON.stringify({ ai: {
      provider: "openai", model: "gpt-4o-mini",
      routes: { chat: { fallback: { provider: "openai", model: "gpt-4o-mini" } } },
    } }) });
    expect((await resolveAiConfig("u1", "chat")).config.fallback).toBeUndefined();
  });
});

it("leaves the model unset for an OpenAI-compatible server", () => {
  expect(getDefaultModelForProvider(AiProvider.OPENAI_COMPATIBLE)).toBe("");
});
