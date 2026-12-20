import { buildContactIndex, matchContact } from "@/lib/peopleFinder/dedupe";
import { guessRole, keywordRank } from "@/lib/peopleFinder/rank";
import type { FoundPerson } from "@/models/peopleFinder.model";

describe("contact de-duplication", () => {
  const index = buildContactIndex([
    { id: "c1", name: "Priya Sharma", linkedinUrl: "https://in.linkedin.com/in/Priya-S/", companyLabel: null },
    { id: "c2", name: "Arjun Rao", linkedinUrl: null, companyLabel: "Fiserv" },
    { id: "c3", name: "No Company", linkedinUrl: null, companyLabel: null },
  ]);

  it("matches by normalized LinkedIn URL", () => {
    const match = matchContact(
      { name: "P. Sharma", company: "Other", linkedinUrl: "https://www.linkedin.com/in/priya-s" },
      index,
      new Set(),
    );
    expect(match).toEqual({ existingContactId: "c1", alreadyOnJob: false });
  });

  it("matches by name plus company, ignoring case", () => {
    const match = matchContact({ name: "arjun  RAO", company: "FISERV", linkedinUrl: null }, index, new Set(["c2"]));
    expect(match).toEqual({ existingContactId: "c2", alreadyOnJob: true });
  });

  it("never matches on name alone", () => {
    expect(matchContact({ name: "No Company", company: null, linkedinUrl: null }, index, new Set())).toEqual({
      existingContactId: null,
      alreadyOnJob: false,
    });
    expect(matchContact({ name: "Arjun Rao", company: "Visa", linkedinUrl: null }, index, new Set()).existingContactId).toBeNull();
  });
});

describe("keyword ranking", () => {
  const person = (headline: string | null, company: string | null = "Fiserv", location: string | null = "Pune, India"): FoundPerson => ({
    key: "k",
    name: "N",
    headline,
    company,
    location,
    linkedinUrl: null,
    photoUrl: null,
  });
  const ctx = { company: "Fiserv", location: "Pune", jobTitle: "Senior Product Manager" };

  it("guesses roles from the headline", () => {
    expect(guessRole("Talent Acquisition Lead")).toBe("recruiter");
    expect(guessRole("Director, Product Management")).toBe("hiring_manager");
    expect(guessRole("Principal Engineer")).toBe("team_lead");
    expect(guessRole("Software Engineer")).toBe("peer");
    expect(guessRole(null)).toBe("other");
  });

  it("scores a recruiter at the company in the same city highest", () => {
    const recruiter = keywordRank(person("Technical Recruiter"), ctx);
    const outsider = keywordRank(person("Technical Recruiter", "Visa", "London"), ctx);
    expect(recruiter.score).toBeGreaterThan(outsider.score);
    expect(recruiter.reason).toContain("works at Fiserv");
    expect(recruiter.reason).toContain("same location");
  });

  it("never scores above 100", () => {
    expect(keywordRank(person("Senior Product Manager, Head of Talent"), ctx).score).toBeLessThanOrEqual(100);
  });
});
