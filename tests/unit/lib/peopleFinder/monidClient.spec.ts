import {
  classifyHttpError,
  extractCostUsd,
  runFreeEndpoint,
  verifyMonidKey,
} from "@/lib/peopleFinder/monidClient.server";

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const completed = (extra: Record<string, unknown> = {}) => ({
  runId: "r1",
  status: "COMPLETED",
  output: { results: [{ name: "A" }] },
  providerResponse: { httpStatus: 200 },
  cost: { value: 0, currency: "USD" },
  ...extra,
});

describe("runFreeEndpoint request", () => {
  it("posts to /v1/run with maxCost 0, the free endpoint and the body under input.body", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(200, completed()));
    const res = await runFreeEndpoint("monid_live_x", "search", { title: "Recruiter", company: "Fiserv" }, fetchImpl);

    expect(res).toEqual({ ok: true, output: { results: [{ name: "A" }] }, costUsd: 0 });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://api.monid.ai/v1/run");
    expect(init.headers.Authorization).toBe("Bearer monid_live_x");
    const sent = JSON.parse(init.body);
    expect(sent.maxCost).toBe(0);
    expect(sent.provider).toBe("sft");
    expect(sent.endpoint).toBe("/free/linkedin/search");
    expect(sent.input).toEqual({ body: { title: "Recruiter", company: "Fiserv" } });
  });

  it("refuses an endpoint that is not on the free allow-list without calling Monid", async () => {
    const fetchImpl = vi.fn();
    const res = await runFreeEndpoint("k", "person/enrich" as never, {}, fetchImpl);
    expect(res).toMatchObject({ ok: false, kind: "bad_request" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("runFreeEndpoint billing guard", () => {
  it("trips when a completed run reports any cost", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(200, completed({ cost: { amount: { value: 0.005, currency: "USD" } } })));
    const res = await runFreeEndpoint("k", "search", {}, fetchImpl);
    expect(res).toMatchObject({ ok: false, kind: "billing_guard", costUsd: 0.005 });
  });

  it("reads the cost from its usual spellings", () => {
    expect(extractCostUsd({ cost: 0.01 })).toBe(0.01);
    expect(extractCostUsd({ cost: { value: "0.02" } })).toBe(0.02);
    expect(extractCostUsd({ cost: { total: { value: 0.03 } } })).toBe(0.03);
    expect(extractCostUsd({})).toBe(0);
    expect(extractCostUsd({ cost: { value: 0, currency: "USD" } })).toBe(0);
  });
});

describe("runFreeEndpoint failures", () => {
  it.each([
    [429, { errorCode: "RATE_LIMITED" }, "quota"],
    [400, { errorCode: "MAX_COST_EXCEEDED" }, "quota"],
    [402, { message: "low balance" }, "quota"],
    [403, { errorCode: "FREE_LOOKUPS_USED" }, "auth"],
    [401, {}, "auth"],
    [400, { message: "bad field" }, "bad_request"],
    [502, {}, "unavailable"],
  ])("maps HTTP %i %j to %s", (status, body, kind) => {
    expect(classifyHttpError(status, body).kind).toBe(kind);
  });

  it("treats FREE_LOOKUPS_USED as quota on a non-auth status", () => {
    expect(classifyHttpError(400, { errorCode: "FREE_LOOKUPS_USED" }).kind).toBe("quota");
  });

  it("treats a 429 with a short Retry-After as a rate limit, not the end of the day", () => {
    expect(classifyHttpError(429, {}, 40)).toEqual({ kind: "rate_limited", message: "Monid asks to slow down. Try again in a minute." });
    expect(classifyHttpError(429, {}, 600).message).toContain("10 minutes");
    expect(classifyHttpError(429, {}, 20_000).kind).toBe("quota");
    expect(classifyHttpError(429, { errorCode: "FREE_LOOKUPS_USED" }, 30).kind).toBe("quota");
  });

  it("reads Retry-After from the response", async () => {
    const res = new Response("{}", { status: 429, headers: { "Retry-After": "20" } });
    expect(await runFreeEndpoint("k", "email", { url: "u" }, vi.fn().mockResolvedValue(res))).toMatchObject({
      ok: false,
      kind: "rate_limited",
    });
  });

  it("treats a 404 run (nobody matched) as an empty success", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      json(404, { runId: "r1", status: "FAILED", providerResponse: { httpStatus: 404 }, cost: { value: 0 } }),
    );
    expect(await runFreeEndpoint("k", "search", {}, fetchImpl)).toEqual({ ok: true, output: null, costUsd: 0 });
  });

  it("still trips the billing guard on a 404 run that reports a cost", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(404, { runId: "r1", providerResponse: { httpStatus: 404 }, cost: { value: 0.02 } }));
    expect(await runFreeEndpoint("k", "email", {}, fetchImpl)).toMatchObject({ ok: false, kind: "billing_guard" });
  });

  it("treats a 404 without a run (unknown endpoint) as a bad request", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(404, { code: "NOT_FOUND", message: "no such endpoint" }));
    expect(await runFreeEndpoint("k", "search", {}, fetchImpl)).toMatchObject({ ok: false, kind: "bad_request" });
  });

  it("treats a BLOCKED run as quota, not success", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(200, { status: "BLOCKED", reason: "cap", cost: { value: 0 } }));
    expect(await runFreeEndpoint("k", "search", {}, fetchImpl)).toMatchObject({ ok: false, kind: "quota" });
  });

  it("treats a provider 429 inside a completed run as quota", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(200, completed({ providerResponse: { httpStatus: 429 } })));
    expect(await runFreeEndpoint("k", "search", {}, fetchImpl)).toMatchObject({ ok: false, kind: "quota" });
  });

  it("reports a network failure as unavailable", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    expect(await runFreeEndpoint("k", "search", {}, fetchImpl)).toMatchObject({ ok: false, kind: "unavailable" });
  });
});

describe("runFreeEndpoint async runs", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("polls a 202 run until it completes", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json(202, { runId: "r9", status: "READY" }))
      .mockResolvedValueOnce(json(200, { runId: "r9", status: "RUNNING" }))
      .mockResolvedValueOnce(json(200, completed({ runId: "r9" })));

    const pending = runFreeEndpoint("k", "search", {}, fetchImpl);
    await vi.runAllTimersAsync();
    expect(await pending).toMatchObject({ ok: true });
    expect(fetchImpl.mock.calls[1][0]).toBe("https://api.monid.ai/v1/runs/r9");
  });
});

describe("verifyMonidKey", () => {
  it("accepts a key whoami accepts and rejects a 401", async () => {
    expect(await verifyMonidKey("k", vi.fn().mockResolvedValue(json(200, {})))).toEqual({ ok: true });
    expect(await verifyMonidKey("k", vi.fn().mockResolvedValue(json(401, {})))).toMatchObject({ ok: false });
  });
});
