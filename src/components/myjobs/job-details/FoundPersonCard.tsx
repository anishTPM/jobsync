"use client";

// Fork addition (Find a person): one search result, with Add / Link,
// an optional free email lookup and an AI-drafted outreach note.

import { useState } from "react";
import { Check, Copy, Loader2, Mail, MessageSquareText, UserPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toastError, toastSuccess } from "@/lib/toast";
import { addFoundPerson, draftOutreachNote, findPersonEmail } from "@/actions/peopleFinder.actions";
import {
  PERSON_ROLES,
  PERSON_ROLE_LABELS,
  type PersonRole,
  type RankedPerson,
} from "@/models/peopleFinder.model";

type Props = {
  jobId: string;
  person: RankedPerson;
  emailLookupsLeft: number;
  onAdded: () => void;
  onQuotaUsed: () => void;
};

export function FoundPersonCard({ jobId, person, emailLookupsLeft, onAdded, onQuotaUsed }: Props) {
  const [role, setRole] = useState<PersonRole>(person.suggestedRole);
  const [added, setAdded] = useState(person.alreadyOnJob);
  const [adding, setAdding] = useState(false);
  const [email, setEmail] = useState<{ value: string | null; verified: boolean | null } | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [copied, setCopied] = useState(false);

  const details = {
    name: person.name,
    headline: person.headline,
    company: person.company,
    location: person.location,
    linkedinUrl: person.linkedinUrl,
  };

  const onAdd = async () => {
    setAdding(true);
    const res = await addFoundPerson({
      jobId,
      role,
      existingContactId: person.existingContactId,
      email: email?.value ?? null,
      person: details,
    });
    setAdding(false);
    if (!res.success) {
      toastError(res.message, "Not added");
      return;
    }
    setAdded(true);
    toastSuccess(
      res.created ? `${person.name} saved as a contact and linked to this job.` : `${person.name} linked to this job.`,
      "Contact added",
    );
    onAdded();
  };

  const onFindEmail = async () => {
    setLookingUp(true);
    const res = await findPersonEmail(details);
    setLookingUp(false);
    onQuotaUsed();
    if (!res.success) {
      toastError(res.message, "Email lookup failed");
      return;
    }
    setEmail({ value: res.email, verified: res.verified });
  };

  const onDraft = async () => {
    setDrafting(true);
    const res = await draftOutreachNote(jobId, details, role);
    setDrafting(false);
    if (!res.success) {
      toastError(res.message, "No note drafted");
      return;
    }
    setNote(res.note);
  };

  const onCopy = async () => {
    if (!note) return;
    await navigator.clipboard.writeText(note);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <li className="space-y-2 rounded-md border p-3 text-sm" data-testid="found-person">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">{person.name}</span>
        {person.headline && <span className="text-muted-foreground">{person.headline}</span>}
        {person.location && <span className="text-muted-foreground">· {person.location}</span>}
        <Badge variant="outline" title="How useful contacting them looks, 0–100">
          {person.score}
        </Badge>
        {person.linkedinUrl && (
          <a
            href={person.linkedinUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary underline-offset-4 hover:underline"
          >
            LinkedIn
          </a>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{person.reason}</p>

      {email && (
        <p className="text-xs">
          {email.value ? (
            <>
              <a href={`mailto:${email.value}`} className="text-primary underline-offset-4 hover:underline">
                {email.value}
              </a>{" "}
              <span className="text-muted-foreground">
                {email.verified === true ? "(verified)" : email.verified === false ? "(not verified)" : ""}
              </span>
            </>
          ) : (
            <span className="text-muted-foreground">No work email found.</span>
          )}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Select value={role} onValueChange={(v) => setRole(v as PersonRole)} disabled={added}>
          <SelectTrigger className="h-7 w-[150px] text-xs" aria-label={`Role for ${person.name}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PERSON_ROLES.map((r) => (
              <SelectItem key={r} value={r}>
                {PERSON_ROLE_LABELS[r]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Button size="sm" className="h-7 gap-1" onClick={onAdd} disabled={added || adding}>
          {adding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : added ? <Check className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
          {added ? "On this job" : person.existingContactId ? "Link existing contact" : "Add to contacts"}
        </Button>

        {!email && (
          <Button
            size="sm"
            variant="outline"
            className="h-7 gap-1"
            onClick={onFindEmail}
            disabled={lookingUp || emailLookupsLeft <= 0 || !person.linkedinUrl}
            title={
              !person.linkedinUrl
                ? "The free email lookup needs a LinkedIn profile link"
                : emailLookupsLeft <= 0
                  ? "Free email lookups are used up for today"
                  : "Uses 1 free email lookup; can take up to a minute"
            }
          >
            {lookingUp ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
            Find work email
          </Button>
        )}

        <Button size="sm" variant="outline" className="h-7 gap-1" onClick={onDraft} disabled={drafting}>
          {drafting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MessageSquareText className="h-3.5 w-3.5" />}
          {note ? "Redraft note" : "Draft outreach note"}
        </Button>
      </div>

      {note !== null && (
        <div className="space-y-1">
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            aria-label={`Outreach note for ${person.name}`}
          />
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Fill in the [brackets] yourself before sending. {note.length}/300</span>
            <Button size="sm" variant="ghost" className="h-6 gap-1" onClick={onCopy}>
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}
