import prisma from "@/lib/db";
import { getCurrentUser } from "@/utils/user.utils";
import {
  addFoundPerson,
  findPersonEmail,
  getPeopleFinderStatus,
  planPeopleSearch,
  searchPeople,
} from "@/actions/peopleFinder.actions";
import { runPeopleFinderAi } from "@/lib/peopleFinder/ai.server";
import { runFreeEndpoint } from "@/lib/peopleFinder/monidClient.server";
import { searchPeopleForJob } from "@/lib/peopleFinder/search.server";
import * as store from "@/lib/peopleFinder/store.server";
import { resolveContactRole } from "@/lib/jobs/resolve";

vi.mock("@/utils/user.utils", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/db", () => ({
  default: {
    job: { findFirst: vi.fn() },
    contact: { count: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
    jobContact: { create: vi.fn() },
  },
}));
vi.mock("@/lib/jobs/resolve", () => ({ resolveContactRole: vi.fn() }));
vi.mock("@/lib/peopleFinder/ai.server", () => ({ runPeopleFinderAi: vi.fn() }));
vi.mock("@/lib/peopleFinder/monidClient.server", () => ({ runFreeEndpoint: vi.fn() }));
vi.mock("@/lib/peopleFinder/search.server", () => ({ searchPeopleForJob: vi.fn() }));
vi.mock("@/lib/peopleFinder/store.server", () => ({
  getDisabledReason: vi.fn(),
  getQuota: vi.fn(),
  markExhausted: vi.fn(),
  nextUtcMidnight: vi.fn(() => new Date("2026-12-21T00:00:00Z")),
  releaseCall: vi.fn(),
  reserveCall: vi.fn(),
  resolveMonidKey: vi.fn(),
  setDisabledReason: vi.fn(),
}));

const user = vi.mocked(getCurrentUser);
const s = vi.mocked(store);
const jobRow = {
  id: "j1",
  description: "<p>Lead the <b>payments</b> roadmap</p>",
  companyId: "co1",
  JobTitle: { label: "Product Manager" },
  Company: { label: "Fiserv" },
  Location: { label: "Pune" },
};
const person = { name: "Priya Sharma", headline: "Recruiter", company: "Fiserv India", location: "Pune", linkedinUrl: "https://in.linkedin.com/in/Priya/" };
const query = [{ role: "recruiter", title: "Recruiter" }];

beforeEach(() => {
  user.mockResolvedValue({ id: "u1" } as never);
  vi.mocked(prisma.job.findFirst).mockResolvedValue(jobRow as never);
  s.getDisabledReason.mockResolvedValue(null);
  s.resolveMonidKey.mockResolvedValue({ key: "k", source: "settings" });
  s.getQuota.mockResolvedValue({ search: { used: 0, limit: 28, left: 28 }, email: { used: 0, limit: 28, left: 28 } });
  s.reserveCall.mockResolvedValue(true);
  vi.mocked(resolveContactRole).mockResolvedValue({ id: "role1", label: "Recruiter", created: false });
});

describe("unauthenticated", () => {
  it("every action returns the Not authenticated envelope", async () => {
    user.mockResolvedValue(null);
    for (const res of await Promise.all([
      getPeopleFinderStatus(),
      planPeopleSearch("j1"),
      searchPeople("j1", query),
      findPersonEmail(person),
      addFoundPerson({ jobId: "j1", role: "recruiter", person }),
    ])) {
      expect(res).toEqual({ success: false, message: "Not authenticated" });
    }
  });
});

