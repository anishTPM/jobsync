import "server-only";

// Fork addition (Find a person): runs a search plan. Cached answers are used
// first; each remaining query reserves one free call, calls Monid, and gives
// the call back if Monid failed. The configured model then ranks everyone,
// and people already saved as contacts are marked.

import db from "@/lib/db";
import { SURFACES } from "@/lib/telemetry";
import type {
  FoundPerson,
  PeopleFinderErrorKind,
  PeopleFinderFailure,
  RankedPerson,
  SearchQuery,
} from "@/models/peopleFinder.model";
import { runPeopleFinderAi } from "./ai.server";
import { buildContactIndex, matchContact } from "./dedupe";
import { buildSearchBody, MAX_QUERIES_PER_SEARCH, searchInputFor } from "./endpoints";
import { runFreeEndpoint } from "./monidClient.server";
import { parsePeople } from "./parsePeople";
import { buildRankPrompt, parseRanking, RANK_SYSTEM_PROMPT, type JobContext } from "./prompts";
import { keywordRank } from "./rank";
import {
  cacheKeyFor,
  markExhausted,
  readCache,
  releaseCall,
  reserveCall,
  setDisabledReason,
  writeCache,
} from "./store.server";

const MAX_RESULTS = 30;

export interface SearchOutcome {
  success: true;
  people: RankedPerson[];
  rankedBy: "ai" | "keywords";
  callsUsed: number;
  fromCache: number;
  skipped: string[];
}

interface Fetched {
  people: FoundPerson[];
  callsUsed: number;
  fromCache: number;
  skipped: string[];
  lastError: { kind: PeopleFinderErrorKind; message: string } | null;
  stop: PeopleFinderFailure | null;
}

async function fetchPeople(
  userId: string,
  apiKey: string,
  job: JobContext,
  queries: SearchQuery[],
): Promise<Fetched> {
  const result: Fetched = { people: [], callsUsed: 0, fromCache: 0, skipped: [], lastError: null, stop: null };
  const seen = new Set<string>();
  const add = (people: FoundPerson[]) => {
    for (const person of people) {
      if (seen.has(person.key)) continue;
      seen.add(person.key);
      result.people.push(person);
    }
  };

  for (const query of queries.slice(0, MAX_QUERIES_PER_SEARCH)) {
    const body = buildSearchBody(searchInputFor(query, job.company, job.location));
    const cacheKey = cacheKeyFor("search", body);
    const cached = await readCache<FoundPerson[]>(userId, cacheKey);
    if (cached) {
      add(cached);
      result.fromCache++;
      continue;
    }

    if (!(await reserveCall(userId, "search"))) {
      result.skipped.push(`"${query.title}": today's free searches are used up.`);
      result.lastError = { kind: "quota", message: "Today's free Monid searches are used up. They reset at 00:00 UTC." };
      continue;
    }

    const run = await runFreeEndpoint(apiKey, "search", body);
    if (run.ok) {
      const people = parsePeople(run.output);
      await writeCache(userId, cacheKey, people);
      add(people);
      result.callsUsed++;
      continue;
    }

    result.lastError = { kind: run.kind, message: run.message };
    if (run.kind === "billing_guard") {
      // The charge already happened, so the call is not given back.
      await setDisabledReason(userId, run.message);
      result.stop = { success: false, kind: run.kind, message: run.message };
      return result;
    }
    if (run.kind === "quota") {
      await markExhausted(userId, "search");
      result.skipped.push(`"${query.title}": ${run.message}`);
      continue;
    }
    await releaseCall(userId, "search");
    if (run.kind === "auth") {
      result.stop = { success: false, kind: run.kind, message: run.message };
      return result;
    }
    result.skipped.push(`"${query.title}": ${run.message}`);
  }
  return result;
}

async function rankPeople(
  userId: string,
  job: JobContext,
  people: FoundPerson[],
): Promise<{ ranks: ReturnType<typeof keywordRank>[]; rankedBy: "ai" | "keywords" }> {
  const keyword = people.map((p) => keywordRank(p, job));
  if (people.length === 0) return { ranks: keyword, rankedBy: "keywords" };
  try {
    const text = await runPeopleFinderAi({
      userId,
      spanName: "people_finder.rank",
      surface: SURFACES.JOB_MATCH,
      system: RANK_SYSTEM_PROMPT,
      prompt: buildRankPrompt(job, people),
      temperature: 0.2,
    });
    const ai = parseRanking(text, people.length);
    if (!ai) return { ranks: keyword, rankedBy: "keywords" };
    return { ranks: people.map((_, i) => ai.get(i) ?? keyword[i]), rankedBy: "ai" };
  } catch {
    return { ranks: keyword, rankedBy: "keywords" };
  }
}

export async function searchPeopleForJob(input: {
  userId: string;
  apiKey: string;
  jobId: string;
  job: JobContext;
  queries: SearchQuery[];
}): Promise<SearchOutcome | PeopleFinderFailure> {
  const { userId, apiKey, jobId, job, queries } = input;
  const fetched = await fetchPeople(userId, apiKey, job, queries);
  if (fetched.stop) return fetched.stop;
  if (fetched.people.length === 0 && fetched.lastError && fetched.callsUsed === 0 && fetched.fromCache === 0) {
    return { success: false, ...fetched.lastError };
  }

  const [{ ranks, rankedBy }, contacts, links] = await Promise.all([
    rankPeople(userId, job, fetched.people),
    db.contact.findMany({
      where: { createdBy: userId },
      select: { id: true, name: true, linkedinUrl: true, Company: { select: { label: true } } },
    }),
    db.jobContact.findMany({
      where: { jobId, Job: { userId } },
      select: { contactId: true },
    }),
  ]);

  const index = buildContactIndex(
    contacts.map((c) => ({ id: c.id, name: c.name, linkedinUrl: c.linkedinUrl, companyLabel: c.Company?.label ?? null })),
  );
  const onJob = new Set(links.map((l) => l.contactId));

  const people: RankedPerson[] = fetched.people
    .map((person, i) => ({ ...person, ...ranks[i], ...matchContact(person, index, onJob) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_RESULTS);

  return {
    success: true,
    people,
    rankedBy,
    callsUsed: fetched.callsUsed,
    fromCache: fetched.fromCache,
    skipped: fetched.skipped,
  };
}
