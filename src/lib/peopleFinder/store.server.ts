import "server-only";

// Fork addition (Find a person): per-user state kept in the database —
// the Monid key, today's free-call counters, the result cache and the
// billing guard's off switch. Every query is scoped to the user.

import { createHash } from "node:crypto";
import db from "@/lib/db";
import { decrypt } from "@/lib/encryption";
import { CACHE_TTL_MS, FREE_DAILY_LIMIT, LOCAL_DAILY_LIMIT } from "./endpoints";
import type { EndpointQuota, MonidEndpointId } from "@/models/peopleFinder.model";

export const MONID_PROVIDER = "monid";
const ENDPOINT_IDS: MonidEndpointId[] = ["search", "email"];

// ---------- Key ----------

export async function resolveMonidKey(
  userId: string,
): Promise<{ key: string; source: "settings" | "env" } | null> {
  const row = await db.apiKey.findUnique({
    where: { userId_provider: { userId, provider: MONID_PROVIDER } },
  });
  if (row) {
    const key = row.iv === "" ? row.encryptedKey : decrypt(row.encryptedKey, row.iv);
    return { key, source: "settings" };
  }
  const env = process.env.MONID_API_KEY?.trim();
  return env ? { key: env, source: "env" } : null;
}

// ---------- Daily counters ----------

export function utcDay(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function nextUtcMidnight(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
}

export function toQuota(used: number): EndpointQuota {
  return { used, limit: LOCAL_DAILY_LIMIT, left: Math.max(0, LOCAL_DAILY_LIMIT - used) };
}

export async function getQuota(
  userId: string,
  now: Date = new Date(),
): Promise<Record<MonidEndpointId, EndpointQuota>> {
  const rows = await db.peopleFinderUsage.findMany({
    where: { userId, day: utcDay(now) },
  });
  const used = new Map(rows.map((r) => [r.endpoint, r.count]));
  return Object.fromEntries(
    ENDPOINT_IDS.map((id) => [id, toQuota(used.get(id) ?? 0)]),
  ) as Record<MonidEndpointId, EndpointQuota>;
}

// Takes one call off today's allowance before the call is made, so two tabs
// cannot both spend the last one. Returns false, and takes nothing, when the
// local limit is reached.
export async function reserveCall(
  userId: string,
  endpoint: MonidEndpointId,
  now: Date = new Date(),
): Promise<boolean> {
  const day = utcDay(now);
  const row = await db.peopleFinderUsage.upsert({
    where: { userId_endpoint_day: { userId, endpoint, day } },
    create: { userId, endpoint, day, count: 1 },
    update: { count: { increment: 1 } },
  });
  if (row.count <= LOCAL_DAILY_LIMIT) return true;
  await releaseCall(userId, endpoint, now);
  return false;
}

// Monid does not charge failed calls, so a failure gives the call back.
export async function releaseCall(
  userId: string,
  endpoint: MonidEndpointId,
  now: Date = new Date(),
): Promise<void> {
  await db.peopleFinderUsage.updateMany({
    where: { userId, endpoint, day: utcDay(now), count: { gt: 0 } },
    data: { count: { decrement: 1 } },
  });
}

// When Monid says the free calls are gone, believe it for the rest of the day
// (the same key may be used elsewhere).
export async function markExhausted(
  userId: string,
  endpoint: MonidEndpointId,
  now: Date = new Date(),
): Promise<void> {
  const day = utcDay(now);
  await db.peopleFinderUsage.upsert({
    where: { userId_endpoint_day: { userId, endpoint, day } },
    create: { userId, endpoint, day, count: FREE_DAILY_LIMIT },
    update: { count: FREE_DAILY_LIMIT },
  });
}

// ---------- Cache ----------

export function cacheKeyFor(endpoint: MonidEndpointId, body: Record<string, unknown>): string {
  const normalized = Object.keys(body)
    .sort()
    .map((k) => `${k}=${String(body[k]).toLowerCase().trim()}`)
    .join("&");
  return createHash("sha256").update(`${endpoint}?${normalized}`).digest("hex");
}

export async function readCache<T>(
  userId: string,
  cacheKey: string,
  now: Date = new Date(),
): Promise<T | null> {
  const row = await db.peopleFinderCache.findUnique({
    where: { userId_cacheKey: { userId, cacheKey } },
  });
  if (!row || now.getTime() - row.createdAt.getTime() > CACHE_TTL_MS) return null;
  try {
    return JSON.parse(row.payload) as T;
  } catch {
    return null;
  }
}

export async function writeCache(
  userId: string,
  cacheKey: string,
  value: unknown,
  now: Date = new Date(),
): Promise<void> {
  const payload = JSON.stringify(value);
  await db.peopleFinderCache.upsert({
    where: { userId_cacheKey: { userId, cacheKey } },
    create: { userId, cacheKey, payload, createdAt: now },
    update: { payload, createdAt: now },
  });
}

// ---------- Billing guard ----------

interface GuardState {
  disabledReason?: string | null;
  disabledAt?: string | null;
}

async function readSettings(userId: string): Promise<Record<string, unknown>> {
  const row = await db.userSettings.findUnique({ where: { userId } });
  if (!row) return {};
  try {
    const parsed = JSON.parse(row.settings);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export async function getDisabledReason(userId: string): Promise<string | null> {
  const settings = await readSettings(userId);
  const guard = settings.peopleFinder as GuardState | undefined;
  return guard?.disabledReason ?? null;
}

export async function setDisabledReason(userId: string, reason: string | null): Promise<void> {
  const settings = await readSettings(userId);
  const peopleFinder: GuardState = reason
    ? { disabledReason: reason, disabledAt: new Date().toISOString() }
    : {};
  const next = JSON.stringify({ ...settings, peopleFinder });
  await db.userSettings.upsert({
    where: { userId },
    create: { userId, settings: next },
    update: { settings: next },
  });
}
