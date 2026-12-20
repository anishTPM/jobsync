import { normalizeLinkedinUrl, parseEmail, parsePeople, personKey } from "@/lib/peopleFinder/parsePeople";

describe("normalizeLinkedinUrl", () => {
  it("reduces profile URL variants to one canonical form", () => {
    expect(normalizeLinkedinUrl("http://in.linkedin.com/in/Priya-S/?trk=x")).toBe("https://www.linkedin.com/in/priya-s");
    expect(normalizeLinkedinUrl("linkedin.com/in/priya-s#about")).toBe("https://www.linkedin.com/in/priya-s");
  });

  it("returns null for anything that is not a profile URL", () => {
    expect(normalizeLinkedinUrl("https://www.linkedin.com/company/fiserv")).toBeNull();
    expect(normalizeLinkedinUrl("")).toBeNull();
    expect(normalizeLinkedinUrl(null)).toBeNull();
  });
});

describe("parsePeople", () => {
  it("reads a list nested under a results key with common field names", () => {
    const people = parsePeople({
      results: [
        {
          fullName: "Priya Sharma",
          headline: "Senior Talent Acquisition Partner",
          companyName: "Fiserv",
          location: "Pune, India",
          profileUrl: "https://www.linkedin.com/in/priya-sharma-123/",
          profilePicture: "https://cdn.example/p.jpg",
        },
      ],
    });
    expect(people).toEqual([
      {
        key: "https://www.linkedin.com/in/priya-sharma-123",
        name: "Priya Sharma",
        headline: "Senior Talent Acquisition Partner",
        company: "Fiserv",
        location: "Pune, India",
        linkedinUrl: "https://www.linkedin.com/in/priya-sharma-123",
        photoUrl: "https://cdn.example/p.jpg",
      },
    ]);
  });

  it("builds a name from first and last name and reads nested objects", () => {
    const [person] = parsePeople([
      { firstName: "Arjun", lastName: "Rao", company: { name: "Fiserv" }, location: { name: "Bengaluru" } },
    ]);
    expect(person.name).toBe("Arjun Rao");
    expect(person.company).toBe("Fiserv");
    expect(person.location).toBe("Bengaluru");
    expect(person.key).toBe("arjun rao|fiserv");
  });

  it("drops rows without a name and duplicate people", () => {
    const people = parsePeople({
      data: {
        people: [
          { headline: "No name here" },
          { name: "Asha K", linkedinUrl: "https://linkedin.com/in/asha" },
          { name: "Asha K.", linkedinUrl: "https://www.linkedin.com/in/asha/" },
        ],
      },
    });
    expect(people.map((p) => p.name)).toEqual(["Asha K"]);
  });

  it("returns an empty list for output it cannot read", () => {
    expect(parsePeople(null)).toEqual([]);
    expect(parsePeople("text")).toEqual([]);
    expect(parsePeople({ message: "none" })).toEqual([]);
  });
});

describe("personKey", () => {
  it("prefers the LinkedIn URL and otherwise folds case and accents", () => {
    expect(personKey("X", "Y", "https://www.linkedin.com/in/x")).toBe("https://www.linkedin.com/in/x");
    expect(personKey("José  Núñez", "ACME", null)).toBe("jose nunez|acme");
  });
});

describe("parseEmail", () => {
  it("reads an email and its verified flag", () => {
    expect(parseEmail({ email: "a.b@fiserv.com", verified: true })).toEqual({ email: "a.b@fiserv.com", verified: true });
    expect(parseEmail({ results: [{ workEmail: "c@x.io", status: "unverified" }] })).toEqual({ email: "c@x.io", verified: false });
  });

  it("returns null when there is no valid email", () => {
    expect(parseEmail({ email: "not-an-email" })).toBeNull();
    expect(parseEmail({})).toBeNull();
  });
});
