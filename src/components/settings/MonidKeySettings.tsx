"use client";

// Fork addition (Find a person): the Monid key, shown under API Keys. Monid
// is a people-search service, not an AI provider, so it has its own card.

import { useEffect, useState } from "react";
import { CheckCircle, Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { toastError, toastSuccess } from "@/lib/toast";
import {
  deleteMonidKey,
  getMonidKeyInfo,
  saveMonidKey,
  type MonidKeyInfo,
} from "@/actions/monidKey.actions";

function MonidKeySettings() {
  const [info, setInfo] = useState<MonidKeyInfo | null>(null);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await getMonidKeyInfo();
    if (res.success) setInfo(res.data);
  };

  useEffect(() => {
    getMonidKeyInfo().then((res) => {
      if (res.success) setInfo(res.data);
    });
  }, []);

  const onSave = async () => {
    setBusy(true);
    const res = await saveMonidKey(value);
    setBusy(false);
    if (!res.success) {
      toastError(res.message, "Monid key not saved");
      return;
    }
    toastSuccess("Monid key verified and saved.", "API key saved");
    setEditing(false);
    setValue("");
    await load();
  };

  const onDelete = async () => {
    setBusy(true);
    const res = await deleteMonidKey();
    setBusy(false);
    if (!res.success) {
      toastError(res.message);
      return;
    }
    toastSuccess("Monid key removed.", "API key deleted");
    await load();
  };

  return (
    <Card className="mt-4" data-testid="monid-key-card">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">Monid (Find a person)</CardTitle>
            <CardDescription className="text-sm">
              Free people search for a job&apos;s Contacts tab. Only Monid&apos;s free endpoints are called, and every call
              asks Monid to refuse anything that would cost money. Do not add a card or credit to the Monid account.
            </CardDescription>
          </div>
          {info?.saved ? (
            <Badge className="bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200 hover:bg-green-100 dark:hover:bg-green-900">
              <CheckCircle className="h-3 w-3 mr-1" />
              ····{info.last4}
            </Badge>
          ) : info?.envFallback ? (
            <Badge variant="secondary">From server .env</Badge>
          ) : (
            <Badge variant="secondary">Not configured</Badge>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {editing ? (
          <div className="space-y-3">
            <div>
              <Label htmlFor="key-monid">API Key</Label>
              <Input
                id="key-monid"
                type="password"
                placeholder="monid_live_..."
                value={value}
                onChange={(e) => setValue(e.target.value)}
                className="mt-1"
                autoComplete="off"
              />
            </div>
            <div className="flex gap-2">
              <Button size="sm" onClick={onSave} disabled={!value.trim() || busy}>
                {busy && <Loader2 className="mr-2 h-3 w-3 animate-spin" />}
                Verify & Save
              </Button>
              <Button size="sm" variant="outline" onClick={() => { setEditing(false); setValue(""); }}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
              {info?.saved ? "Replace key" : "Add key"}
            </Button>
            {info?.saved && (
              <Button size="sm" variant="ghost" className="text-red-600" onClick={onDelete} disabled={busy}>
                Remove
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default MonidKeySettings;
