// Fork addition (Find a person): prompts for the model configured in
// Settings, and strict parsers for its replies. A reply that does not parse
// falls back to the default plan or to keyword ranking; it is never trusted
// for the company or location, which always come from the saved job.

import { z } from "zod";
import {
  PERSON_ROLES,
  type FoundPerson,
  type PersonRole,
  type SearchPlan,
  type SearchQuery,
} from "@/models/peopleFinder.model";
import { MAX_QUERIES_PER_SEARCH } from "./endpoints";

const DESCRIPTION_LIMIT = 4000;

export interface JobContext {
  jobTitle: string;
  company: string;
  location: string | null;
  description: string;
}

export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    return null;
  }
}

const roleSchema = z.enum(PERSON_ROLES);

// ---------- Search plan ----------

export const PLAN_SYSTEM_PROMPT = `You plan LinkedIn people searches for a job seeker who wants to reach the right people about one job.
Read the job and decide who to look for at the hiring company: the recruiter or talent acquisition partner, the likely hiring manager, and if useful a team lead or senior peer on the same team.
Use the job description to pick the likely team, function and seniority. Keep each title short (2-4 words), the way people write it on LinkedIn.
The search returns nobody unless every keyword appears in the profile, so leave keywords empty unless one or two words clearly narrow to the right team (for example "payments"). Never put the company, location or AND/OR in keywords.
Reply with JSON only, no prose:
{"queries":[{"role":"recruiter|hiring_manager|team_lead|peer","title":"...","keywords":"optional, at most two words","why":"one short sentence"}]}
Give at most ${MAX_QUERIES_PER_SEARCH} queries, most useful first. Do not include the company or location; they are added for you.`;

export function buildPlanPrompt(job: JobContext): string {
  return [
    `Job title: ${job.jobTitle}`,
    `Company: ${job.company}`,
    `Location: ${job.location ?? "not stated"}`,
    "Job description:",
    job.description.slice(0, DESCRIPTION_LIMIT) || "(no description saved)",
  ].join("\n");
}

const planSchema = z.object({
  queries: z
    .array(
      z.object({
        role: roleSchema.catch("other"),
        title: z.string().trim().min(2).max(80),
        keywords: z.string().trim().max(120).optional().catch(undefined),
        why: z.string().trim().max(200).optional().catch(undefined),
      }),
    )
    .min(1),
});

// Used when the model is unavailable. Keywords stay empty: every keyword must
// appear in a profile, so a guessed one mostly hides the right people.
export function defaultQueries(jobTitle: string): SearchQuery[] {
  const peerTitle = jobTitle.split(/[,(|/–-]/)[0].trim().slice(0, 80) || jobTitle.slice(0, 80);
  return [
    { role: "recruiter", title: "Recruiter", why: "Recruiters screen applicants for this company." },
    { role: "hiring_manager", title: "Director", why: "A director over this area is often the hiring manager." },
    { role: "peer", title: peerTitle, why: "People in the same role can refer you and describe the team." },
  ];
}

export function parsePlan(text: string, job: JobContext): SearchPlan {
  const parsed = planSchema.safeParse(extractJson(text));
  const base = { company: job.company, location: job.location };
  if (!parsed.success) {
    return { ...base, queries: defaultQueries(job.jobTitle), source: "default" };
  }
  const seen = new Set<string>();
  const queries = parsed.data.queries.filter((q) => {
    const key = `${q.title.toLowerCase()}|${(q.keywords ?? "").toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { ...base, queries: queries.slice(0, MAX_QUERIES_PER_SEARCH), source: "ai" };
}

// ---------- Ranking ----------

export const RANK_SYSTEM_PROMPT = `You rank people a job seeker could contact about one job.
For each person decide their likely role for this job (recruiter, hiring_manager, team_lead, peer, other) and score 0-100 how useful contacting them would be.
Score high for people at the hiring company in recruiting for this kind of role, or managing or leading the team the job sits in. Score low for people at other companies or unrelated functions.
Judge only from the given fields; never assume facts that are not there.
Reply with JSON only:
{"ranked":[{"i":0,"role":"recruiter","score":85,"reason":"one short sentence"}]}
Include every person exactly once, using their index i.`;

export function buildRankPrompt(job: JobContext, people: FoundPerson[]): string {
  const rows = people.map((p, i) => ({
    i,
    name: p.name,
    headline: p.headline,
    company: p.company,
    location: p.location,
  }));
  return [
    `Job: ${job.jobTitle} at ${job.company}${job.location ? `, ${job.location}` : ""}`,
    "Job description (start):",
    job.description.slice(0, 1500) || "(no description saved)",
    "People:",
    JSON.stringify(rows),
  ].join("\n");
}

const rankSchema = z.object({
  ranked: z.array(
    z.object({
      i: z.number().int().min(0),
      role: roleSchema.catch("other"),
      score: z.number().min(0).max(100),
      reason: z.string().trim().max(300).catch(""),
    }),
  ),
});

export interface AiRank {
  suggestedRole: PersonRole;
  score: number;
  reason: string;
}

// Returns null when the reply is unusable; a partial reply still ranks the
// people it covers, and the caller keyword-ranks the rest.
export function parseRanking(text: string, count: number): Map<number, AiRank> | null {
  const parsed = rankSchema.safeParse(extractJson(text));
  if (!parsed.success) return null;
  const ranks = new Map<number, AiRank>();
  for (const row of parsed.data.ranked) {
    if (row.i >= count || ranks.has(row.i)) continue;
    ranks.set(row.i, {
      suggestedRole: row.role,
      score: Math.round(row.score),
      reason: row.reason || "Ranked by your AI model.",
    });
  }
  return ranks.size > 0 ? ranks : null;
}

// ---------- Outreach note ----------

export const OUTREACH_SYSTEM_PROMPT = `You draft a short LinkedIn connection note from a job seeker to one person about one job.
Rules:
- At most 280 characters, plain text, no hashtags, no emojis, no subject line.
- Use only the facts given about the job and the person. You know nothing about the sender: wherever the sender's own background, name or reason is needed, write a placeholder in square brackets such as [your one-line background]. Never invent experience, skills, mutual connections or achievements.
- Friendly and specific to the person's role: ask a recruiter about the process, a hiring manager or lead about the team, a peer about their experience.
Reply with the note only.`;

export function buildOutreachPrompt(
  job: JobContext,
  person: { name: string; headline: string | null; company: string | null },
  role: PersonRole,
): string {
  return [
    `Job: ${job.jobTitle} at ${job.company}${job.location ? `, ${job.location}` : ""}`,
    `Person: ${person.name}`,
    `Their headline: ${person.headline ?? "not known"}`,
    `Their company: ${person.company ?? "not known"}`,
    `Their likely role for this job: ${role.replace("_", " ")}`,
  ].join("\n");
}

export function cleanOutreachNote(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim()
    .slice(0, 300);
}
