// Fork addition (Find a person): shapes shared by the job Contacts tab panel,
// the server actions and the Monid client. Client-safe: no server imports.

export const PERSON_ROLES = [
  "recruiter",
  "hiring_manager",
  "team_lead",
  "peer",
  "other",
] as const;

export type PersonRole = (typeof PERSON_ROLES)[number];

// The ContactRole label each suggested role becomes when the person is added.
export const PERSON_ROLE_LABELS: Record<PersonRole, string> = {
  recruiter: "Recruiter",
  hiring_manager: "Hiring Manager",
  team_lead: "Team Lead",
  peer: "Peer",
  other: "Other",
};

// Free Monid endpoints this feature may call. Anything else is refused.
export type MonidEndpointId = "search" | "email";

export interface SearchQuery {
  role: PersonRole;
  title: string;
  keywords?: string;
  why?: string;
}

export interface SearchPlan {
  company: string;
  location: string | null;
  queries: SearchQuery[];
  source: "ai" | "default";
}

// One person as Monid's search returned them, normalized.
export interface FoundPerson {
  key: string;
  name: string;
  headline: string | null;
  company: string | null;
  location: string | null;
  linkedinUrl: string | null;
  photoUrl: string | null;
}

export interface RankedPerson extends FoundPerson {
  suggestedRole: PersonRole;
  score: number;
  reason: string;
  existingContactId: string | null;
  alreadyOnJob: boolean;
}

export interface EndpointQuota {
  used: number;
  limit: number;
  left: number;
}

export interface PeopleFinderStatus {
  hasKey: boolean;
  keySource: "settings" | "env" | null;
  quota: Record<MonidEndpointId, EndpointQuota>;
  resetsAt: string; // ISO, next 00:00 UTC
  disabledReason: string | null;
}

export type PeopleFinderErrorKind =
  | "no_key"
  | "auth"
  | "quota"
  | "rate_limited"
  | "billing_guard"
  | "disabled"
  | "unavailable"
  | "bad_request";

export interface PeopleFinderFailure {
  success: false;
  kind: PeopleFinderErrorKind;
  message: string;
}

export interface SearchResult {
  success: true;
  people: RankedPerson[];
  rankedBy: "ai" | "keywords";
  callsUsed: number;
  fromCache: number;
  skipped: string[];
  status: PeopleFinderStatus;
}
