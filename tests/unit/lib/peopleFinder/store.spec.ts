import db from "@/lib/db";
import {
  cacheKeyFor,
  getDisabledReason,
  getQuota,
  markExhausted,
  nextUtcMidnight,
  readCache,
  reserveCall,
  resolveMonidKey,
  setDisabledReason,
  utcDay,
} from "@/lib/peopleFinder/store.server";

vi.mock("@/lib/db", () => ({
  default: {
    apiKey: { findUnique: vi.fn() },
    peopleFinderUsage: { findMany: vi.fn(), upsert: vi.fn(), updateMany: vi.fn() },
    peopleFinderCache: { findUnique: vi.fn(), upsert: vi.fn() },
    userSettings: { findUnique: vi.fn(), upsert: vi.fn() },
  },
}));

vi.mock("@/lib/encryption", () => ({ decrypt: (value: string) => `decrypted:${value}` }));

const usage = vi.mocked(db.peopleFinderUsage);
const NOW = new Date("2026-12-20T22:30:00Z");

describe("UTC day helpers", () => {
  it("uses the UTC date and the next UTC midnight", () => {
    expect(utcDay(NOW)).toBe("2026-12-20");
    expect(nextUtcMidnight(NOW).toISOString()).toBe("2026-12-21T00:00:00.000Z");
  });
});

describe("resolveMonidKey", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("prefers the saved, encrypted key", async () => {
    vi.mocked(db.apiKey.findUnique).mockResolvedValue({ encryptedKey: "abc", iv: "iv" } as never);
    expect(await resolveMonidKey("u1")).toEqual({ key: "decrypted:abc", source: "settings" });
    expect(db.apiKey.findUnique).toHaveBeenCalledWith({
      where: { userId_provider: { userId: "u1", provider: "monid" } },
    });
  });

  it("falls back to MONID_API_KEY, then to nothing", async () => {
    vi.mocked(db.apiKey.findUnique).mockResolvedValue(null);
    vi.stubEnv("MONID_API_KEY", "env-key");
    expect(await resolveMonidKey("u1")).toEqual({ key: "env-key", source: "env" });
    vi.stubEnv("MONID_API_KEY", "");
    expect(await resolveMonidKey("u1")).toBeNull();
  });
});

describe("daily counters", () => {
  it("reports used and left per endpoint against the local limit of 28", async () => {
    usage.findMany.mockResolvedValue([{ endpoint: "search", count: 5 }] as never);
    const quota = await getQuota("u1", NOW);
    expect(quota.search).toEqual({ used: 5, limit: 28, left: 23 });
    expect(quota.email).toEqual({ used: 0, limit: 28, left: 28 });
    expect(usage.findMany).toHaveBeenCalledWith({ where: { userId: "u1", day: "2026-12-20" } });
  });

  it("reserves a call while under the limit", async () => {
    usage.upsert.mockResolvedValue({ count: 28 } as never);
    expect(await reserveCall("u1", "search", NOW)).toBe(true);
    expect(usage.updateMany).not.toHaveBeenCalled();
  });

  it("refuses and gives the call back once past the limit", async () => {
    usage.upsert.mockResolvedValue({ count: 29 } as never);
    expect(await reserveCall("u1", "search", NOW)).toBe(false);
    expect(usage.updateMany).toHaveBeenCalledWith({
      where: { userId: "u1", endpoint: "search", day: "2026-12-20", count: { gt: 0 } },
      data: { count: { decrement: 1 } },
    });
  });

  it("marks the day exhausted at Monid's full free limit", async () => {
    await markExhausted("u1", "email", NOW);
    expect(usage.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { count: 30 }, create: expect.objectContaining({ count: 30 }) }),
    );
  });
});

describe("cache", () => {
  it("builds the same key regardless of field order and case", () => {
    expect(cacheKeyFor("search", { title: "Recruiter", company: "Fiserv" })).toBe(
      cacheKeyFor("search", { company: "fiserv ", title: "recruiter" }),
    );
    expect(cacheKeyFor("search", { title: "A" })).not.toBe(cacheKeyFor("email", { title: "A" }));
  });

  it("returns a fresh entry and ignores one older than seven days", async () => {
    const cache = vi.mocked(db.peopleFinderCache.findUnique);
    cache.mockResolvedValueOnce({ payload: "[1]", createdAt: new Date("2026-12-15T00:00:00Z") } as never);
    expect(await readCache("u1", "k", NOW)).toEqual([1]);
    cache.mockResolvedValueOnce({ payload: "[1]", createdAt: new Date("2026-12-10T00:00:00Z") } as never);
    expect(await readCache("u1", "k", NOW)).toBeNull();
  });
});

describe("billing guard switch", () => {
  it("stores the reason without dropping other settings", async () => {
    vi.mocked(db.userSettings.findUnique).mockResolvedValue({ settings: '{"ai":{"provider":"gemini"}}' } as never);
    await setDisabledReason("u1", "charged");
    const saved = JSON.parse(vi.mocked(db.userSettings.upsert).mock.calls[0][0].update.settings as string);
    expect(saved.ai).toEqual({ provider: "gemini" });
    expect(saved.peopleFinder.disabledReason).toBe("charged");
  });

  it("reads the reason back, or null", async () => {
    vi.mocked(db.userSettings.findUnique).mockResolvedValueOnce({ settings: '{"peopleFinder":{"disabledReason":"x"}}' } as never);
    expect(await getDisabledReason("u1")).toBe("x");
    vi.mocked(db.userSettings.findUnique).mockResolvedValueOnce(null);
    expect(await getDisabledReason("u1")).toBeNull();
  });
});
