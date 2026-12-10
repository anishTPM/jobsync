import { describe, expect, it, vi } from "vitest";
import { generateText, simulateReadableStream, streamText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { withFallback } from "@/lib/ai/fallback";

vi.mock("@/lib/telemetry", () => ({ log: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));

const usage = {
  inputTokens: { total: 1, noCache: 1 },
  outputTokens: { total: 1, text: 1 },
  totalTokens: 2,
} as any;
const finish = { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage } as const;

const textModel = (text: string) =>
  new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text }],
      finishReason: { unified: "stop", raw: undefined },
      usage,
      warnings: [],
    }),
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "stream-start", warnings: [] },
          { type: "text-start", id: "t" },
          { type: "text-delta", id: "t", delta: text },
          { type: "text-end", id: "t" },
          finish,
        ],
      }),
    }),
  });

const failing = () =>
  new MockLanguageModelV4({
    doGenerate: async () => { throw new Error("HTTP 429"); },
    doStream: async () => { throw new Error("HTTP 503"); },
  });

const failsInsideStream = () =>
  new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [{ type: "stream-start", warnings: [] }, { type: "error", error: new Error("quota") }],
      }),
    }),
  });

describe("withFallback", () => {
  it("uses the primary when it works", async () => {
    const backup = textModel("backup");
    const m = withFallback(textModel("primary"), backup, "p", "b");
    const { text } = await generateText({ model: m, prompt: "hi", maxRetries: 0 });
    expect(text).toBe("primary");
    expect(backup.doGenerateCalls).toHaveLength(0);
  });

  it("falls back when generate fails", async () => {
    const m = withFallback(failing(), textModel("backup"), "p", "b");
    const { text } = await generateText({ model: m, prompt: "hi", maxRetries: 0 });
    expect(text).toBe("backup");
  });

  it("falls back when the stream call fails", async () => {
    const m = withFallback(failing(), textModel("backup"), "p", "b");
    const r = streamText({ model: m, prompt: "hi", maxRetries: 0 });
    expect(await r.text).toBe("backup");
  });

  it("falls back on an error part before any text", async () => {
    const m = withFallback(failsInsideStream(), textModel("backup"), "p", "b");
    const r = streamText({ model: m, prompt: "hi", maxRetries: 0 });
    expect(await r.text).toBe("backup");
  });

  it("streams the primary unchanged when it works", async () => {
    const m = withFallback(textModel("primary"), textModel("backup"), "p", "b");
    const r = streamText({ model: m, prompt: "hi", maxRetries: 0 });
    expect(await r.text).toBe("primary");
  });

  it("does not fall back after the caller aborted", async () => {
    const backup = textModel("backup");
    const ac = new AbortController();
    ac.abort();
    const m = withFallback(failing(), backup, "p", "b");
    await expect(generateText({ model: m, prompt: "hi", maxRetries: 0, abortSignal: ac.signal })).rejects.toThrow();
    expect(backup.doGenerateCalls).toHaveLength(0);
  });
});
