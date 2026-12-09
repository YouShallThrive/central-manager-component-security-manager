import { afterEach, expect, test } from "bun:test";
import { getFunctionName } from "convex/server";
import http from "../convex/http";
import { updateLabel } from "../convex/rocketAccounts";
import { syncEverythingInternal, syncSitesOnlyInternal } from "../convex/sync";
import { scanAllSitesInternal } from "../convex/vulnScan";
import { syncBatch } from "../convex/phpVersions";
// Exercise the locked dependency's actual session-rotation implementation.
import { signInImpl } from "../node_modules/@convex-dev/auth/dist/server/implementation/mutations/signIn.js";

const env = { ...process.env };
afterEach(() => {
  for (const key of [
    "SECURITY_MANAGER_ALLOWED_EMAILS",
    "SECURITY_MANAGER_SESSION_NOT_BEFORE",
    "SECURITY_MANAGER_ADMIN_SECRET",
  ]) {
    if (env[key] === undefined) delete process.env[key];
    else process.env[key] = env[key];
  }
});
test("authorized existing account-label mutation retains its workflow", async () => {
  process.env.SECURITY_MANAGER_ALLOWED_EMAILS = "owner@example.invalid";
  process.env.SECURITY_MANAGER_SESSION_NOT_BEFORE = "1000";
  const patches: any[] = [];
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user|session" }) },
    db: {
      get: async (id: string) =>
        id === "user"
          ? { email: "owner@example.invalid", emailVerificationTime: 1 }
          : {
              userId: "user",
              _creationTime: 1001,
              expirationTime: Date.now() + 60_000,
            },
      patch: async (...args: any[]) => {
        patches.push(args);
      },
    },
  };
  await (updateLabel as any)._handler(ctx, {
    id: "account",
    label: "Fixture label",
  });
  expect(patches).toEqual([["account", { label: "Fixture label" }]]);
});
test("dedicated admin routes delegate internally without needing a user session", async () => {
  process.env.SECURITY_MANAGER_ADMIN_SECRET = "synthetic-new-admin-key";
  for (const [path, method, handler] of http.getRoutes()) {
    if (!path.startsWith("/api/admin/") || method !== "POST") continue;
    const calls: string[] = [];
    const ctx = {
      auth: { getUserIdentity: async () => null },
      runAction: async (ref: any) => {
        calls.push(getFunctionName(ref));
        return {
          sitesSynced: 0,
          errors: 0,
          newVulns: 0,
          synced: 0,
          removed: 0,
        };
      },
      runMutation: async (ref: any) => {
        calls.push(getFunctionName(ref));
        return { updated: 0 };
      },
      scheduler: {
        runAfter: async (_delay: number, ref: any) => {
          calls.push(getFunctionName(ref));
        },
      },
    };
    const response = await (handler as any)._handler(
      ctx,
      new Request(`https://example.invalid${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer synthetic-new-admin-key",
        },
        body: JSON.stringify({
          adminKey: "synthetic-new-admin-key",
          serverManagementUrl: "https://example.invalid",
        }),
      }),
    );
    expect(response.status).toBe(200);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls).not.toContain("sync:syncEverything");
    expect(calls).not.toContain("sync:syncSitesOnly");
    expect(calls).not.toContain("vulnScan:scanAllSites");
  }
});
test("scheduled internal sync/scan/PHP paths operate without user authentication", async () => {
  const ctx = {
    runQuery: async (ref: any) =>
      getFunctionName(ref) === "rocketAccounts:listAll"
        ? [{ _id: "account" }]
        : [],
    runAction: async () => ({ synced: 0, removed: 0 }),
    runMutation: async () => null,
    scheduler: { runAfter: async () => null },
  };
  expect(await (syncEverythingInternal as any)._handler(ctx, {})).toEqual({
    sitesSynced: 0,
    sitesScanned: 0,
    errors: 0,
  });
  expect(await (syncSitesOnlyInternal as any)._handler(ctx, {})).toEqual({
    sitesSynced: 0,
    errors: 0,
  });
  expect(await (scanAllSitesInternal as any)._handler(ctx, {})).toEqual({
    sitesScanned: 0,
    vulnsFound: 0,
    newVulns: 0,
    errors: 0,
  });
  expect(await (syncBatch as any)._handler(ctx, { offset: 0 })).toEqual({
    checked: 0,
    errors: 0,
    hasMore: false,
  });
});
test("actual credentials-session implementation replaces an existing old session", async () => {
  const deleted: string[] = [];
  let inserted = false;
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user|old-session" }) },
    db: {
      get: async () => ({
        _id: "old-session",
        userId: "user",
        expirationTime: Date.now() + 60_000,
      }),
      delete: async (id: string) => {
        deleted.push(id);
      },
      query: () => ({ withIndex: () => ({ collect: async () => [] }) }),
      insert: async (table: string, row: any) => {
        expect(table).toBe("authSessions");
        expect(row.userId).toBe("user");
        inserted = true;
        return "fresh-session";
      },
    },
  };
  const result = await signInImpl(
    ctx as any,
    { userId: "user" as any, generateTokens: false },
    {} as any,
  );
  expect(deleted).toEqual(["old-session"]);
  expect(inserted).toBe(true);
  expect(result.sessionId).toBe("fresh-session" as any);
});
