// Fork addition (Find a person): turns a Monid run's `output` into people.
// The provider's exact field names are not in Monid's public docs, so each
// field is read from the names such APIs commonly use, and a row without a
// name is dropped rather than guessed.

import type { FoundPerson } from "@/models/peopleFinder.model";

type Row = Record<string, unknown>;

const LIST_KEYS = ["results", "people", "profiles", "items", "data", "persons"];

function isRow(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function findList(output: unknown, depth = 0): unknown[] {
  if (Array.isArray(output)) return output;
  if (!isRow(output) || depth > 2) return [];
  for (const key of LIST_KEYS) {
    const found = findList(output[key], depth + 1);
    if (found.length > 0) return found;
  }
  return [];
}

function text(row: Row, keys: string[]): string | null {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (isRow(value)) {
      const nested = text(value, ["name", "title", "full", "value", "url"]);
      if (nested) return nested;
    }
  }
  return null;
}

export function normalizeLinkedinUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  const match = trimmed.match(/linkedin\.com\/in\/([^/?#\s]+)/i);
  if (!match) return null;
  return `https://www.linkedin.com/in/${decodeURIComponent(match[1]).toLowerCase()}`;
}

function normalizeName(name: string): string {
  return name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

export function personKey(name: string, company: string | null, linkedinUrl: string | null): string {
  if (linkedinUrl) return linkedinUrl;
  return `${normalizeName(name)}|${company ? normalizeName(company) : ""}`;
}

function toPerson(row: Row): FoundPerson | null {
  const first = text(row, ["firstName", "first_name"]);
  const last = text(row, ["lastName", "last_name"]);
  const name = text(row, ["name", "fullName", "full_name"]) ?? ([first, last].filter(Boolean).join(" ") || null);
  if (!name) return null;

  const linkedinUrl = normalizeLinkedinUrl(
    text(row, ["linkedinUrl", "linkedin_url", "profileUrl", "profile_url", "url", "linkedin"]),
  );
  const company = text(row, ["company", "companyName", "company_name", "currentCompany", "current_company", "organization"]);

  return {
    key: personKey(name, company, linkedinUrl),
    name,
    headline: text(row, ["headline", "title", "jobTitle", "job_title", "position", "occupation"]),
    company,
    location: text(row, ["location", "locationName", "location_name", "geo", "city"]),
    linkedinUrl,
    photoUrl: text(row, ["photo", "photoUrl", "photo_url", "profilePicture", "profile_picture", "avatar", "image"]),
  };
}

export function parsePeople(output: unknown): FoundPerson[] {
  const seen = new Set<string>();
  const people: FoundPerson[] = [];
  for (const item of findList(output)) {
    if (!isRow(item)) continue;
    const person = toPerson(item);
    if (!person || seen.has(person.key)) continue;
    seen.add(person.key);
    people.push(person);
  }
  return people;
}

export interface FoundEmail {
  email: string;
  verified: boolean | null;
}

export function parseEmail(output: unknown): FoundEmail | null {
  const candidates = [output, ...findList(output)];
  for (const candidate of candidates) {
    if (!isRow(candidate)) continue;
    const email = text(candidate, ["email", "workEmail", "work_email", "emailAddress"]);
    if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      const flag = candidate.verified ?? candidate.isVerified ?? candidate.email_verified;
      const status = candidate.status ?? candidate.emailStatus;
      const verified =
        typeof flag === "boolean" ? flag
        : typeof status === "string" ? status.toLowerCase() === "verified" || status.toLowerCase() === "valid"
        : null;
      return { email, verified };
    }
  }
  return null;
}