describe("planPeopleSearch", () => {
  it("loads only the caller's job and sends the model plain text", async () => {
    vi.mocked(runPeopleFinderAi).mockResolvedValue('{"queries":[{"role":"recruiter","title":"Talent Acquisition"}]}');
    const res = await planPeopleSearch("j1");
    expect(prisma.job.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "j1", userId: "u1" } }));
    expect(vi.mocked(runPeopleFinderAi).mock.calls[0][0].prompt).toContain("Lead the payments roadmap");
    expect(res).toMatchObject({ success: true, plan: { source: "ai", company: "Fiserv" } });
  });

  it("returns the standard plan with a note when the model fails", async () => {
    vi.mocked(runPeopleFinderAi).mockRejectedValue(new Error("No AI model is selected."));
    const res = await planPeopleSearch("j1");
    expect(res).toMatchObject({ success: true, plan: { source: "default" } });
    expect((res as { note: string }).note).toContain("No AI model is selected.");
  });

  it("refuses a job the caller does not own", async () => {
    vi.mocked(prisma.job.findFirst).mockResolvedValue(null);
    expect(await planPeopleSearch("other")).toEqual({ success: false, message: "Job not found" });
  });
});

describe("searchPeople", () => {
  it("asks for a key before calling Monid", async () => {
    s.resolveMonidKey.mockResolvedValue(null);
    expect(await searchPeople("j1", query)).toMatchObject({ success: false, kind: "no_key" });
    expect(searchPeopleForJob).not.toHaveBeenCalled();
  });

  it("stays off while the billing guard is tripped", async () => {
    s.getDisabledReason.mockResolvedValue("charged");
    expect(await searchPeople("j1", query)).toMatchObject({ success: false, kind: "disabled", message: "charged" });
    expect(searchPeopleForJob).not.toHaveBeenCalled();
  });

  it("rejects malformed or oversized query lists", async () => {
    expect((await searchPeople("j1", [])).success).toBe(false);
    expect((await searchPeople("j1", [{ role: "boss", title: "X" }])).success).toBe(false);
    expect((await searchPeople("j1", Array(4).fill(query[0]))).success).toBe(false);
    expect(searchPeopleForJob).not.toHaveBeenCalled();
  });

  it("drops the location when the user unticks it", async () => {
    vi.mocked(searchPeopleForJob).mockResolvedValue({ success: true, people: [], rankedBy: "keywords", callsUsed: 0, fromCache: 0, skipped: [] });
    await searchPeople("j1", query, { useLocation: false });
    expect(vi.mocked(searchPeopleForJob).mock.calls[0][0].job.location).toBeNull();
    await searchPeople("j1", query);
    expect(vi.mocked(searchPeopleForJob).mock.calls[1][0].job.location).toBe("Pune");
  });

  it("returns results with fresh quota", async () => {
    vi.mocked(searchPeopleForJob).mockResolvedValue({ success: true, people: [], rankedBy: "keywords", callsUsed: 1, fromCache: 0, skipped: [] });
    const res = await searchPeople("j1", query);
    expect(res).toMatchObject({ success: true, callsUsed: 1, status: { hasKey: true, quota: { search: { left: 28 } } } });
  });
});

describe("findPersonEmail", () => {
  it("refuses at the local limit without calling Monid", async () => {
    s.reserveCall.mockResolvedValue(false);
    expect(await findPersonEmail(person)).toMatchObject({ success: false, kind: "quota" });
    expect(runFreeEndpoint).not.toHaveBeenCalled();
  });

  it("sends only the normalized profile URL and returns the email", async () => {
    vi.mocked(runFreeEndpoint).mockResolvedValue({ ok: true, output: { email: "p@fiserv.com", verified: true }, costUsd: 0 });
    expect(await findPersonEmail(person)).toEqual({ success: true, email: "p@fiserv.com", verified: true });
    expect(vi.mocked(runFreeEndpoint).mock.calls[0][2]).toEqual({ url: "https://www.linkedin.com/in/priya" });
  });

  it("needs a LinkedIn link and spends nothing without one", async () => {
    expect(await findPersonEmail({ ...person, linkedinUrl: null })).toMatchObject({ success: false, kind: "bad_request" });
    expect(s.reserveCall).not.toHaveBeenCalled();
  });

  it("keeps the call when no email was found (Monid still counts it)", async () => {
    vi.mocked(runFreeEndpoint).mockResolvedValue({ ok: true, output: null, costUsd: 0 });
    expect(await findPersonEmail(person)).toEqual({ success: true, email: null, verified: null });
    expect(s.releaseCall).not.toHaveBeenCalled();
  });

  it("gives a rate-limited lookup back without ending the day", async () => {
    vi.mocked(runFreeEndpoint).mockResolvedValue({ ok: false, kind: "rate_limited", message: "slow down" });
    await findPersonEmail(person);
    expect(s.releaseCall).toHaveBeenCalledWith("u1", "email");
    expect(s.markExhausted).not.toHaveBeenCalled();
  });

  it("gives a failed lookup back and switches off on a charge", async () => {
    vi.mocked(runFreeEndpoint).mockResolvedValueOnce({ ok: false, kind: "unavailable", message: "down" });
    await findPersonEmail(person);
    expect(s.releaseCall).toHaveBeenCalledWith("u1", "email");
    vi.mocked(runFreeEndpoint).mockResolvedValueOnce({ ok: false, kind: "billing_guard", message: "charged" });
    await findPersonEmail(person);
    expect(s.setDisabledReason).toHaveBeenCalledWith("u1", "charged");
  });
});

