import {
  buildOutreachPrompt,
  buildPlanPrompt,
  cleanOutreachNote,
  extractJson,
  parsePlan,
  parseRanking,
  type JobContext,
} from "@/lib/peopleFinder/prompts";

const job: JobContext = {
  jobTitle: "Senior Product Manager, Payments",
  company: "Fiserv",
  location: "Pune",
  description: "Own the card issuing roadmap. Work with the Payments engineering team.",
};

describe("extractJson", () => {
  it("reads JSON from a fenced block or surrounding prose", () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Sure! {"a":2} hope that helps')).toEqual({ a: 2 });
  });

  it("returns null for broken JSON", () => {
    expect(extractJson("{not json")).toBeNull();
    expect(extractJson("no braces")).toBeNull();
  });
});

describe("parsePlan", () => {
  it("keeps the model's queries but takes company and location from the job", () => {
    const plan = parsePlan(
      JSON.stringify({
        company: "Invented Corp",
        queries: [
          { role: "recruiter", title: "Talent Acquisition", why: "screens applicants" },
          { role: "hiring_manager", title: "Director Product", keywords: "payments" },
        ],
      }),
      job,
    );
    expect(plan.source).toBe("ai");
    expect(plan.company).toBe("Fiserv");
    expect(plan.location).toBe("Pune");
    expect(plan.queries.map((q) => q.title)).toEqual(["Talent Acquisition", "Director Product"]);
  });

  it("caps the plan at three queries and removes duplicates", () => {
    const q = { role: "peer", title: "Product Manager" };
    const plan = parsePlan(
      JSON.stringify({
        queries: [q, q, { role: "recruiter", title: "Recruiter" }, { role: "team_lead", title: "Lead PM" }, { role: "peer", title: "APM" }],
      }),
      job,
    );
    expect(plan.queries.map((x) => x.title)).toEqual(["Product Manager", "Recruiter", "Lead PM"]);
  });

  it("maps an unknown role to other instead of failing", () => {
    const plan = parsePlan('{"queries":[{"role":"ceo","title":"Chief Executive"}]}', job);
    expect(plan.queries[0].role).toBe("other");
  });

  it("falls back to the standard plan when the reply is unusable", () => {
    const plan = parsePlan("I cannot help with that", job);
    expect(plan.source).toBe("default");
    expect(plan.queries.map((q) => q.role)).toEqual(["recruiter", "hiring_manager", "peer"]);
    expect(plan.queries[2].title).toBe("Senior Product Manager");
    expect(plan.queries.every((q) => !q.keywords)).toBe(true);
  });
});

describe("parseRanking", () => {
  it("returns ranks for valid indexes only, once each", () => {
    const ranks = parseRanking(
      JSON.stringify({
        ranked: [
          { i: 0, role: "recruiter", score: 91.6, reason: "TA at Fiserv" },
          { i: 0, role: "peer", score: 10, reason: "dup" },
          { i: 9, role: "peer", score: 50, reason: "out of range" },
        ],
      }),
      2,
    );
    expect(ranks?.size).toBe(1);
    expect(ranks?.get(0)).toEqual({ suggestedRole: "recruiter", score: 92, reason: "TA at Fiserv" });
  });

  it("returns null when nothing usable came back", () => {
    expect(parseRanking("nope", 3)).toBeNull();
    expect(parseRanking('{"ranked":[]}', 3)).toBeNull();
    expect(parseRanking('{"ranked":[{"i":0,"role":"peer","score":500}]}', 3)).toBeNull();
  });
});

describe("prompt builders", () => {
  it("truncates a long description in the plan prompt", () => {
    const prompt = buildPlanPrompt({ ...job, description: "x".repeat(10_000) });
    expect(prompt.length).toBeLessThan(4_300);
  });

  it("gives the outreach prompt only job and person facts", () => {
    const prompt = buildOutreachPrompt(job, { name: "Priya", headline: null, company: "Fiserv" }, "hiring_manager");
    expect(prompt).toContain("Their headline: not known");
    expect(prompt).toContain("hiring manager");
  });

  it("cleans a note: strips think tags and quotes, caps the length", () => {
    expect(cleanOutreachNote('<think>plan</think>"Hi Priya, [your one-line background]."')).toBe(
      "Hi Priya, [your one-line background].",
    );
    expect(cleanOutreachNote("y".repeat(400))).toHaveLength(300);
  });
});
