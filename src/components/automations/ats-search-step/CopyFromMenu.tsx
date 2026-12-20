"use client";

// Fork: small "Copy from…" menu beside a Step 2 field label. Picking an
// automation adds its values to the field; values already there are skipped.
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { CopySource } from "./copyFrom";

export function CopyFromMenu({
  sources,
  plural,
  onPick,
}: {
  sources: CopySource[];
  plural: string;
  onPick: (source: CopySource) => void;
}) {
  if (sources.length === 0) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 gap-1.5 px-2 text-xs text-muted-foreground"
          aria-label={`Copy ${plural} from another automation`}
        >
          <Copy className="h-3.5 w-3.5" />
          Copy from…
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72 max-h-80 overflow-y-auto">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          Add {plural} from another automation
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {sources.map((s) => (
          <DropdownMenuItem
            key={s.id}
            onSelect={() => onPick(s)}
            className="flex flex-col items-start gap-0.5"
          >
            <span className="w-full truncate font-medium">{s.name}</span>
            <span className="w-full truncate text-xs text-muted-foreground">
              {s.values.length} · {s.values.join(", ")}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
