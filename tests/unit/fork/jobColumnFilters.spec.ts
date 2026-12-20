// Fork addition: per-column filters on My Jobs.
import {
  EMPTY_COLUMN_FILTERS,
  countColumnFilters,
  normalizeColumnFilters,
  parseColumnFilters,
  toColumnQuery,
  writeColumnFilters,
} from "@/lib/jobs/columnFilters";
import { buildColumnConditions } from "@/lib/jobs/columnWhere";
import { UNANALYZED_MATCH_FILTER } from "@/lib/ai/jobMatch/matchResult";

describe("column filters in the URL", () => {
  it("round-trips every filter and keeps other params", () => {
    const f = {
      appliedFrom: "2026-11-01",
      appliedTo: "2026-11-30",
      title: "program manager",
      companies: ["acme", "beta, inc"],
      locations: ["pune"],
      statuses: ["applied", "interview"],
      match: ["high" as const, "none" as const],
      sources: ["linkedin"],
    };
    const params = writeColumnFilters(new URLSearchParams("status=draft&view=1"), f);
    expect(params.get("status")).toBe("draft");
    expect(parseColumnFilters(params)).toEqual(f);
    expect(countColumnFilters(f)).toBe(7);
  });

  it("drops bad values, swaps a backwards range and removes cleared keys", () => {
    const n = normalizeColumnFilters({
      appliedFrom: "2026-12-05",
      appliedTo: "2026-12-01",
      match: ["high", "bogus" as never],
      companies: ["acme", "acme", ""],
    });
    expect([n.appliedFrom, n.appliedTo]).toEqual(["2026-12-01", "2026-12-05"]);
    expect(n.match).toEqual(["high"]);
    expect(n.companies).toEqual(["acme"]);
    expect(normalizeColumnFilters({ appliedFrom: "12/01/2026" }).appliedFrom).toBe("");

    const cleared = writeColumnFilters(new URLSearchParams("f_company=a&f_title=x&keep=1"), EMPTY_COLUMN_FILTERS);
    expect(cleared.toString()).toBe("keep=1");
  });

  it("turns the day range into local midnights, To day inclusive", () => {
    const q = toColumnQuery({ ...EMPTY_COLUMN_FILTERS, appliedFrom: "2026-11-01", appliedTo: "2026-11-30" })!;
    expect(q.appliedFromIso).toBe(new Date(2026, 10, 1).toISOString());
    expect(q.appliedToIso).toBe(new Date(2026, 11, 1).toISOString());
    expect(toColumnQuery(EMPTY_COLUMN_FILTERS)).toBeUndefined();
  });
});

describe("column filter conditions", () => {
  it("builds one AND condition per active filter", () => {
    const and = buildColumnConditions({
      appliedFromIso: "2026-11-01T00:00:00.000Z",
      appliedToIso: "2026-12-01T00:00:00.000Z",
      title: " manager ",
      companies: ["acme"],
      locations: ["pune", "remote"],
      statuses: ["applied"],
      match: [],
      sources: ["linkedin"],
    });
    expect(and).toEqual([
      { appliedDate: { gte: new Date("2026-11-01T00:00:00.000Z"), lt: new Date("2026-12-01T00:00:00.000Z") } },
      { JobTitle: { label: { contains: "manager", mode: "insensitive" } } },
      { Company: { value: { in: ["acme"] } } },
      { Location: { value: { in: ["pune", "remote"] } } },
      { JobSource: { value: { in: ["linkedin"] } } },
      { Status: { value: { in: ["applied"] } } },
    ]);
  });

  it("treats a hidden pre-rank as Not scored and skips the filter when every bucket is picked", () => {
    const [high] = buildColumnConditions({ title: "", companies: [], locations: [], statuses: [], sources: [], match: ["high"] });
    expect(JSON.stringify(high)).toContain('"gte":70');
    expect(JSON.stringify(high)).toContain(JSON.stringify({ NOT: UNANALYZED_MATCH_FILTER }));
    const [none] = buildColumnConditions({ title: "", companies: [], locations: [], statuses: [], sources: [], match: ["none"] });
    expect(none).toEqual({ OR: [{ OR: [{ matchScore: null }, UNANALYZED_MATCH_FILTER] }] });
    expect(
      buildColumnConditions({ title: "", companies: [], locations: [], statuses: [], sources: [], match: ["high", "medium", "low", "none"] }),
    ).toEqual([]);
  });

  it("ignores junk sent from the client", () => {
    expect(
      buildColumnConditions({
        appliedFromIso: "not a date",
        title: 42 as never,
        companies: "acme" as never,
        locations: [1, null] as never,
        statuses: [],
        match: ["everything" as never],
        sources: [],
      }),
    ).toEqual([]);
  });
});
