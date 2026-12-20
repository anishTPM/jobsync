import "server-only";

// Fork addition (Find a person): the only code that talks to Monid.
// Three layers keep this free:
//   1. only endpoints in MONID_ENDPOINTS can be called;
//   2. every run sends maxCost: 0 ("0 allows only free runs" in Monid's API
//      reference), so Monid refuses a run that would cost anything;
//   3. a completed run that still reports a cost above zero trips the billing
//      guard, which turns the feature off until the user turns it back on.

import { MONID_API_BASE, MONID_ENDPOINTS, isAllowedEndpoint } from "./endpoints";
import type { MonidEndpointId, PeopleFinderErrorKind } from "@/models/peopleFinder.model";

const RUN_TIMEOUT_MS = 30_000;
const POLL_INTERVAL_MS = 1_500;
const POLL_ATTEMPTS = 12;

export type MonidRunResult =
  | { ok: true; output: unknown; costUsd: number }
  | { ok: false; kind: PeopleFinderErrorKind; message: string; costUsd?: number };

type Fetch = typeof fetch;

type RunBody = Record<string, unknown>;

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

// `cost` is "what the user pays for the run, in US dollars". Its inner shape
// is not spelled out, so the usual spellings are all read; any positive one
// counts as a charge.
export function extractCostUsd(run: RunBody): number {
  const cost = run.cost;
  const candidates: unknown[] = [cost];
  if (cost && typeof cost === "object") {
    const c = cost as Record<string, unknown>;
    candidates.push(c.value, c.total, c.amount, c.usd);
    if (c.amount && typeof c.amount === "object") candidates.push((c.amount as Record<string, unknown>).value);
    if (c.total && typeof c.total === "object") candidates.push((c.total as Record<string, unknown>).value);
  }
  const values = candidates.map(num).filter((v): v is number => v !== null);
  return values.length > 0 ? Math.max(...values) : 0;
}

function errorCodeOf(body: RunBody | null): string {
  const code = body?.errorCode ?? body?.code;
  return typeof code === "string" ? code : "";
}

function messageOf(body: RunBody | null): string {
  return typeof body?.message === "string" ? body.message.slice(0, 200) : "";
}

const QUOTA_MESSAGE = "Monid's free daily limit for this lookup is used up. It resets at 00:00 UTC.";

export function classifyHttpError(status: number, body: RunBody | null): { kind: PeopleFinderErrorKind; message: string } {
  const code = errorCodeOf(body);
  if (status === 401 || status === 403) {
    return { kind: "auth", message: "Monid rejected the API key. Check it in Settings → API Keys." };
  }
  if (code === "FREE_LOOKUPS_USED" || code === "RATE_LIMITED" || status === 429) {
    return { kind: "quota", message: QUOTA_MESSAGE };
  }
  if (code === "MAX_COST_EXCEEDED") {
    return { kind: "quota", message: "Monid would charge for this call, so it was refused. Free calls are probably used up for today." };
  }
  if (status === 402) {
    return { kind: "quota", message: "Monid asked for payment, so the call was refused and nothing was charged. Free calls are probably used up for today." };
  }
  if (status === 400 || status === 404 || status === 410 || status === 422) {
    return { kind: "bad_request", message: `Monid refused the request${messageOf(body) ? `: ${messageOf(body)}` : "."}` };
  }
  return { kind: "unavailable", message: `Monid is not answering right now (HTTP ${status}). Try again later.` };
}

async function readJson(res: Response): Promise<RunBody | null> {
  try {
    const data = await res.json();
    return data && typeof data === "object" ? (data as RunBody) : null;
  } catch {
    return null;
  }
}

function finishRun(run: RunBody): MonidRunResult {
  const status = typeof run.status === "string" ? run.status : "";
  const costUsd = extractCostUsd(run);
  if (costUsd > 0) {
    return {
      ok: false,
      kind: "billing_guard",
      costUsd,
      message: `Monid reported a charge of $${costUsd.toFixed(4)} for a call that should be free. Find a person is now switched off.`,
    };
  }
  if (status === "BLOCKED") return { ok: false, kind: "quota", message: QUOTA_MESSAGE };
  if (status !== "COMPLETED") {
    return { ok: false, kind: "unavailable", message: `Monid did not finish the lookup (status ${status || "unknown"}).` };
  }
  const provider = run.providerResponse as { httpStatus?: number } | undefined;
  if (provider?.httpStatus === 429) return { ok: false, kind: "quota", message: QUOTA_MESSAGE };
  if (provider?.httpStatus && provider.httpStatus >= 400) {
    return { ok: false, kind: "unavailable", message: `The data provider behind Monid failed (HTTP ${provider.httpStatus}).` };
  }
  return { ok: true, output: run.output ?? null, costUsd };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function pollRun(apiKey: string, runId: string, fetchImpl: Fetch): Promise<MonidRunResult> {
  for (let attempt = 0; attempt < POLL_ATTEMPTS; attempt++) {
    await sleep(POLL_INTERVAL_MS);
    const res = await fetchImpl(`${MONID_API_BASE}/v1/runs/${encodeURIComponent(runId)}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(RUN_TIMEOUT_MS),
    });
    const body = await readJson(res);
    if (!res.ok) return { ok: false, ...classifyHttpError(res.status, body) };
    const status = typeof body?.status === "string" ? body.status : "";
    if (["READY", "RUNNING", "STOPPING"].includes(status)) continue;
    return finishRun(body ?? {});
  }
  return { ok: false, kind: "unavailable", message: "Monid took too long to answer. Try again in a minute." };
}

export async function runFreeEndpoint(
  apiKey: string,
  endpointId: MonidEndpointId,
  body: Record<string, unknown>,
  fetchImpl: Fetch = fetch,
): Promise<MonidRunResult> {
  if (!isAllowedEndpoint(endpointId)) {
    return { ok: false, kind: "bad_request", message: "That Monid endpoint is not allowed." };
  }
  const spec = MONID_ENDPOINTS[endpointId];
  try {
    const res = await fetchImpl(`${MONID_API_BASE}/v1/run`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: spec.provider,
        endpoint: spec.endpoint,
        maxCost: 0,
        input: { body },
        tag: "jobsync-find-a-person",
      }),
      signal: AbortSignal.timeout(RUN_TIMEOUT_MS),
    });
    const run = await readJson(res);
    if (res.status === 202 && typeof run?.runId === "string") return pollRun(apiKey, run.runId, fetchImpl);
    if (!res.ok) return { ok: false, ...classifyHttpError(res.status, run) };
    return finishRun(run ?? {});
  } catch (error) {
    const name = (error as { name?: string } | null)?.name;
    const timedOut = name === "TimeoutError" || name === "AbortError";
    return {
      ok: false,
      kind: "unavailable",
      message: timedOut ? "Monid took too long to answer. Try again in a minute." : "Could not reach Monid. Check the server's internet connection.",
    };
  }
}

// whoami costs nothing and proves the key before it is saved.
export async function verifyMonidKey(
  apiKey: string,
  fetchImpl: Fetch = fetch,
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const res = await fetchImpl(`${MONID_API_BASE}/v1/auth/whoami`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return { ok: true };
    if (res.status === 401 || res.status === 403) return { ok: false, message: "Monid rejected this key." };
    return { ok: false, message: `Monid answered HTTP ${res.status}. Try again later.` };
  } catch {
    return { ok: false, message: "Could not reach Monid to check the key." };
  }
}