describe("addFoundPerson", () => {
  it("creates a tagged contact at the job's company and links it with the role", async () => {
    vi.mocked(prisma.contact.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.contact.create).mockResolvedValue({ id: "c9" } as never);
    vi.mocked(prisma.jobContact.create).mockResolvedValue({} as never);

    const res = await addFoundPerson({ jobId: "j1", role: "recruiter", email: "p@fiserv.com", person });
    expect(res).toEqual({ success: true, contactId: "c9", created: true });

    expect(resolveContactRole).toHaveBeenCalledWith("Recruiter", "u1");
    const data = vi.mocked(prisma.contact.create).mock.calls[0][0].data;
    expect(data).toMatchObject({
      name: "Priya Sharma",
      linkedinUrl: "https://www.linkedin.com/in/priya",
      email: "p@fiserv.com",
      companyId: "co1",
      roleId: "role1",
      createdBy: "u1",
    });
    expect(data.notes).toContain("Found with Find a person (Monid search)");
    expect(prisma.jobContact.create).toHaveBeenCalledWith({ data: { jobId: "j1", contactId: "c9", roleId: "role1" } });
  });

  it("does not attach a company that differs from the job's", async () => {
    vi.mocked(prisma.contact.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.contact.create).mockResolvedValue({ id: "c9" } as never);
    await addFoundPerson({ jobId: "j1", role: "peer", person: { ...person, company: "Visa" } });
    expect(vi.mocked(prisma.contact.create).mock.calls[0][0].data.companyId).toBeNull();
  });

  it("reuses a contact with the same LinkedIn URL instead of duplicating", async () => {
    vi.mocked(prisma.contact.findFirst).mockResolvedValue({ id: "c1" } as never);
    const res = await addFoundPerson({ jobId: "j1", role: "recruiter", person });
    expect(res).toEqual({ success: true, contactId: "c1", created: false });
    expect(prisma.contact.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { createdBy: "u1", linkedinUrl: "https://www.linkedin.com/in/priya" } }),
    );
    expect(prisma.contact.create).not.toHaveBeenCalled();
  });

  it("refuses to link someone else's contact", async () => {
    vi.mocked(prisma.contact.count).mockResolvedValue(0);
    expect(await addFoundPerson({ jobId: "j1", role: "recruiter", existingContactId: "theirs", person })).toEqual({
      success: false,
      message: "Contact not found",
    });
    expect(prisma.jobContact.create).not.toHaveBeenCalled();
  });

  it("explains when the person already holds this role on the job", async () => {
    vi.mocked(prisma.contact.count).mockResolvedValue(1);
    vi.mocked(prisma.jobContact.create).mockRejectedValue(Object.assign(new Error("dup"), { code: "P2002" }));
    const res = await addFoundPerson({ jobId: "j1", role: "recruiter", existingContactId: "c1", person });
    expect(res).toEqual({ success: false, message: "Priya Sharma is already on this job as Recruiter." });
  });
});
