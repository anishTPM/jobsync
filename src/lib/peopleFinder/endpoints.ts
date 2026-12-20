// Fork addition (Find a person): the only Monid endpoints this feature calls.
// Every one is on Monid's free tier, and every run also sends maxCost: 0, so
// Monid itself refuses a run that would cost anything.

import type { MonidEndpointId, SearchQuery } from "@/models/peopleFinder.model";

export const MONID_API_BASE = "https://api.monid.ai";

// Monid's landing pages: 30 free calls a day per endpoint, reset at 00:00 UTC.
export const FREE_DAILY_LIMIT = 30;
// Stop two short of the cap, so a call Monid counts and we miss (a timeout
// after Monid answered) cannot push the next one onto a paid endpoint.
export const SAFETY_MARGIN = 2;
export const LOCAL_DAILY_LIMIT = FREE_DAILY_LIMIT - SAFETY_MARGIN;

export const MAX_QUERIES_PER_SEARCH = 3;
export const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface EndpointSpec {
  provider: string;
  endpoint: string;
  timeoutMs: number;
}

// Confirmed with POST /v1/inspect on 2026-12-20: both are tagged "free" with a
// price of $0 per call. Search: 30/day; email: 30/day and 3 a minute, and an
// email lookup can take over a minute when none is found.
export const MONID_ENDPOINTS: Record<MonidEndpointId, EndpointSpec> = {
  search: { provider: "sft", endpoint: "/free/linkedin/search", timeoutMs: 30_000 },
  email: { provider: "sft", endpoint: "/free/people/enrich", timeoutMs: 100_000 },
};

export function isAllowedEndpoint(id: string): id is MonidEndpointId {
  return Object.prototype.hasOwnProperty.call(MONID_ENDPOINTS, id);
}

export interface SearchInput {
  title: string;
  company: string;
  location?: string | null;
  keywords?: string;
}

// Monid's limits: title, company and location up to 120 characters, keywords
// up to 200. Every keyword must appear in the profile, so keywords narrow fast.
const clip = (value: string, max: number) => value.trim().slice(0, max);

// "Remote" or "Hybrid" is not where anyone is based, and as a filter it would
// hide almost everyone.
export function usableLocation(location: string | null | undefined): string | null {
  const value = location?.trim();
  if (!value || /\b(remote|hybrid|anywhere|work from home|wfh)\b/i.test(value)) return null;
  return value;
}

export function buildSearchBody(input: SearchInput): Record<string, string | number> {
  const body: Record<string, string | number> = {
    title: clip(input.title, 120),
    company: clip(input.company, 120),
    limit: 10,
  };
  const location = usableLocation(input.location);
  if (location) body.location = clip(location, 120);
  if (input.keywords?.trim()) body.keywords = clip(input.keywords, 200);
  return body;
}

export function searchInputFor(
  query: SearchQuery,
  company: string,
  location: string | null,
): SearchInput {
  return { title: query.title, company, location, keywords: query.keywords };
}

// The free email lookup takes a LinkedIn profile link (preferred by Monid) or
// first name, last name and company domain. Search results carry the link, so
// only the link is sent.
export function buildEmailBody(linkedinUrl: string): Record<string, string> {
  return { url: linkedinUrl.trim() };
}
