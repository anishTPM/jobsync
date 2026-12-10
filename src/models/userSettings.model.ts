import { AiProvider } from "./ai.model";
import type { GoalTargetsByMonth } from "./dailyGoals.model";

/** One provider + model pick. An empty model means "not set". */
export interface AiModelRef {
  provider: AiProvider;
  model: string;
}

/** Fork: per-operation routing. No primary = the default model above; no fallback = none. */
export interface AiRoute {
  primary?: AiModelRef;
  fallback?: AiModelRef;
}

export type AiOperation = "chat" | "job_tools" | "analyze" | "automation_match";

export interface AiSettings {
  provider: AiProvider;
  model: string | undefined;
  routes?: Partial<Record<AiOperation, AiRoute>>;
}

export interface DisplaySettings {
  theme: "light" | "dark" | "system";
}

export interface GoalSettings {
  targets: GoalTargetsByMonth;
}

export interface UserSettingsData {
  ai: AiSettings;
  display: DisplaySettings;
  goals?: GoalSettings;
}

export interface UserSettings {
  userId: string;
  settings: UserSettingsData;
}

export const defaultUserSettings: UserSettingsData = {
  ai: {
    provider: AiProvider.OLLAMA,
    model: undefined,
  },
  display: {
    theme: "system",
  },
};
