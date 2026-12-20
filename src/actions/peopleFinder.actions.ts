"use server";

// Fork addition (Find a person): server actions behind the job Contacts tab's
// "Find a person" panel. The Monid key never leaves the server; every action
// starts from the signed-in user and scopes each query to them.

import { z } from "zod";
import prisma from "@/lib/db";
import { handleError } from "@/lib/utils";
import { requireUser } from "./shared";
import { resolveContactRole } from "@/lib/jobs/resolve";
import { SURFACES } from "@/lib/telemetry";
import {
  PERSON_ROLES,
  PERSON_ROLE_LABELS,
  type PeopleFinderFailure,
  type PeopleFinderStatus,
  type SearchPlan,
  type SearchResult,
} from "@/models/peopleFinder.model";
import { runPeopleFinderAi } from "@/lib/peopleFinder/ai.server";
import { buildEmailBody, MAX_QUERIES_PER_SEARCH } from "@/lib/peopleFinder/endpoints";
import { runFreeEndpoint } from "@/lib/peopleFinder/monidClient.server";
import { normalizeLinkedinUrl, parseEmail } from "@/lib/peopleFinder/parsePeople";
import {
  buildOutreachPrompt,
  buildPlanPrompt,
  cleanOutreachNote,
  defaultQueries,
  OUTREACH_SYSTEM_PROMPT,
  parsePlan,
  PLAN_SYSTEM_PROMPT,
  type JobContext,
} from "@/lib/peopleFinder/prompts";
import { searchPeopleForJob } from "@/lib/peopleFinder/search.server";
import {
  getDisabledReason,
  getQuota,
  markExhausted,
  nextUtcMidnight,
  releaseCall,
  reserveCall,
  resolveMonidKey,
  setDisabledReason,
} from "@/lib/peopleFinder/store.server";

type Failure = PeopleFinderFailure | { success: false; message: string };

const roleSchema = z.enum(PERSON_ROLES);
const idSchema = z.string().trim().min(1).max(100);
const optionalText = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);

const personSchema = z.object({
  name: z.string().trim().min(1).max(200),
  headline: optionalText(300),
  company: optionalText(200),
  location: optionalText(200),
  linkedinUrl: optionalText(500),
});

const querySchema = z.object({
  role: roleSchema,
  title: z.string().trim().min(2).max(80),
  keywords: z.string().trim().max(120).optional(),
  why: z.string().trim().max(200).optional(),
});

