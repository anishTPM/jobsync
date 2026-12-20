"use client";
// Fork: per-operation primary + fallback model (Settings → AI Routing).
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  AiProvider,
  DeepseekModel,
  GeminiModel,
  OpenaiModel,
} from "@/models/ai.model";
import type { AiModelRef, AiOperation, AiRoute } from "@/models/userSettings.model";
import { AI_PROVIDERS, PROVIDER_REGISTRY } from "@/lib/ai/provider-registry";
import { AI_OPERATIONS } from "@/lib/ai/routing";
import { getUserSettings, updateAiRoutes } from "@/actions/userSettings.actions";
import { toastError, toastSuccess } from "@/lib/toast";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";

type Routes = Partial<Record<AiOperation, AiRoute>>;
type Slot = "primary" | "fallback";
const NONE = "__none";

const STATIC_MODELS: Partial<Record<string, string[]>> = {
  [AiProvider.OPENAI]: Object.values(OpenaiModel),
  [AiProvider.DEEPSEEK]: Object.values(DeepseekModel),
  [AiProvider.GEMINI]: Object.values(GeminiModel),
};

// Model names per provider, fetched once per page visit; typing any name still works.
function useModelLists(providers: string[]) {
  const [fetched, setFetched] = useState<Record<string, string[]>>({});
  const key = [...new Set(providers)].sort().join(",");
  useEffect(() => {
    let cancelled = false;
    for (const id of key.split(",").filter(Boolean)) {
      const entry = PROVIDER_REGISTRY[id];
      if (!entry?.modelsEndpoint) continue;
      fetch(`/api/ai/${entry.modelsEndpoint}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          const models = data ? entry.parseModelsResponse?.(data) ?? [] : [];
          if (!cancelled) setFetched((l) => ({ ...l, [id]: models }));
        })
        .catch(() => { if (!cancelled) setFetched((l) => ({ ...l, [id]: [] })); });
    }
    return () => { cancelled = true; };
  }, [key]);
  const lists: Record<string, string[]> = {};
  for (const id of key.split(",").filter(Boolean)) {
    const got = fetched[id];
    const known = got?.length ? got : STATIC_MODELS[id];
    if (known || got || !PROVIDER_REGISTRY[id]?.modelsEndpoint) lists[id] = known ?? [];
  }
  return lists;
}

function ModelPicker({
  value, slot, op, lists, onChange,
}: {
  value?: AiModelRef;
  slot: Slot;
  op: AiOperation;
  lists: Record<string, string[]>;
  onChange: (ref: AiModelRef | undefined) => void;
}) {
  const provider = value?.provider ?? "";
  const listId = `ai-route-${op}-${slot}`;
  return (
    <div className="flex flex-wrap gap-2">
      <Select
        value={provider || NONE}
        onValueChange={(p) => onChange(p === NONE ? undefined : { provider: p as AiProvider, model: "" })}
      >
        <SelectTrigger className="w-[170px]" aria-label={`${slot} provider`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>{slot === "primary" ? "Default model" : "No fallback"}</SelectItem>
          {AI_PROVIDERS.map((id) => (
            <SelectItem key={id} value={id}>{PROVIDER_REGISTRY[id].displayName}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      {provider && (
        <>
          <Input
            className="w-[240px]"
            list={listId}
            aria-label={`${slot} model`}
            placeholder={lists[provider] ? "Pick or type a model" : "Loading models…"}
            value={value?.model ?? ""}
            onChange={(e) => onChange({ provider: provider as AiProvider, model: e.target.value })}
          />
          <datalist id={listId}>
            {(lists[provider] ?? []).map((m) => <option key={m} value={m} />)}
          </datalist>
        </>
      )}
    </div>
  );
}

export default function AiRoutingSettings() {
  const [routes, setRoutes] = useState<Routes>({});
  const [defaultLabel, setDefaultLabel] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getUserSettings()
      .then((res) => {
        const ai = res?.data?.settings?.ai;
        if (ai) {
          setRoutes(ai.routes ?? {});
          const name = PROVIDER_REGISTRY[ai.provider]?.displayName ?? ai.provider;
          setDefaultLabel(ai.model ? `${name} · ${ai.model}` : `${name} (no model picked)`);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const used = Object.values(routes).flatMap((r) => [r?.primary?.provider, r?.fallback?.provider]).filter(Boolean) as string[];
  const lists = useModelLists(used);

  const set = (op: AiOperation, slot: Slot, ref: AiModelRef | undefined) =>
    setRoutes((r) => ({ ...r, [op]: { ...r[op], [slot]: ref } }));

  const copyToAll = (op: AiOperation) =>
    setRoutes((r) => Object.fromEntries(AI_OPERATIONS.map(({ id }) => [id, { ...r[op] }])) as Routes);

  const save = async () => {
    const incomplete = AI_OPERATIONS.find(({ id }) =>
      (["primary", "fallback"] as Slot[]).some((s) => routes[id]?.[s] && !routes[id]?.[s]?.model.trim()));
    if (incomplete) {
      toastError(`Pick a model for "${incomplete.label}", or set it back to Default / No fallback.`);
      return;
    }
    setSaving(true);
    try {
      const res = await updateAiRoutes(routes);
      if (res?.success) toastSuccess("AI routing saved.", "Saved!");
      else toastError(res?.message || "Failed to save AI routing.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Loading settings…</div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-lg font-medium">AI Routing</h3>
        <p className="text-sm text-muted-foreground">
          Pick which model each AI feature uses, and a fallback to try if that model fails
          (error, rate limit, timeout or missing key). Default model: <b>{defaultLabel}</b>.
          API keys stay in Settings → API Keys.
        </p>
      </div>
      <div className="divide-y rounded-md border">
        {AI_OPERATIONS.map(({ id, label, hint }) => (
          <div key={id} className="space-y-3 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <div className="font-medium">{label}</div>
                <div className="text-xs text-muted-foreground">{hint}</div>
              </div>
              <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => copyToAll(id)}>
                Use for all
              </Button>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {(["primary", "fallback"] as Slot[]).map((slot) => (
                <div key={slot} className="space-y-1">
                  <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {slot === "primary" ? "Primary" : "Fallback"}
                  </div>
                  <ModelPicker value={routes[id]?.[slot]} slot={slot} op={id} lists={lists} onChange={(ref) => set(id, slot, ref)} />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        The fallback only takes over before any text has arrived; a reply that breaks halfway is not restarted.
      </p>
      <Button onClick={save} disabled={saving}>
        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Save
      </Button>
    </div>
  );
}
