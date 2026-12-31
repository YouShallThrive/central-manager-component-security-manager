import { ChevronRight, Search } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  filterSites,
  type ListSite,
  type ResultFilter,
  type SiteSort,
  siteCounts,
  sortSites,
} from "@/lib/siteList";
import { statusLabel } from "@/lib/stagingFixReport";

export type ProcessSite = ListSite & {
  key: string;
  badge?: ReactNode;
  meta?: string;
  message?: string;
  messageClass?: string;
  details?: ReactNode;
};

const COUNT_TEXT = [
  ["done", "updated", "text-emerald-600 dark:text-emerald-400"],
  ["failed", "failed", "text-red-600 dark:text-red-400"],
  ["needs_check", "need check", "text-orange-600 dark:text-orange-400"],
  ["skipped", "skipped", "text-amber-600 dark:text-amber-400"],
  ["pending", "pending", "text-muted-foreground"],
] as const;

function Filter({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: [string, string][];
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-full sm:w-[190px]" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map(([v, text]) => (
          <SelectItem key={v} value={v}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function ProcessSiteList({
  sites,
  mode,
}: {
  sites: ProcessSite[];
  mode: "plan" | "run";
}) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [result, setResult] = useState<ResultFilter>("all");
  const [sort, setSort] = useState<SiteSort>("domain");
  const [open, setOpen] = useState<Set<string>>(new Set());

  const visible = sortSites(
    filterSites(sites, { search, status, result }),
    sort,
    mode,
  );
  const statuses =
    mode === "plan"
      ? ["ready", "skipped"]
      : ["queued", "running", "done", "failed", "skipped"];

  const toggle = (key: string) =>
    setOpen(prev => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const setAll = (expand: boolean) =>
    setOpen(prev => {
      const next = new Set(prev);
      for (const s of visible) {
        if (expand && s.details) next.add(s.key);
        else next.delete(s.key);
      }
      return next;
    });

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search domains..."
            aria-label="Search domains"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Filter
          label="Filter by status"
          value={status}
          onChange={setStatus}
          options={[
            ["all", "All statuses"],
            ...statuses.map(s => [s, statusLabel(s)] as [string, string]),
          ]}
        />
        <Filter
          label="Filter by result"
          value={result}
          onChange={v => setResult(v as ResultFilter)}
          options={
            mode === "plan"
              ? [
                  ["all", "All results"],
                  ["vuln", "Has vulnerabilities"],
                ]
              : [
                  ["all", "All results"],
                  ["failed", "Has failed"],
                  ["needs_check", "Needs check"],
                  ["skipped", "Has skipped"],
                  ["vuln", "Open vulnerability"],
                ]
          }
        />
        <Filter
          label="Sort sites"
          value={sort}
          onChange={v => setSort(v as SiteSort)}
          options={[
            ["domain", "Domain A to Z"],
            ["domain_desc", "Domain Z to A"],
            ["status", "Status"],
            ...(mode === "run"
              ? ([["failed", "Most failed"]] as [string, string][])
              : []),
            ["updates", mode === "run" ? "Most updated" : "Most updates"],
          ]}
        />
        <Button size="sm" variant="outline" onClick={() => setAll(true)}>
          Expand all
        </Button>
        <Button size="sm" variant="outline" onClick={() => setAll(false)}>
          Collapse all
        </Button>
        <span className="text-xs tabular-nums text-muted-foreground">
          {visible.length} of {sites.length} site
          {sites.length !== 1 ? "s" : ""}
        </span>
      </div>
      <div className="max-h-[50vh] overflow-y-auto rounded-md border divide-y">
        {visible.length === 0 && (
          <div className="p-6 text-center text-sm text-muted-foreground">
            No sites match your filters
          </div>
        )}
        {visible.map(s => {
          const expanded = !!s.details && open.has(s.key);
          const counts = siteCounts(s.actions);
          return (
            <div key={s.key}>
              <button
                type="button"
                onClick={() => toggle(s.key)}
                disabled={!s.details}
                aria-expanded={s.details ? expanded : undefined}
                className="flex w-full flex-wrap items-center gap-2 p-3 text-left enabled:hover:bg-muted/40"
              >
                <ChevronRight
                  className={`size-4 shrink-0 text-muted-foreground transition-transform ${expanded ? "rotate-90" : ""} ${s.details ? "" : "invisible"}`}
                />
                {s.badge}
                <span className="break-all text-sm font-medium">
                  {s.domain}
                </span>
                {s.meta && (
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {s.meta}
                  </span>
                )}
                {s.message && (
                  <span
                    className={`w-full break-words pl-6 text-xs sm:w-auto sm:pl-0 ${s.messageClass ?? "text-muted-foreground"}`}
                  >
                    {s.message}
                  </span>
                )}
                <span className="ml-auto flex flex-wrap gap-2 text-xs tabular-nums">
                  {mode === "plan"
                    ? s.status !== "skipped" && (
                        <span className="text-muted-foreground">
                          {s.actions.length} planned
                        </span>
                      )
                    : s.status !== "skipped" &&
                      COUNT_TEXT.map(
                        ([key, text, color]) =>
                          counts[key] > 0 && (
                            <span key={key} className={color}>
                              {counts[key]} {text}
                            </span>
                          ),
                      )}
                </span>
              </button>
              {expanded && <div className="px-3 pb-3 sm:pl-9">{s.details}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
