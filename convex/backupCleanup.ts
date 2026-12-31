import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalQuery } from "./_generated/server";
import {
  type CloudBackup,
  isExpiredRunBackup,
  RETENTION_DAYS,
} from "./backupRetention";
import {
  ROCKET_API_BASE,
  rocketFetch,
  rocketGet,
  rocketHeaders,
} from "./stagingFix";

const BATCH_SIZE = 20;
const PAGE_SIZE = 100;

export const sitesWithProductionRuns = internalQuery({
  args: {},
  returns: v.array(v.object({ siteId: v.id("sites"), domain: v.string() })),
  handler: async ctx => {
    const sites = new Map<Id<"sites">, string>();
    for await (const job of ctx.db.query("stagingFixJobs")) {
      if (job.target !== "production") continue;
      const items = await ctx.db
        .query("stagingFixItems")
        .withIndex("by_job", q => q.eq("jobId", job._id))
        .collect();
      for (const item of items) sites.set(item.siteId, item.domain);
    }
    return [...sites].map(([siteId, domain]) => ({ siteId, domain }));
  },
});

export const run = internalAction({
  args: { offset: v.number() },
  returns: v.null(),
  handler: async (ctx, { offset }): Promise<null> => {
    if (offset === 0) {
      try {
        await ctx.runAction(internal.credentialSync.pullFromServerManagement, {});
      } catch (e) {
        console.warn("Credential sync warning:", e instanceof Error ? e.message : String(e));
      }
    }
    const sites = await ctx.runQuery(
      internal.backupCleanup.sitesWithProductionRuns,
      {},
    );
    for (const { siteId, domain } of sites.slice(offset, offset + BATCH_SIZE)) {
      let deleted = 0;
      const errors: string[] = [];
      try {
        const site = await ctx.runQuery(internal.stagingFix.siteForFix, {
          siteId,
        });
        if (!site?.apiToken) continue;
        const token = site.apiToken;
        const backups: CloudBackup[] = [];
        for (let page = 1; ; page++) {
          const list: unknown = await rocketGet(
            token,
            `/sites/${site.rocketSiteId}/cloud_backups?sort=created_at&direction=asc&per_page=${PAGE_SIZE}&page=${page}`,
          );
          if (!Array.isArray(list)) break;
          backups.push(...(list as CloudBackup[]));
          if (list.length < PAGE_SIZE) break;
        }
        for (const backup of backups) {
          if (!isExpiredRunBackup(backup, Date.now())) continue;
          const resp = await rocketFetch(
            `${ROCKET_API_BASE}/sites/${site.rocketSiteId}/cloud_backups/${encodeURIComponent(backup.id as string)}`,
            { method: "DELETE", headers: rocketHeaders(token) },
          );
          if (resp.ok) deleted++;
          else errors.push(`${backup.label}: delete failed (${resp.status})`);
        }
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
      if (deleted === 0 && errors.length === 0) continue;
      await ctx.runMutation(internal.actionLogs.add, {
        siteId,
        action: "backup_cleanup",
        details: [
          `${domain}: deleted ${deleted} backup(s) older than ${RETENTION_DAYS} days`,
          ...errors,
        ].join("\n"),
        status: errors.length > 0 ? "error" : "success",
      });
    }
    if (offset + BATCH_SIZE < sites.length) {
      await ctx.scheduler.runAfter(500, internal.backupCleanup.run, {
        offset: offset + BATCH_SIZE,
      });
    }
    return null;
  },
});
