"use server";

// Fork addition (Find a person): saves the Monid key in the same encrypted
// ApiKey table as the AI keys, under provider "monid". Kept apart from
// apiKey.actions because Monid is not an AI provider and must not appear in
// the AI provider pickers.

import { z } from "zod";
import db from "@/lib/db";
import { handleError } from "@/lib/utils";
import { encrypt, getLast4 } from "@/lib/encryption";
import { requireUser } from "./shared";
import { verifyMonidKey } from "@/lib/peopleFinder/monidClient.server";
import { MONID_PROVIDER } from "@/lib/peopleFinder/store.server";

export interface MonidKeyInfo {
  saved: boolean;
  last4: string | null;
  envFallback: boolean;
  lastUsedAt: Date | null;
}

type Failure = { success: false; message: string };

export async function getMonidKeyInfo(): Promise<{ success: true; data: MonidKeyInfo } | Failure> {
  try {
    const user = await requireUser();
    const row = await db.apiKey.findUnique({
      where: { userId_provider: { userId: user.id, provider: MONID_PROVIDER } },
      select: { last4: true, lastUsedAt: true },
    });
    return {
      success: true,
      data: {
        saved: !!row,
        last4: row?.last4 ?? null,
        envFallback: !!process.env.MONID_API_KEY?.trim(),
        lastUsedAt: row?.lastUsedAt ?? null,
      },
    };
  } catch (error) {
    return handleError(error, "Failed to read the Monid key.") as Failure;
  }
}

export async function saveMonidKey(key: unknown): Promise<{ success: true } | Failure> {
  try {
    const user = await requireUser();
    const value = z.string().trim().min(8, "Paste the whole key").max(500).parse(key);
    const check = await verifyMonidKey(value);
    if (!check.ok) return { success: false, message: check.message };

    const { encrypted, iv } = encrypt(value);
    await db.apiKey.upsert({
      where: { userId_provider: { userId: user.id, provider: MONID_PROVIDER } },
      create: { userId: user.id, provider: MONID_PROVIDER, encryptedKey: encrypted, iv, last4: getLast4(value), label: "Monid (free)" },
      update: { encryptedKey: encrypted, iv, last4: getLast4(value) },
    });
    return { success: true };
  } catch (error) {
    return handleError(error, "Failed to save the Monid key.") as Failure;
  }
}

export async function deleteMonidKey(): Promise<{ success: true } | Failure> {
  try {
    const user = await requireUser();
    await db.apiKey.deleteMany({ where: { userId: user.id, provider: MONID_PROVIDER } });
    return { success: true };
  } catch (error) {
    return handleError(error, "Failed to delete the Monid key.") as Failure;
  }
}
