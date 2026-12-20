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
}

export const MONID_ENDPOINTS: Record<MonidEndpointId, EndpointSpec> = {
  search: { provider: "monid", endpoint: "free/linkedin/search" },
  email: { provider: "monid", endpoint: "free/people/enrich" },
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

export function buildSearchBody(input: SearchInput): Record<string, string> {
  const body: Record<string, string> = {
    title: input.title.trim(),
    company: input.company.trim(),
  };
  if (input.location?.trim()) body.location = input.location.trim();
  if (input.keywords?.trim()) body.keywords = input.keywords.trim();
  return body;
}

export function searchInputFor(
  query: SearchQuery,
  company: string,
  location: string | null,
): SearchInput {
  return { title: query.title, company, location, keywords: query.keywords };
}

export interface EmailInput {
  name: string;
  company?: string | null;
  linkedinUrl?: string | null;
}

export function buildEmailBody(input: EmailInput): Record<string, string> {
  const body: Record<string, string> = { name: input.name.trim() };
  if (input.company?.trim()) body.company = input.company.trim();
  if (input.linkedinUrl?.trim()) body.linkedinUrl = input.linkedinUrl.trim();
  return body;
}
