// Fork addition (Find a person): marks found people who are already saved as
// contacts, so the panel offers "link to this job" instead of a duplicate.

import { normalizeLinkedinUrl, personKey } from "./parsePeople";

export interface ExistingContact {
  id: string;
  name: string;
  linkedinUrl: string | null;
  companyLabel: string | null;
}

export interface ContactMatch {
  existingContactId: string | null;
  alreadyOnJob: boolean;
}

export function buildContactIndex(contacts: ExistingContact[]): Map<string, string> {
  const index = new Map<string, string>();
  for (const contact of contacts) {
    const url = normalizeLinkedinUrl(contact.linkedinUrl);
    if (url) index.set(url, contact.id);
    // Name alone is too weak (two "Priya Sharma"s), so the name key carries
    // the company, and a contact saved without a company only matches by URL.
    if (contact.companyLabel) {
      index.set(personKey(contact.name, contact.companyLabel, null), contact.id);
    }
  }
  return index;
}

export function matchContact(
  person: { name: string; company: string | null; linkedinUrl: string | null },
  index: Map<string, string>,
  contactIdsOnJob: Set<string>,
): ContactMatch {
  const byUrl = person.linkedinUrl ? index.get(person.linkedinUrl) : undefined;
  const byName = person.company ? index.get(personKey(person.name, person.company, null)) : undefined;
  const existingContactId = byUrl ?? byName ?? null;
  return {
    existingContactId,
    alreadyOnJob: existingContactId !== null && contactIdsOnJob.has(existingContactId),
  };
}
