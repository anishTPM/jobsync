// Fork: "Copy from" another automation for the Step 2 targeting fields.
import type { AtsConfigValue } from "./types";

export type CopyField = "targetTitles" | "keywords" | "locations";

export type CopySource = { id: string; name: string; values: string[] };

type AutomationLike = { id: string; name: string; sourceConfig?: string | null };

function readConfig(sc?: string | null): AtsConfigValue | null {
  if (!sc) return null;
  try {
    const parsed = JSON.parse(sc);
    return parsed?.greenhouse ?? parsed?.lever ?? parsed?.ashby ?? null;
  } catch {
    return null;
  }
}

/** Other automations that have values for this field, by name. */
export function copySources(
  automations: AutomationLike[],
  field: CopyField,
  excludeId?: string | null,
): CopySource[] {
  return automations
    .filter((a) => a.id !== excludeId)
    .map((a) => {
      const raw = readConfig(a.sourceConfig)?.[field];
      const values = Array.isArray(raw)
        ? raw.filter((v): v is string => typeof v === "string" && v.trim() !== "")
        : [];
      return { id: a.id, name: a.name, values };
    })
    .filter((s) => s.values.length > 0)
    .sort((x, y) => x.name.localeCompare(y.name));
}

/** Adds incoming values that are not already there (case-insensitive). */
export function mergeValues(current: string[], incoming: string[]) {
  const seen = new Set(current.map((v) => v.trim().toLowerCase()));
  const added: string[] = [];
  for (const v of incoming) {
    const key = v.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    added.push(v.trim());
  }
  return { next: [...current, ...added], added: added.length };
}
