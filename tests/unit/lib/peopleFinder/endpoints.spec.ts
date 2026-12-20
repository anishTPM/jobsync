import { buildEmailBody, buildSearchBody, isAllowedEndpoint, MONID_ENDPOINTS, usableLocation } from "@/lib/peopleFinder/endpoints";

describe("Monid endpoint allow-list", () => {
  it("holds only the two free sft endpoints", () => {
    expect(MONID_ENDPOINTS).toEqual({
      search: expect.objectContaining({ provider: "sft", endpoint: "/free/linkedin/search" }),
      email: expect.objectContaining({ provider: "sft", endpoint: "/free/people/enrich" }),
    });
    expect(isAllowedEndpoint("search")).toBe(true);
    expect(isAllowedEndpoint("toString")).toBe(false);
    expect(isAllowedEndpoint("profile")).toBe(false);
  });
});

describe("buildSearchBody", () => {
  it("sends Monid's fields, asks for 10 people and clips to Monid's limits", () => {
    expect(buildSearchBody({ title: " Recruiter ", company: "Fiserv", location: "Pune", keywords: "payments" })).toEqual({
      title: "Recruiter",
      company: "Fiserv",
      location: "Pune",
      keywords: "payments",
      limit: 10,
    });
    const long = buildSearchBody({ title: "t".repeat(200), company: "c", keywords: "k".repeat(300) });
    expect((long.title as string).length).toBe(120);
    expect((long.keywords as string).length).toBe(200);
  });

  it("leaves out empty keywords and non-places such as Remote", () => {
    const body = buildSearchBody({ title: "Recruiter", company: "Fiserv", location: "Remote, India", keywords: "  " });
    expect(body).not.toHaveProperty("location");
    expect(body).not.toHaveProperty("keywords");
  });
});

describe("usableLocation", () => {
  it("keeps a place and drops remote or hybrid", () => {
    expect(usableLocation("Pune, Maharashtra")).toBe("Pune, Maharashtra");
    expect(usableLocation("Hybrid - Bengaluru")).toBeNull();
    expect(usableLocation("Work from home")).toBeNull();
    expect(usableLocation(null)).toBeNull();
  });
});

describe("buildEmailBody", () => {
  it("sends only the profile link", () => {
    expect(buildEmailBody(" https://www.linkedin.com/in/x ")).toEqual({ url: "https://www.linkedin.com/in/x" });
  });
});
