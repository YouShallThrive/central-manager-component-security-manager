import { useMutation, useQueries, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Check, Copy, Loader2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { type ProcessSite, ProcessSiteList } from "@/components/ProcessSiteList";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  actionLabel,
  coversText,
  type FixAction,
  jobReport,
  type ReportJob,
  statusLabel,
  targetVersion,
  vulnText,
} from "@/lib/stagingFixReport";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
  fixesVuln,
  groupBySection,
  sectionSummary,
} from "../../convex/fixSections";

type Action = FixAction;
export type RunTarget = "staging" | "production";

const actionKey = (a: Action) => `${a.kind}:${a.slug}`;

const STATUS_CLASS: Record<string, string> = {
  queued: "text-muted-foreground",
  pending: "text-muted-foreground",
  running: "border-blue-300 text-blue-700 bg-blue-50 dark:bg-blue-950/30",
  done: "border-emerald-300 text-emerald-700 bg-emerald-50 dark:bg-emerald-950/30",
  failed: "border-red-300 text-red-700 bg-red-50 dark:bg-red-950/30",
  skipped: "border-amber-300 text-amber-700 bg-amber-50 dark:bg-amber-950/30",
  needs_check:
    "border-orange-300 text-orange-700 bg-orange-50 dark:bg-orange-950/30",
};

function StatusBadge({ status, muted }: { status: string; muted?: boolean }) {
  return (
    <Badge
      variant="outline"
      className={`text-xs ${muted ? "text-muted-foreground" : (STATUS_CLASS[status] ?? "")}`}
    >
      {status === "running" && <Loader2 className="animate-spin" />}
      {statusLabel(status)}
    </Badge>
  );
}

function Detail({ text }: { text: string }) {
  const long = text.length > 240 || text.split("\n").length > 4;
  const pre = (
    <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded bg-muted/60 px-2 py-1 font-mono text-[11px] text-muted-foreground">
      {text}
    </pre>
  );
  if (!long) return pre;
  return (
    <details className="group">
      <summary className="cursor-pointer select-none text-[11px] text-muted-foreground hover:text-foreground">
        <span className="group-open:hidden">Show details</span>
        <span className="hidden group-open:inline">Hide details</span>
      </summary>
      <div className="mt-1">{pre}</div>
    </details>
  );
}

function ActionLine({
  action,
  showStatus,
}: {
  action: Action;
  showStatus?: boolean;
}) {
  const label = actionLabel(action);
  const covers = coversText(action);
  const target = targetVersion(action);
  const versions =
    action.kind !== "activate_wordfence"
      ? [
          action.fromVersion && `v${action.fromVersion}`,
          target
            ? `v${target}`
            : action.status === "skipped"
              ? undefined
              : "latest",
        ]
          .filter(Boolean)
          .join(" → ")
      : "";
  const vuln = vulnText(action);
  const why = action.reason ?? action.note;
  const whyClass =
    action.reason && action.tone !== "ok"
      ? "text-amber-700 dark:text-amber-400"
      : "text-muted-foreground";
  return (
    <div className="flex items-start gap-2 text-xs">
      {showStatus && (
        <span className="shrink-0">
          <StatusBadge
            status={action.status}
            muted={action.status === "skipped" && action.tone === "ok"}
          />
        </span>
      )}
      <div className="min-w-0 flex-1 space-y-1 pt-0.5">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="font-medium">{label}</span>
          {versions && (
            <span className="text-muted-foreground tabular-nums">
              {versions}
            </span>
          )}
          {vuln &&
            (fixesVuln(action) ? (
              <Badge
                variant="outline"
                className="border-red-300 bg-red-50 px-1.5 py-0 text-[10px] font-normal text-red-700 dark:bg-red-950/30"
              >
                {vuln}
              </Badge>
            ) : (
              <span className="text-muted-foreground">({vuln})</span>
            ))}
          {covers && <span className="text-muted-foreground">({covers})</span>}
        </div>
        {why && <p className={`break-words ${whyClass}`}>{why}</p>}
        {action.detail && <Detail text={action.detail} />}
      </div>
    </div>
  );
}

/** A site's actions under section headers (Plugins, Themes, Core,
 *  Security) with per-section counts; empty sections are omitted. */