function stripHtml(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

async function loadJob(userId: string, jobId: string): Promise<(JobContext & { companyId: string; id: string }) | null> {
  const job = await prisma.job.findFirst({
    where: { id: jobId, userId },
    select: {
      id: true,
      description: true,
      companyId: true,
      JobTitle: { select: { label: true } },
      Company: { select: { label: true } },
      Location: { select: { label: true } },
    },
  });
  if (!job) return null;
  return {
    id: job.id,
    companyId: job.companyId,
    jobTitle: job.JobTitle.label,
    company: job.Company.label,
    location: job.Location?.label ?? null,
    description: stripHtml(job.description ?? ""),
  };
}

async function buildStatus(userId: string): Promise<PeopleFinderStatus> {
  const [key, quota, disabledReason] = await Promise.all([
    resolveMonidKey(userId),
    getQuota(userId),
    getDisabledReason(userId),
  ]);
  return {
    hasKey: key !== null,
    keySource: key?.source ?? null,
    quota,
    resetsAt: nextUtcMidnight().toISOString(),
    disabledReason,
  };
}

async function readyKey(userId: string): Promise<{ key: string } | PeopleFinderFailure> {
  const disabled = await getDisabledReason(userId);
  if (disabled) return { success: false, kind: "disabled", message: disabled };
  const key = await resolveMonidKey(userId);
  if (!key) {
    return { success: false, kind: "no_key", message: "Add your free Monid API key in Settings → API Keys first." };
  }
  return { key: key.key };
}

export async function getPeopleFinderStatus(): Promise<{ success: true; status: PeopleFinderStatus } | Failure> {
  try {
    const user = await requireUser();
    return { success: true, status: await buildStatus(user.id) };
  } catch (error) {
    return handleError(error, "Failed to read Find a person status.") as Failure;
  }
}

// Spends no Monid calls: the model only proposes who to look for.
export async function planPeopleSearch(
  jobId: string,
): Promise<{ success: true; plan: SearchPlan; note?: string } | Failure> {
  try {
    const user = await requireUser();
    const job = await loadJob(user.id, idSchema.parse(jobId));
    if (!job) throw new Error("Job not found");
    try {
      const text = await runPeopleFinderAi({
        userId: user.id,
        spanName: "people_finder.plan",
        surface: SURFACES.JOB_MATCH,
        system: PLAN_SYSTEM_PROMPT,
        prompt: buildPlanPrompt(job),
        temperature: 0.2,
      });
      const plan = parsePlan(text, job);
      return {
        success: true,
        plan,
        ...(plan.source === "default" && { note: "Your AI model's answer could not be read, so a standard plan is shown." }),
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message : "the AI model failed";
      return {
        success: true,
        plan: { company: job.company, location: job.location, queries: defaultQueries(job.jobTitle), source: "default" },
        note: `Your AI model could not plan this search (${reason.slice(0, 120)}), so a standard plan is shown. Edit it before searching.`,
      };
    }
  } catch (error) {
    return handleError(error, "Failed to plan the search.") as Failure;
  }
}

const searchOptionsSchema = z.object({ useLocation: z.boolean().default(true) }).default({ useLocation: true });

export async function searchPeople(
  jobId: string,
  queries: unknown,
  options?: unknown,
): Promise<SearchResult | Failure> {
  try {
    const user = await requireUser();
    const parsedQueries = z.array(querySchema).min(1).max(MAX_QUERIES_PER_SEARCH).parse(queries);
    const { useLocation } = searchOptionsSchema.parse(options);
    const loaded = await loadJob(user.id, idSchema.parse(jobId));
    if (!loaded) throw new Error("Job not found");
    const job = useLocation ? loaded : { ...loaded, location: null };

    const ready = await readyKey(user.id);
    if (!("key" in ready)) return ready;

    const outcome = await searchPeopleForJob({
      userId: user.id,
      apiKey: ready.key,
      jobId: job.id,
      job,
      queries: parsedQueries,
    });
    if (!outcome.success) return outcome;
    return { ...outcome, status: await buildStatus(user.id) };
  } catch (error) {
    return handleError(error, "Failed to search for people.") as Failure;
  }
}

export async function findPersonEmail(
  person: unknown,
): Promise<{ success: true; email: string | null; verified: boolean | null } | Failure> {
  try {
    const user = await requireUser();
    const p = personSchema.parse(person);
    const linkedinUrl = normalizeLinkedinUrl(p.linkedinUrl);
    if (!linkedinUrl) {
      return { success: false, kind: "bad_request", message: "The free email lookup needs the person's LinkedIn profile link." };
    }
    const ready = await readyKey(user.id);
    if (!("key" in ready)) return ready;

    if (!(await reserveCall(user.id, "email"))) {
      return { success: false, kind: "quota", message: "Today's free email lookups are used up. They reset at 00:00 UTC." };
    }
    const run = await runFreeEndpoint(ready.key, "email", buildEmailBody(linkedinUrl));
    if (!run.ok) {
      if (run.kind === "billing_guard") await setDisabledReason(user.id, run.message);
      else if (run.kind === "quota") await markExhausted(user.id, "email");
      else await releaseCall(user.id, "email");
      return { success: false, kind: run.kind, message: run.message };
    }
    const found = parseEmail(run.output);
    return { success: true, email: found?.email ?? null, verified: found?.verified ?? null };
  } catch (error) {
    return handleError(error, "Failed to look up the email.") as Failure;
  }
}

const addSchema = z.object({
  jobId: idSchema,
  role: roleSchema,
  existingContactId: idSchema.nullish(),
  email: z.string().trim().email().max(200).nullish(),
  person: personSchema,
});

function sameCompany(a: string | null, b: string): boolean {
  if (!a) return false;
  const x = a.toLowerCase().trim();
  const y = b.toLowerCase().trim();
  return x === y || x.includes(y) || y.includes(x);
}

export async function addFoundPerson(input: unknown): Promise<{ success: true; contactId: string; created: boolean } | Failure> {
  try {
    const user = await requireUser();
    const { jobId, role, existingContactId, email, person } = addSchema.parse(input);
    const job = await loadJob(user.id, jobId);
    if (!job) throw new Error("Job not found");

    const contactRole = await resolveContactRole(PERSON_ROLE_LABELS[role], user.id);
    const linkedinUrl = normalizeLinkedinUrl(person.linkedinUrl);

    let contactId: string | null = null;
    if (existingContactId) {
      const owned = await prisma.contact.count({ where: { id: existingContactId, createdBy: user.id } });
      if (owned === 0) throw new Error("Contact not found");
      contactId = existingContactId;
    } else if (linkedinUrl) {
      const match = await prisma.contact.findFirst({
        where: { createdBy: user.id, linkedinUrl },
        select: { id: true },
      });
      contactId = match?.id ?? null;
    }

    let created = false;
    if (!contactId) {
      const today = new Date().toISOString().slice(0, 10);
      const contact = await prisma.contact.create({
        data: {
          name: person.name,
          title: person.headline?.slice(0, 200) ?? null,
          email: email ?? null,
          linkedinUrl,
          companyId: sameCompany(person.company, job.company) ? job.companyId : null,
          roleId: contactRole.id,
          notes: `Found with Find a person (Monid search) on ${today} for ${job.jobTitle} at ${job.company}. Details come from a public profile search and are not verified.`,
          createdBy: user.id,
        },
        select: { id: true },
      });
      contactId = contact.id;
      created = true;
    }

    try {
      await prisma.jobContact.create({ data: { jobId: job.id, contactId, roleId: contactRole.id } });
    } catch (error) {
      if ((error as { code?: string })?.code !== "P2002") throw error;
      return { success: false, message: `${person.name} is already on this job as ${contactRole.label}.` };
    }
    return { success: true, contactId, created };
  } catch (error) {
    return handleError(error, "Failed to add the person.") as Failure;
  }
}

export async function draftOutreachNote(
  jobId: string,
  person: unknown,
  role: unknown,
): Promise<{ success: true; note: string } | Failure> {
  try {
    const user = await requireUser();
    const p = personSchema.parse(person);
    const r = roleSchema.parse(role);
    const job = await loadJob(user.id, idSchema.parse(jobId));
    if (!job) throw new Error("Job not found");
    const text = await runPeopleFinderAi({
      userId: user.id,
      spanName: "people_finder.outreach",
      surface: SURFACES.COVER_LETTER,
      system: OUTREACH_SYSTEM_PROMPT,
      prompt: buildOutreachPrompt(job, p, r),
      temperature: 0.5,
    });
    const note = cleanOutreachNote(text);
    if (!note) return { success: false, message: "The AI model returned an empty note. Try again." };
    return { success: true, note };
  } catch (error) {
    return handleError(error, "Failed to draft the note.") as Failure;
  }
}

export async function reenablePeopleFinder(): Promise<{ success: true; status: PeopleFinderStatus } | Failure> {
  try {
    const user = await requireUser();
    await setDisabledReason(user.id, null);
    return { success: true, status: await buildStatus(user.id) };
  } catch (error) {
    return handleError(error, "Failed to switch Find a person back on.") as Failure;
  }
}
