// Fork addition (Find a person): ranking without the AI model, used when the
// model is unavailable or returns something unusable. Reads the headline only.

import type { FoundPerson, PersonRole } from "@/models/peopleFinder.model";

const ROLE_PATTERNS: [PersonRole, RegExp][] = [
  ["recruiter", /\b(recruit\w*|talent|sourc\w*|hiring partner|people partner|\bta\b)/i],
  ["hiring_manager", /\b(head of|director|vp|vice president|chief|general manager|senior manager|manager)\b/i],
  ["team_lead", /\b(lead|principal|staff|architect)\b/i],
];

export function guessRole(headline: string | null): PersonRole {
  if (!headline) return "other";
  for (const [role, pattern] of ROLE_PATTERNS) {
    if (pattern.test(headline)) return role;
  }
  return "peer";
}

const ROLE_WEIGHT: Record<PersonRole, number> = {
  recruiter: 30,
  hiring_manager: 30,
  team_lead: 20,
  peer: 10,
  other: 0,
};

function words(value: string): string[] {
  return value.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
}

function sameCompany(a: string | null, b: string): boolean {
  if (!a) return false;
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x.includes(y) || y.includes(x);
}

export interface KeywordRankContext {
  company: string;
  location: string | null;
  jobTitle: string;
}

export function keywordRank(
  person: FoundPerson,
  ctx: KeywordRankContext,
): { suggestedRole: PersonRole; score: number; reason: string } {
  const suggestedRole = guessRole(person.headline);
  const reasons: string[] = [];
  let score = ROLE_WEIGHT[suggestedRole];

  if (sameCompany(person.company ?? person.headline, ctx.company)) {
    score += 40;
    reasons.push(`works at ${ctx.company}`);
  }
  if (ctx.location && person.location && words(person.location).some((w) => words(ctx.location!).includes(w))) {
    score += 10;
    reasons.push("same location");
  }
  const titleWords = words(ctx.jobTitle);
  if (person.headline && words(person.headline).some((w) => titleWords.includes(w))) {
    score += 20;
    reasons.push("headline matches the job title");
  }

  return {
    suggestedRole,
    score: Math.min(100, score),
    reason: reasons.length > 0 ? `Keyword match: ${reasons.join(", ")}.` : "Keyword match only.",
  };
}