function ActionSections({
  actions,
  mode,
}: {
  actions: Action[];
  mode: "plan" | "run";
}) {
  return (
    <div className="space-y-2.5">
      {groupBySection(actions).map(g => {
        const counts = sectionSummary(g, mode);
        return (
          <div key={g.section} className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {g.label}
              {counts && (
                <span className="font-normal normal-case tracking-normal">
                  {" "}
                  · {counts}
                </span>
              )}
            </div>
            {g.actions.map(a => (
              <ActionLine
                key={actionKey(a)}
                action={a}
                showStatus={mode === "run"}
              />
            ))}
          </div>
        );
      })}
    </div>
  );
}

function CopyReport({ job }: { job: ReportJob }) {
  const text = jobReport(job);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy — select the text and copy it manually");
    }
  };
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">
          Report
        </span>
        <Button size="sm" variant="outline" onClick={copy}>
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <textarea
        readOnly
        value={text}
        onFocus={e => e.currentTarget.select()}
        className="h-32 w-full resize-y rounded-md border bg-muted/40 px-2 py-1.5 font-mono text-[11px] leading-snug"
      />
    </div>
  );
}

function PlanView({
  target,
  siteIds,
  onStarted,
  onCancel,
}: {
  target: RunTarget;
  siteIds: Id<"sites">[];
  onStarted: (jobId: Id<"stagingFixJobs">) => void;
  onCancel: () => void;
}) {
  // One query per site: a single query for many sites exceeds Convex's time limit
  const key = siteIds.join();
  const queries = useMemo(
    () =>
      Object.fromEntries(
        (key ? (key.split(",") as Id<"sites">[]) : []).map(id => [
          id,
          { query: api.stagingFix.plan, args: { siteIds: [id], target } },
        ]),
      ),
    [key, target],
  );
  const results = useQueries(queries);
  const loaded = siteIds.map(
    id => results[id] as FunctionReturnType<typeof api.stagingFix.plan> | Error | undefined,
  );
  const failed = loaded.find(r => r instanceof Error);
  if (failed) throw failed;
  const plans = loaded.every(r => r !== undefined)
    ? loaded.flatMap(r => r as Exclude<typeof r, Error | undefined>)
    : undefined;
  const start = useMutation(api.stagingFix.start);
  const [starting, setStarting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const production = target === "production";
  const runnable = plans?.filter(p => !p.skipReason) ?? [];

  const handleStart = async () => {
    setStarting(true);
    try {
      onStarted(await start({ siteIds, target }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to start");
    } finally {
      setStarting(false);
    }
  };

  const count = `${runnable.length} ${target} site${runnable.length !== 1 ? "s" : ""}`;
  const rows: ProcessSite[] = (plans ?? []).map(p => {
    const status = p.skipReason ? "skipped" : "ready";
    return {
      key: p.siteId,
      domain: p.domain,
      status,
      actions: p.actions,
      badge: <StatusBadge status={status} />,
      message: p.skipReason,
      details: p.skipReason ? undefined : (
        <ActionSections actions={p.actions} mode="plan" />
      ),
    };
  });

  return (
    <>
      <DialogHeader>
        <DialogTitle>Process on {target} — dry run</DialogTitle>
        <DialogDescription>
          {production
            ? "Every available plugin, theme and WordPress core update is applied to the PRODUCTION sites, and Wordfence is activated where it's installed but off. Each site is backed up on Rocket.net first and left unchanged if the backup fails. These backups are deleted after 30 days. Its cache is cleared afterwards."
            : "Every available plugin, theme and WordPress core update is applied, only to each site's Rocket.net staging copy, and its cache is cleared afterwards. Production sites are never touched."}
          {plans &&
            ` ${runnable.length} will run, ${plans.length - runnable.length} skipped.`}
        </DialogDescription>
      </DialogHeader>
      {plans === undefined ? (
        <div className="rounded-md border p-6 text-center text-sm text-muted-foreground">
          Building plan…
        </div>
      ) : (
        <ProcessSiteList sites={rows} mode="plan" />
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>
          Close
        </Button>
        <Button
          variant={production ? "destructive" : "default"}
          onClick={() => setConfirming(true)}
          disabled={!plans || runnable.length === 0 || starting}
        >
          {starting && <Loader2 className="size-4 animate-spin" />}
          Run on {count}
        </Button>
      </DialogFooter>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Are you sure you want to run this process on {count}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {production
                ? "These are real production sites. Their plugins, themes and WordPress core will be updated now, and visitors can be affected."
                : "The staging copies will be updated. Production sites are not touched."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleStart}>
              Yes, run on {count}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function JobView({
  jobId,
  onClose,
}: {
  jobId: Id<"stagingFixJobs">;
  onClose: () => void;
}) {
  const job = useQuery(api.stagingFix.job, { jobId });
  const cancel = useMutation(api.stagingFix.cancel);
  const running = job?.status === "running";
  const cancelling = running && !!job?.cancelledAt;
  const state = cancelling
    ? "cancelling, waiting for updates already started"
    : running
      ? "running"
      : job?.cancelledAt
        ? "cancelled"
        : "finished";
  const handleCancel = async () => {
    try {
      await cancel({ jobId });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to cancel");
    }
  };
  const counts = new Map<string, number>();
  for (const i of job?.items ?? [])
    counts.set(i.status, (counts.get(i.status) ?? 0) + 1);

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          {job ? `Process on ${job.target}` : "Process"}
          {job?.status === "running" && (
            <Loader2 className="size-4 animate-spin" />
          )}
        </DialogTitle>
        <DialogDescription>
          {job
            ? `Started ${new Date(job._creationTime).toLocaleString()} · ${state}`
            : "Loading…"}
        </DialogDescription>
      </DialogHeader>
      {job && (
        <div className="flex flex-wrap gap-2">
          {["queued", "running", "done", "failed", "skipped"].map(
            s =>
              (counts.get(s) ?? 0) > 0 && (
                <span
                  key={s}
                  className="flex items-center gap-1 text-xs tabular-nums"
                >
                  <StatusBadge status={s} />
                  {counts.get(s)}
                </span>
              ),
          )}
        </div>
      )}
      {job && (
        <ProcessSiteList
          mode="run"
          sites={job.items.map(i => ({
            key: i._id,
            domain: i.domain,
            status: i.status,
            actions: i.actions,
            badge: <StatusBadge status={i.status} />,
            meta: i.stagingSiteId ? `staging #${i.stagingSiteId}` : undefined,
            message: i.error ?? i.phase,
            messageClass: i.error ? "text-red-600" : undefined,
            details:
              i.status !== "skipped" && i.actions.length > 0 ? (
                <ActionSections actions={i.actions} mode="run" />
              ) : undefined,
          }))}
        />
      )}
      {job?.status === "done" && (
        <p className="text-xs text-muted-foreground">
          {job.target === "production"
            ? "Versions are re-read from each production site after each change. Check the sites now."
            : "Versions are re-read from staging after each change. Review staging before pushing anything to production."}
        </p>
      )}
      {job && <CopyReport job={job} />}
      <DialogFooter>
        {running && (
          <Button variant="outline" onClick={handleCancel} disabled={cancelling}>
            {cancelling && <Loader2 className="size-4 animate-spin" />}
            {cancelling ? "Cancelling..." : "Cancel run"}
          </Button>
        )}
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
      </DialogFooter>
    </>
  );
}

export function StagingFixDialog({
  target,
  open,
  onOpenChange,
  siteIds,
  jobId,
  onJobStarted,
}: {
  target: RunTarget;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  siteIds: Id<"sites">[];
  jobId: Id<"stagingFixJobs"> | null;
  onJobStarted: (jobId: Id<"stagingFixJobs">) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[90vh] w-[90vw] max-h-[90vh] max-w-[90vw] flex-col overflow-y-auto sm:max-w-[90vw] [&>*]:shrink-0 [&>[data-slot=dialog-footer]]:mt-auto">
        {jobId ? (
          <JobView jobId={jobId} onClose={() => onOpenChange(false)} />
        ) : (
          open && (
            <PlanView
              target={target}
              siteIds={siteIds}
              onStarted={onJobStarted}
              onCancel={() => onOpenChange(false)}
            />
          )
        )}
      </DialogContent>
    </Dialog>
  );
}
