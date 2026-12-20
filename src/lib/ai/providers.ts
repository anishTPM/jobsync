import { resolveApiKey } from "@/lib/api-key-resolver";
import { PROVIDER_REGISTRY } from "@/lib/ai/provider-registry";
import { PROVIDER_FACTORIES } from "@/lib/ai/provider-registry.server";
import { MissingCredentialError } from "@/lib/ai/tools/errors";
import { withFallback } from "@/lib/ai/fallback";

export type ProviderType = "openai" | "ollama" | "deepseek" | "openrouter" | "gemini" | "openai-compatible";

// Fork: with a fallback, the returned model retries a failed call on the
// fallback model. A primary whose key is missing goes straight to the fallback.
export async function getModel(
  provider: ProviderType,
  modelName: string,
  userId?: string,
  fallback?: { provider: ProviderType; modelName: string },
) {
  if (!fallback?.modelName) return buildModel(provider, modelName, userId);
  const backup = await buildModel(fallback.provider, fallback.modelName, userId).catch(() => null);
  if (!backup) return buildModel(provider, modelName, userId);
  let primary;
  try {
    primary = await buildModel(provider, modelName, userId);
  } catch (error) {
    if (!(error instanceof MissingCredentialError)) throw error;
    return backup;
  }
  return withFallback(primary, backup, `${provider}/${modelName}`, `${fallback.provider}/${fallback.modelName}`);
}

async function buildModel(
  provider: ProviderType,
  modelName: string,
  userId?: string,
) {
  const entry = PROVIDER_REGISTRY[provider];
  if (!entry) throw new Error(`Unknown AI provider: ${provider}`);

  const factory = PROVIDER_FACTORIES[provider];
  if (!factory) throw new Error(`No factory for provider: ${provider}`);

  const credential = await resolveApiKey(userId, provider);
  if (!credential)
    throw new MissingCredentialError(entry.displayName);

  return factory(credential, modelName);
}
