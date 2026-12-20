import db from "@/lib/db";
import { searchPeopleForJob } from "@/lib/peopleFinder/search.server";
import { runFreeEndpoint } from "@/lib/peopleFinder/monidClient.server";
import { runPeopleFinderAi } from "@/lib/peopleFinder/ai.server";
import * as store from "@/lib/peopleFinder/store.server";
import type { SearchQuery } from "@/models/peopleFinder.model";

vi.mock("@/lib/db", () => ({
  default: {
    contact: { findMany: vi.fn() },
    jobContact: { findMany: vi.fn() },
  },
}));
vi.mock("@/lib/peopleFinder/monidClient.server", () => ({ runFreeEndpoint: vi.fn() }));
vi.mock("@/lib/peopleFinder/ai.server", () => ({ runPeopleFinderAi: vi.fn() }));
vi.mock("@/lib/peopleFinder/store.server", () => ({
  cacheKeyFor: vi.fn((_e: string, body: Record<string, string>) => body.title),
  readCache: vi.fn(),
  writeCache: vi.fn(),
  reserveCall: vi.fn(),
  releaseCall: vi.fn(),
  markExhausted: vi.fn(),
  setDisabledReason: vi.fn(),
}));

const run = vi.mocked(runFreeEndpoint);
const ai = vi.mocked(runPeopleFinderAi);
const s = vi.mocked(store);

const job = { jobTitle: "Product Manager", company: "Fiserv", location: "Pune", description: "Payments" };
const q = (title: string, role: SearchQuery["role"] = "recruiter"): SearchQuery => ({ role, title });
const input = (queries: SearchQuery[]) => ({ userId: "u1", apiKey: "k", jobId: "j1", job, queries });

const output = (...names: string[]) => ({
  results: names.map((name) => ({ name, headline: "Recruiter", company: "Fiserv", linkedinUrl: `https://linkedin.com/in/${name}` })),
});

beforeEach(() => {
  s.readCache.mockResolvedValue(null);
  s.reserveCall.mockResolvedValue(true);
  vi.mocked(db.contact.findMany).mockResolvedValue([]);
  vi.mocked(db.jobContact.findMany).mockResolvedValue([]);
  ai.mockRejectedValue(new Error("no model"));
});

describe("searchPeopleForJob", () => {
  it("uses the cache before spending a free call", async () => {
    s.readCache.mockResolvedValueOnce([
      { key: "x", name: "Cached", headline: null, company: "Fiserv", location: null, linkedinUrl: null, photoUrl: null },
    ]);
    const res = await searchPeopleForJob(input([q("Recruiter")]));
    expect(res).toMatchObject({ success: true, fromCache: 1, callsUsed: 0 });
    expect(s.reserveCall).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  it("merges people across queries, caches each answer and keyword-ranks when the model fails", async () => {
    run.mockResolvedValueOnce({ ok: true, output: output("a", "b"), costUsd: 0 });
    run.mockResolvedValueOnce({ ok: true, output: output("b", "c"), costUsd: 0 });
    const res = await searchPeopleForJob(input([q("Recruiter"), q("Manager", "hiring_manager")]));
    if (!res.success) throw new Error(res.message);
    expect(res.people.map((p) => p.name).sort()).toEqual(["a", "b", "c"]);
    expect(res.callsUsed).toBe(2);
    expect(res.rankedBy).toBe("keywords");
    expect(s.writeCache).toHaveBeenCalledTimes(2);
  });

  it("uses the model's ranking when it parses", async () => {
    run.mockResolvedValueOnce({ ok: true, output: output("a", "b"), costUsd: 0 });
    ai.mockResolvedValueOnce('{"ranked":[{"i":0,"role":"peer","score":10,"reason":"r0"},{"i":1,"role":"recruiter","score":95,"reason":"r1"}]}');
    const res = await searchPeopleForJob(input([q("Recruiter")]));
    if (!res.success) throw new Error(res.message);
    expect(res.rankedBy).toBe("ai");
    expect(res.people[0]).toMatchObject({ name: "b", score: 95, suggestedRole: "recruiter", reason: "r1" });
  });

  it("marks people already saved and already on this job", async () => {
    run.mockResolvedValueOnce({ ok: true, output: output("a"), costUsd: 0 });
    vi.mocked(db.contact.findMany).mockResolvedValue([
      { id: "c1", name: "a", linkedinUrl: "https://www.linkedin.com/in/a", Company: null },
    ] as never);
    vi.mocked(db.jobContact.findMany).mockResolvedValue([{ contactId: "c1" }] as never);
    const res = await searchPeopleForJob(input([q("Recruiter")]));
    if (!res.success) throw new Error(res.message);
    expect(res.people[0]).toMatchObject({ existingContactId: "c1", alreadyOnJob: true });
    expect(db.contact.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { createdBy: "u1" } }));
  });

  it("skips a query when the local daily limit is reached, without calling Monid", async () => {
    s.reserveCall.mockResolvedValue(false);
    const res = await searchPeopleForJob(input([q("Recruiter")]));
    expect(res).toMatchObject({ success: false, kind: "quota" });
    expect(run).not.toHaveBeenCalled();
  });

  it("gives a failed call back, and marks the day exhausted when Monid says so", async () => {
    run.mockResolvedValueOnce({ ok: false, kind: "unavailable", message: "down" });
    run.mockResolvedValueOnce({ ok: false, kind: "quota", message: "used up" });
    const res = await searchPeopleForJob(input([q("Recruiter"), q("Manager")]));
    expect(s.releaseCall).toHaveBeenCalledTimes(1);
    expect(s.markExhausted).toHaveBeenCalledWith("u1", "search");
    expect(res).toMatchObject({ success: false, kind: "quota" });
  });

  it("stops everything and switches the feature off when a call was charged", async () => {
    run.mockResolvedValueOnce({ ok: false, kind: "billing_guard", message: "charged $0.005", costUsd: 0.005 });
    const res = await searchPeopleForJob(input([q("Recruiter"), q("Manager")]));
    expect(res).toMatchObject({ success: false, kind: "billing_guard" });
    expect(s.setDisabledReason).toHaveBeenCalledWith("u1", "charged $0.005");
    expect(run).toHaveBeenCalledTimes(1);
    expect(s.releaseCall).not.toHaveBeenCalled();
  });

  it("stops on a rejected key", async () => {
    run.mockResolvedValueOnce({ ok: false, kind: "auth", message: "bad key" });
    const res = await searchPeopleForJob(input([q("Recruiter"), q("Manager")]));
    expect(res).toMatchObject({ success: false, kind: "auth" });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("never runs more than three queries", async () => {
    run.mockResolvedValue({ ok: true, output: output(), costUsd: 0 });
    await searchPeopleForJob(input([q("A1"), q("A2"), q("A3"), q("A4")]));
    expect(run).toHaveBeenCalledTimes(3);
  });
});
