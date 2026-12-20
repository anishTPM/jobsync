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

const POLL_INTERVAL_MS = 2_000;
// A Retry-After up to this many seconds is a short rate limit (the email
// lookup allows 3 a minute), not the end of the day's free calls.
const SHORT_RETRY_SECONDS = 15 * 60;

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

export function classifyHttpError(
  status: number,
  body: RunBody | null,
  retryAfterSeconds: number | null = null,
): { kind: PeopleFinderErrorKind; message: string } {
  const code = errorCodeOf(body);
  if (status === 401 || status === 403) {
    return { kind: "auth", message: "Monid rejected the API key. Check it in Settings → API Keys." };
  }
  if (code === "FREE_LOOKUPS_USED") return { kind: "quota", message: QUOTA_MESSAGE };
  if (code === "RATE_LIMITED" || status === 429) {
    if (retryAfterSeconds !== null && retryAfterSeconds <= SHORT_RETRY_SECONDS) {
      const wait = retryAfterSeconds < 90 ? "a minute" : `${Math.ceil(retryAfterSeconds / 60)} minutes`;
      return { kind: "rate_limited", message: `Monid asks to slow down. Try again in ${wait}.` };
    }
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

function retryAfterOf(res: Response): number | null {
  const value = res.headers.get("retry-after");
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds);
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, Math.round((at - Date.now()) / 1000));
}

// The free endpoints answer 404 for "nobody matched" / "no email found", and
// Monid mirrors that status. That is an empty answer, not a failure, and it
// still counts towards the day's free calls.
function isNoMatch(httpStatus: number, run: RunBody | null): boolean {
  const provider = run?.providerResponse as { httpStatus?: number } | undefined;
  if (provider?.httpStatus === 404) return true;
  return httpStatus === 404 && typeof run?.runId === "string";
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
  if (provider?.httpStatus === 404) return { ok: true, output: null, costUsd };
  if (provider?.httpStatus === 429) return { ok: false, kind: "quota", message: QUOTA_MESSAGE };
  if (provider?.httpStatus && provider.httpStatus >= 400) {
    return { ok: false, kind: "unavailable", message: `The data provider behind Monid failed (HTTP ${provider.httpStatus}).` };
  }
  return { ok: true, output: run.output ?? null, costUsd };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function pollRun(apiKey: string, runId: string, timeoutMs: number, fetchImpl: Fetch): Promise<MonidRunResult> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    const res = await fetchImpl(`${MONID_API_BASE}/v1/runs/${encodeURIComponent(runId)}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(30_000),
    });
    const body = await readJson(res);
    if (isNoMatch(res.status, body)) return finishRun({ ...body, status: "COMPLETED", providerResponse: { httpStatus: 404 } });
    if (!res.ok) return { ok: false, ...classifyHttpError(res.status, body, retryAfterOf(res)) };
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
      signal: AbortSignal.timeout(spec.timeoutMs),
    });
    const run = await readJson(res);
    if (res.status === 202 && typeof run?.runId === "string") return pollRun(apiKey, run.runId, spec.timeoutMs, fetchImpl);
    if (isNoMatch(res.status, run)) return finishRun({ ...run, status: "COMPLETED", providerResponse: { httpStatus: 404 } });
    if (!res.ok) return { ok: false, ...classifyHttpError(res.status, run, retryAfterOf(res)) };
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
