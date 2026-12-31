import { fixesVuln } from "../../convex/fixSections";
import type { FixAction } from "./stagingFixReport";

export type ListSite = {
  domain: string;
  status: string;
  actions: FixAction[];
};

export type SiteSort =
  | "domain"
  | "domain_desc"
  | "status"
  | "failed"
  | "updates";

export type ResultFilter =
  | "all"
  | "failed"
  | "needs_check"
  | "skipped"
  | "vuln";

export type SiteFilters = {
  search: string;
  status: string;
  result: ResultFilter;
};

const STATUS_ORDER = [
  "failed",
  "running",
  "queued",
  "ready",
  "done",
  "skipped",
];

export function siteCounts(actions: FixAction[]) {
  const n = (s: string) => actions.filter(a => a.status === s).length;
  return {
    done: n("done"),
    failed: n("failed"),
    needs_check: n("needs_check"),
    skipped: n("skipped"),
    pending: n("pending"),
  };
}

const matchesResult = (s: ListSite, result: ResultFilter) => {
  if (result === "all") return true;
  if (result === "vuln")
    return s.actions.some(a => a.status !== "done" && fixesVuln(a));
  if (result === "failed" && s.status === "failed") return true;
  return s.actions.some(a => a.status === result);
};

export function filterSites<T extends ListSite>(
  sites: T[],
  { search, status, result }: SiteFilters,
): T[] {
  const q = search.trim().toLowerCase();
  return sites.filter(
    s =>
      (!q || s.domain.toLowerCase().includes(q)) &&
      (status === "all" || s.status === status) &&
      matchesResult(s, result),
  );
}

/** `run` sorts "updates" by finished updates; a dry run by planned ones. */
export function sortSites<T extends ListSite>(
  sites: T[],
  sort: SiteSort,
  mode: "plan" | "run",
): T[] {
  const byDomain = (a: T, b: T) => a.domain.localeCompare(b.domain);
  const updates = (s: T) =>
    mode === "plan"
      ? s.status === "skipped"
        ? 0
        : s.actions.length
      : siteCounts(s.actions).done;
  return [...sites].sort((a, b) => {
    if (sort === "domain") return byDomain(a, b);
    if (sort === "domain_desc") return byDomain(b, a);
    const diff =
      sort === "status"
        ? STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status)
        : sort === "failed"
          ? siteCounts(b.actions).failed - siteCounts(a.actions).failed
          : updates(b) - updates(a);
    return diff || byDomain(a, b);
  });
}
