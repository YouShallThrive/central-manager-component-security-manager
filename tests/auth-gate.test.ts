import { describe, expect, test } from "bun:test";
import crons from "../convex/crons";
import * as rocketAccounts from "../convex/rocketAccounts";
import * as settings from "../convex/settings";
import * as sites from "../convex/sites";
import * as vulnScan from "../convex/vulnScan";

// Exercise registered handlers directly with a fake ctx (no Convex backend).
const signedOut = { getUserIdentity: async () => null };
const signedIn = {
  getUserIdentity: async () => ({ subject: "user", tokenIdentifier: "t|user" }),
};

function fakeDb(rows: Record<string, any[]> = {}) {
  const patches: Array<[string, any]> = [];
  return {
    patches,
    db: {
      query: (table: string) => ({ collect: async () => rows[table] ?? [] }),
      patch: async (id: string, value: any) => {
        patches.push([id, value]);
      },
    },
  };
}

const run = (fn: any, ctx: any, args: any = {}) => fn._handler(ctx, args);

describe("public functions require a signed-in user", () => {
  test("sites.stats rejects anonymous callers", async () => {
    const { db } = fakeDb();
    await expect(run(sites.stats, { auth: signedOut, db })).rejects.toThrow(
      "Not authenticated",
    );
  });

  test("sites.stats works for a signed-in user", async () => {
    const { db } = fakeDb({
      sites: [{ securityGrade: "A", hasFirewall: true }, { securityGrade: "F" }],
    });
    const result = await run(sites.stats, { auth: signedIn, db });
    expect(result.total).toBe(2);
    expect(result.gradeA).toBe(1);
    expect(result.withFirewall).toBe(1);
  });

  test("rocketAccounts.updateToken rejects anonymous callers and writes nothing", async () => {
    const f = fakeDb();
    await expect(
      run(
        rocketAccounts.updateToken,
        { auth: signedOut, db: f.db },
        { id: "acct", apiToken: "attacker-token" },
      ),
    ).rejects.toThrow("Not authenticated");
    expect(f.patches).toEqual([]);
  });

  test("rocketAccounts.updateToken works for a signed-in user", async () => {
    const f = fakeDb();
    await run(
      rocketAccounts.updateToken,
      { auth: signedIn, db: f.db },
      { id: "acct", apiToken: "abcdefgh12345678" },
    );
    expect(f.patches).toHaveLength(1);
    expect(f.patches[0][1].tokenPreview).toBe("…12345678");
  });

  test("settings has no public get (secrets stay server-side)", () => {
    expect("get" in settings).toBe(false);
    expect((settings.getInternal as any).isInternal).toBe(true);
  });

  test("scanAllSites public action rejects anonymous callers", async () => {
    await expect(
      run(vulnScan.scanAllSites, { auth: signedOut }, {}),
    ).rejects.toThrow("Not authenticated");
  });
});

describe("server-side callers use internal variants", () => {
  test("daily crons point at internal functions", () => {
    const jobs = (crons as any).crons as Record<string, { name: string }>;
    expect(jobs["daily-plugin-sync"].name).toBe("sync:syncEverythingInternal");
    expect(jobs["daily-vuln-scan"].name).toBe("vulnScan:scanAllSitesInternal");
  });

  test("internal variants are registered as internal", () => {
    expect((vulnScan.scanAllSitesInternal as any).isInternal).toBe(true);
    expect((vulnScan.scanAllSitesInternal as any).isAction).toBe(true);
  });
});
