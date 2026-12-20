"use client";

// Fork addition (Find a person): the panel in a job's Contacts tab.
// Step 1 asks the configured AI model who to look for (no Monid call).
// Step 2 runs the edited plan on Monid's free search and lists the results.

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Loader2, Search, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { toastError } from "@/lib/toast";
import {
  getPeopleFinderStatus,
  planPeopleSearch,
  reenablePeopleFinder,
  searchPeople,
} from "@/actions/peopleFinder.actions";
import {
  PERSON_ROLE_LABELS,
  type PeopleFinderStatus,
  type RankedPerson,
  type SearchPlan,
  type SearchQuery,
} from "@/models/peopleFinder.model";
import { usableLocation } from "@/lib/peopleFinder/endpoints";
import { FoundPersonCard } from "./FoundPersonCard";

type Props = {
  jobId: string;
  onClose: () => void;
  onContactsChanged: () => void;
};

type EditableQuery = SearchQuery & { include: boolean };

function resetTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function FindPersonPanel({ jobId, onClose, onContactsChanged }: Props) {
  const [status, setStatus] = useState<PeopleFinderStatus | null>(null);
  const [plan, setPlan] = useState<SearchPlan | null>(null);
  const [planNote, setPlanNote] = useState<string | null>(null);
  const [queries, setQueries] = useState<EditableQuery[]>([]);
  const [useLocation, setUseLocation] = useState(true);
  const [planning, setPlanning] = useState(false);
  const [searching, setSearching] = useState(false);
  const [people, setPeople] = useState<RankedPerson[] | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refreshStatus = async () => {
    const res = await getPeopleFinderStatus();
    if (res.success) setStatus(res.status);
  };

  useEffect(() => {
    getPeopleFinderStatus().then((res) => {
      if (res.success) setStatus(res.status);
    });
  }, []);

  const onPlan = async () => {
    setPlanning(true);
    setError(null);
    const res = await planPeopleSearch(jobId);
    setPlanning(false);
    if (!res.success) {
      setError(res.message);
      return;
    }
    setPlan(res.plan);
    setPlanNote(res.note ?? null);
    setQueries(res.plan.queries.map((q) => ({ ...q, include: true })));
  };

  const updateQuery = (i: number, patch: Partial<EditableQuery>) =>
    setQueries((qs) => qs.map((q, j) => (j === i ? { ...q, ...patch } : q)));

  const chosen = queries.filter((q) => q.include && q.title.trim().length >= 2);

  const onSearch = async () => {
    setSearching(true);
    setError(null);
    const res = await searchPeople(
      jobId,
      chosen.map(({ include: _include, ...q }) => q),
      { useLocation },
    );
    setSearching(false);
    await refreshStatus();
    if (!res.success) {
      setError(res.message);
      return;
    }
    setPeople(res.people);
    setSkipped(res.skipped);
    const parts = [
      `${res.people.length} people`,
      res.callsUsed > 0 ? `${res.callsUsed} free search${res.callsUsed === 1 ? "" : "es"} used` : null,
      res.fromCache > 0 ? `${res.fromCache} from this week's cache` : null,
      res.rankedBy === "ai" ? "ranked by your AI model" : "ranked by keywords (AI model unavailable)",
    ].filter(Boolean);
    setSummary(parts.join(" · "));
  };

  const onReenable = async () => {
    const res = await reenablePeopleFinder();
    if (res.success) setStatus(res.status);
    else toastError(res.message);
  };

  const searchLeft = status?.quota.search.left ?? 0;
  const emailLeft = status?.quota.email.left ?? 0;

  return (
    <div className="space-y-4 rounded-md border p-4" data-testid="find-person-panel">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-semibold">Find a person</p>
          <p className="text-xs text-muted-foreground">
            Your AI model plans who to look for; Monid&apos;s free search finds them. Results come from public profiles and
            can be out of date.
          </p>
        </div>
        <Button variant="ghost" size="icon" aria-label="Close Find a person" onClick={onClose}>
          <X className="h-4 w-4" />
        </Button>
      </div>

      {status && (
        <p className="text-xs text-muted-foreground" data-testid="people-finder-quota">
          Free today: {searchLeft}/{status.quota.search.limit} searches · {emailLeft}/{status.quota.email.limit} email
          lookups · resets at {resetTime(status.resetsAt)}
        </p>
      )}

      {status?.disabledReason && (
        <div className="space-y-2 rounded-md border border-amber-500/50 bg-amber-50 p-3 text-sm dark:bg-amber-950/30">
          <p className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 text-amber-600" /> Find a person is switched off
          </p>
          <p>{status.disabledReason}</p>
          <p className="text-xs text-muted-foreground">
            Check your Monid account&apos;s wallet and activity first. Switch it back on only if nothing was charged.
          </p>
          <Button size="sm" variant="outline" onClick={onReenable}>
            I checked — switch it back on
          </Button>
        </div>
      )}

      {status && !status.hasKey && (
        <p className="text-sm">
          Add your free Monid API key in{" "}
          <Link href="/dashboard/settings" className="text-primary underline-offset-4 hover:underline">
            Settings → API Keys
          </Link>{" "}
          to search. Planning with your AI model works without it.
        </p>
      )}

      {!plan && (
        <Button size="sm" className="gap-1" onClick={onPlan} disabled={planning}>
          {planning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          Plan who to look for
        </Button>
      )}

      {plan && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            At {plan.company} · {plan.source === "ai" ? "planned by your AI model" : "standard plan"}. Edit or untick
            before searching. Every keyword must appear in a profile, so keep keywords to one or two words.
          </p>
          {usableLocation(plan.location) && (
            <label className="flex items-center gap-2 text-xs">
              <Checkbox checked={useLocation} onChange={(e) => setUseLocation(e.target.checked)} />
              Only people based in {usableLocation(plan.location)}
            </label>
          )}
          {planNote && <p className="text-xs text-amber-700 dark:text-amber-400">{planNote}</p>}
          <ul className="space-y-2">
            {queries.map((q, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 text-sm">
                <Checkbox
                  checked={q.include}
                  onChange={(e) => updateQuery(i, { include: e.target.checked })}
                  aria-label={`Include ${PERSON_ROLE_LABELS[q.role]} search`}
                />
                <span className="w-28 shrink-0 text-xs text-muted-foreground">{PERSON_ROLE_LABELS[q.role]}</span>
                <Input
                  className="h-7 w-44"
                  value={q.title}
                  onChange={(e) => updateQuery(i, { title: e.target.value })}
                  aria-label={`${PERSON_ROLE_LABELS[q.role]} title`}
                />
                <Input
                  className="h-7 w-48"
                  placeholder="extra keywords"
                  value={q.keywords ?? ""}
                  onChange={(e) => updateQuery(i, { keywords: e.target.value })}
                  aria-label={`${PERSON_ROLE_LABELS[q.role]} keywords`}
                />
                {q.why && <span className="text-xs text-muted-foreground">{q.why}</span>}
              </li>
            ))}
          </ul>
          <Button
            size="sm"
            className="gap-1"
            onClick={onSearch}
            disabled={
              searching || chosen.length === 0 || !status?.hasKey || !!status?.disabledReason || searchLeft <= 0
            }
            title={searchLeft <= 0 ? "Free searches are used up for today" : undefined}
          >
            {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
            Search (uses up to {chosen.length} free search{chosen.length === 1 ? "" : "es"})
          </Button>
        </div>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}

      {summary && <p className="text-xs text-muted-foreground">{summary}</p>}
      {skipped.length > 0 && (
        <ul className="list-disc pl-5 text-xs text-amber-700 dark:text-amber-400">
          {skipped.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      )}

      {people && people.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Nobody matched. Try a broader title (for example &quot;Talent Acquisition&quot; or &quot;Engineering
          Manager&quot;) or remove the extra keywords.
        </p>
      )}

      {people && people.length > 0 && (
        <ul className="space-y-2">
          {people.map((p) => (
            <FoundPersonCard
              key={p.key}
              jobId={jobId}
              person={p}
              emailLookupsLeft={emailLeft}
              onAdded={onContactsChanged}
              onQuotaUsed={refreshStatus}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
