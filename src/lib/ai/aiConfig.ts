import "server-only";

import db from "@/lib/db";
import { numCtxFor, type AiSurface } from "./numCtx";
import type { ProviderType } from "./providers";
import { SURFACE_OPERATION } from "./routing";
import {
  AiProvider,
  OllamaModel,
  OpenaiModel,
  DeepseekModel,
  GeminiModel,
} from "@/models/ai.model";
import {
  defaultUserSettings,
  type AiSettings,
} from "@/models/userSettings.model";

export function getDefaultModelForProvider(provider: AiProvider): string {
  switch (provider) {
    case AiProvider.OLLAMA:
      return OllamaModel.QWEN3_5_9B;
    case AiProvider.OPENAI_COMPATIBLE:
      return "";
    case AiProvider.OPENAI:
      return OpenaiModel.GPT4O_MINI;
    case AiProvider.DEEPSEEK:
      return DeepseekModel.DEEPSEEK_CHAT;
    case AiProvider.GEMINI:
      return GeminiModel.GEMINI_2_0_FLASH;
    case AiProvider.OPENROUTER:
      return "anthropic/claude-3.5-sonnet";
  }
}

export async function getUserAiSettings(userId: string): Promise<AiSettings> {
  const userSettings = await db.userSettings.findUnique({
    where: { userId },
  });

  if (!userSettings) {
    return defaultUserSettings.ai;
  }

  const settings = JSON.parse(userSettings.settings);
  return {
    ...defaultUserSettings.ai,
    ...settings.ai,
  };
}

export type AiModelPick = { provider: ProviderType; modelName: string };
// Fork: fallback is tried when the primary model errors (see withFallback).
export type AiConfig = { provider: ProviderType; modelName: string; numCtx?: number; fallback?: AiModelPick };

type Resolved = { ok: true; config: AiConfig; configuredModel?: string };
type NoModel = { ok: false; reason: "no_model" };

export function resolveAiConfig(userId: string, surface: AiSurface): Promise<Resolved>;
export function resolveAiConfig(
  userId: string, surface: AiSurface, options: { requireConfigured?: boolean },
): Promise<Resolved | NoModel>;
export async function resolveAiConfig(
  userId: string, surface: AiSurface, options?: { requireConfigured?: boolean },
): Promise<Resolved | NoModel> {
  const settings = await getUserAiSettings(userId);
  // Fork: a per-operation primary replaces the default model for this surface.
  const route = settings.routes?.[SURFACE_OPERATION[surface]];
  const primary = route?.primary?.model ? route.primary : undefined;
  const provider = primary?.provider ?? settings.provider;
  const model = primary?.model ?? settings.model;
  if (options?.requireConfigured && !model) return { ok: false, reason: "no_model" };

  const fb = route?.fallback?.model ? route.fallback : undefined;
  const fallback = fb && !(fb.provider === provider && fb.model === model)
    ? { provider: fb.provider as ProviderType, modelName: fb.model }
    : undefined;
  const numCtx = numCtxFor(surface);
  return {
    ok: true,
    configuredModel: model,
    config: {
      provider,
      modelName: model || getDefaultModelForProvider(provider),
      ...(numCtx !== undefined && { numCtx }),
      ...(fallback && { fallback }),
    },
  };
}
