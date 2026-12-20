import "server-only";

// Fork addition (Find a person): one call to the model the user configured in
// Settings (the "Job detail" route, with its fallback), tracked in AI Usage
// like the other job tools. No other model or provider is ever used.

import { getModel } from "@/lib/ai";
import { resolveAiConfig } from "@/lib/ai/aiConfig";
import { runTrackedGeneration } from "@/lib/ai/trackedGeneration";
import type { Surface } from "@/lib/telemetry";

export async function runPeopleFinderAi(input: {
  userId: string;
  spanName: string;
  surface: Surface;
  system: string;
  prompt: string;
  temperature: number;
}): Promise<string> {
  const resolved = await resolveAiConfig(input.userId, "chat_nested", { requireConfigured: true });
  if (!resolved.ok) throw new Error("No AI model is selected. Pick one in Settings → AI Provider.");
  const ai = resolved.config;
  const model = await getModel(ai.provider, ai.modelName, input.userId, ai.fallback);
  const result = await runTrackedGeneration({
    userId: input.userId,
    feature: "people_finder",
    spanName: input.spanName,
    surface: input.surface,
    ai: { ...ai, model },
    system: input.system,
    prompt: input.prompt,
    temperature: input.temperature,
    attrs: { "jobsync.user_id": input.userId },
  });
  return result.text;
}
