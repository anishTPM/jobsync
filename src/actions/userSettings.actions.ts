"use server";
import prisma from "@/lib/db";
import { handleError } from "@/lib/utils";
import { requireUser } from "./shared";
import {
  UserSettingsData,
  defaultUserSettings,
  AiSettings,
  AiModelRef,
  AiOperation,
  AiRoute,
  DisplaySettings,
} from "@/models/userSettings.model";
import { AI_PROVIDERS } from "@/lib/ai/provider-registry";
import { AI_OPERATIONS } from "@/lib/ai/routing";

export const getUserSettings = async (): Promise<any | undefined> => {
  try {
    const user = await requireUser();

    const userSettings = await prisma.userSettings.findUnique({
      where: { userId: user.id },
    });

    if (!userSettings) {
      return {
        success: true,
        data: {
          userId: user.id,
          settings: defaultUserSettings,
        },
      };
    }

    const settings: UserSettingsData = JSON.parse(userSettings.settings);

    return {
      success: true,
      data: {
        userId: user.id,
        settings: {
          ...defaultUserSettings,
          ...settings,
        },
      },
    };
  } catch (error) {
    const msg = "Failed to fetch user settings.";
    return handleError(error, msg);
  }
};

export const updateUserSettings = async (
  settings: Partial<UserSettingsData>
): Promise<any | undefined> => {
  try {
    const user = await requireUser();

    const existingSettings = await prisma.userSettings.findUnique({
      where: { userId: user.id },
    });

    let mergedSettings: UserSettingsData;

    if (existingSettings) {
      const currentSettings: UserSettingsData = JSON.parse(
        existingSettings.settings
      );
      mergedSettings = {
        ...defaultUserSettings,
        ...currentSettings,
        ...settings,
        ai: {
          ...defaultUserSettings.ai,
          ...currentSettings.ai,
          ...settings.ai,
        },
        display: {
          ...defaultUserSettings.display,
          ...currentSettings.display,
          ...settings.display,
        },
      };
    } else {
      mergedSettings = {
        ...defaultUserSettings,
        ...settings,
        ai: { ...defaultUserSettings.ai, ...settings.ai },
        display: { ...defaultUserSettings.display, ...settings.display },
      };
    }

    const userSettings = await prisma.userSettings.upsert({
      where: { userId: user.id },
      update: {
        settings: JSON.stringify(mergedSettings),
      },
      create: {
        userId: user.id,
        settings: JSON.stringify(mergedSettings),
      },
    });

    const parsedSettings: UserSettingsData = JSON.parse(userSettings.settings);

    return {
      success: true,
      data: {
        userId: user.id,
        settings: parsedSettings,
      },
    };
  } catch (error) {
    const msg = "Failed to update user settings.";
    return handleError(error, msg);
  }
};

export const updateAiSettings = async (
  aiSettings: AiSettings
): Promise<any | undefined> => {
  return updateUserSettings({ ai: aiSettings });
};

// Fork: per-operation primary/fallback models. Unknown providers, empty or
// over-long model names are dropped rather than saved.
function cleanRef(ref: unknown): AiModelRef | undefined {
  const r = ref as Partial<AiModelRef> | undefined;
  if (!r || typeof r.model !== "string" || !r.model.trim() || r.model.length > 200) return undefined;
  if (!(AI_PROVIDERS as readonly string[]).includes(r.provider as string)) return undefined;
  return { provider: r.provider as AiModelRef["provider"], model: r.model.trim() };
}

export const updateAiRoutes = async (
  routes: Partial<Record<AiOperation, AiRoute>>,
): Promise<any | undefined> => {
  const clean: Partial<Record<AiOperation, AiRoute>> = {};
  for (const { id } of AI_OPERATIONS) {
    const primary = cleanRef(routes?.[id]?.primary);
    const fallback = cleanRef(routes?.[id]?.fallback);
    if (primary || fallback) clean[id] = { ...(primary && { primary }), ...(fallback && { fallback }) };
  }
  return updateUserSettings({ ai: { routes: clean } as AiSettings });
};

export const updateDisplaySettings = async (
  displaySettings: DisplaySettings
): Promise<any | undefined> => {
  return updateUserSettings({ display: displaySettings });
};
