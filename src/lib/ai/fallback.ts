import "server-only";

// Fork: primary → fallback model. When a call on the primary fails before it
// produces any output (HTTP error, rate limit after the gate gave up, network,
// timeout), the same call is re-sent to the fallback model. A stream that
// already sent text is never restarted, and a user's stop is never retried.

import { wrapLanguageModel, type LanguageModel } from "ai";
import { log } from "@/lib/telemetry";

type AnyModel = Exclude<LanguageModel, string>;
// Derived from "ai" so this file needs no direct @ai-sdk/provider dependency.
type LanguageModelV4 = ReturnType<typeof wrapLanguageModel>;
type LanguageModelV4CallOptions = Parameters<LanguageModelV4["doGenerate"]>[0];
type LanguageModelV4StreamResult = Awaited<ReturnType<LanguageModelV4["doStream"]>>;
type LanguageModelV4StreamPart = LanguageModelV4StreamResult["stream"] extends ReadableStream<infer P> ? P : never;

function shouldFallback(error: unknown, params: LanguageModelV4CallOptions): boolean {
  if (params.abortSignal?.aborted) return false;
  const name = (error as { name?: string } | null)?.name;
  return name !== "AbortError";
}

// Parts that carry no output yet; an error after only these still falls back.
const PREAMBLE = new Set(["stream-start", "response-metadata"]);

export function withFallback(
  primary: AnyModel,
  backup: AnyModel,
  primaryLabel: string,
  backupLabel: string,
): LanguageModelV4 {
  const b = wrapLanguageModel({ model: backup, middleware: [] });
  const note = (error: unknown) =>
    log.warn("AI primary failed; using fallback model", {
      primary: primaryLabel,
      fallback: backupLabel,
      error: String((error as Error)?.message ?? error).slice(0, 200),
    });

  return wrapLanguageModel({
    model: primary,
    middleware: {
      specificationVersion: "v4",
      wrapGenerate: async ({ doGenerate, params }) => {
        try {
          return await doGenerate();
        } catch (error) {
          if (!shouldFallback(error, params)) throw error;
          note(error);
          return b.doGenerate(params);
        }
      },
      wrapStream: async ({ doStream, params }) => {
        let res: LanguageModelV4StreamResult;
        try {
          res = await doStream();
        } catch (error) {
          if (!shouldFallback(error, params)) throw error;
          note(error);
          return b.doStream(params);
        }
        // Peek until the first real output part, so an error the provider
        // reports inside the stream (before any text) still falls back.
        const reader = res.stream.getReader();
        const head: LanguageModelV4StreamPart[] = [];
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value.type === "error" && shouldFallback(value.error, params)) {
              void reader.cancel().catch(() => {});
              note(value.error);
              return b.doStream(params);
            }
            head.push(value);
            if (!PREAMBLE.has(value.type)) break;
          }
        } catch (error) {
          if (!shouldFallback(error, params)) throw error;
          note(error);
          return b.doStream(params);
        }
        const stream = new ReadableStream<LanguageModelV4StreamPart>({
          start(controller) {
            for (const part of head) controller.enqueue(part);
          },
          async pull(controller) {
            try {
              const { done, value } = await reader.read();
              if (done) controller.close();
              else controller.enqueue(value);
            } catch (error) {
              controller.error(error);
            }
          },
          cancel(reason) {
            return reader.cancel(reason);
          },
        });
        return { ...res, stream };
      },
    },
  });
}
