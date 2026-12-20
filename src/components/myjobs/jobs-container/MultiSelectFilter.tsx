"use client";

// Fork: searchable multi-select dropdown for the My Jobs filter bar.
import { useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "../../ui/button";
import { Badge } from "../../ui/badge";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "../../ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { cn } from "@/lib/utils";

export type FilterOption = { value: string; label: string };

export function MultiSelectFilter({
  label,
  options,
  selected,
  onChange,
  searchable = true,
}: {
  label: string;
  options: FilterOption[];
  selected: string[];
  onChange: (next: string[]) => void;
  searchable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const picked = new Set(selected);
  const first = options.find((o) => picked.has(o.value))?.label;

  const toggle = (value: string) =>
    onChange(picked.has(value) ? selected.filter((v) => v !== value) : [...selected, value]);

  // Picked options first, so they stay in view in a long list.
  const ordered = [
    ...options.filter((o) => picked.has(o.value)),
    ...options.filter((o) => !picked.has(o.value)),
  ];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={`Filter by ${label.toLowerCase()}`}
          className={cn(
            "h-8 max-w-[220px] justify-between gap-1.5 font-normal",
            selected.length > 0 && "border-primary/60 bg-primary/5",
          )}
        >
          <span className="truncate">
            {selected.length === 0 ? (
              <span className="text-muted-foreground">{label}</span>
            ) : (
              <>
                <span className="text-muted-foreground">{label}: </span>
                {first ?? selected[0]}
              </>
            )}
          </span>
          {selected.length > 1 && (
            <Badge variant="secondary" className="h-5 shrink-0 px-1.5 text-[11px]">
              +{selected.length - 1}
            </Badge>
          )}
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <Command>
          {searchable && <CommandInput placeholder={`Search ${label.toLowerCase()}...`} />}
          <CommandList>
            <CommandEmpty>No {label.toLowerCase()} found.</CommandEmpty>
            <CommandGroup>
              {ordered.map((o) => (
                <CommandItem
                  key={o.value}
                  value={`${o.label} ${o.value}`}
                  onSelect={() => toggle(o.value)}
                  className="gap-2"
                >
                  <span
                    className={cn(
                      "flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border border-primary",
                      picked.has(o.value) ? "bg-primary text-primary-foreground" : "opacity-50",
                    )}
                  >
                    {picked.has(o.value) && <Check className="h-3 w-3" />}
                  </span>
                  <span className="truncate">{o.label}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
          {selected.length > 0 && (
            <div className="border-t p-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 w-full text-xs"
                onClick={() => onChange([])}
              >
                Clear {label.toLowerCase()}
              </Button>
            </div>
          )}
        </Command>
      </PopoverContent>
    </Popover>
  );
}
