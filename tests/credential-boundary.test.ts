import { afterEach, expect, test } from "bun:test";
import { getFunctionName } from "convex/server";
import { pullFromServerManagement } from "../convex/credentialSync";
import { readFileSync, existsSync } from "node:fs";

const originalFetch = globalThis.fetch;
const env = { ...process.env };
afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const key of [
    "SERVER_MANAGEMENT_URL",
    "SSO_SHARED_SECRET",
    "SECURITY_MANAGER_CREDENTIAL_SYNC_SECRET",
  ]) {
    if (env[key] === undefined) delete process.env[key];
    else process.env[key] = env[key];
  }
});
test("missing dedicated sync key never falls back to legacy env or DB key", async () => {
  process.env.SERVER_MANAGEMENT_URL = "https://example.invalid";
  process.env.SSO_SHARED_SECRET = "synthetic-old-suite-key";
  delete process.env.SECURITY_MANAGER_CREDENTIAL_SYNC_SECRET;
  let touched = false;
  globalThis.fetch = (async () => {
    touched = true;
    throw new Error("Unexpected request");
  }) as typeof fetch;
  const ctx = {
    runQuery: async () => {
      touched = true;
      throw new Error("Unexpected config read");
    },
  };
  const result = await (pullFromServerManagement as any)._handler(ctx, {});
  expect(result.error).toContain("SECURITY_MANAGER_CREDENTIAL_SYNC_SECRET");
  expect(touched).toBe(false);
});
test("upstream missing accounts cannot cascade-delete local sites or findings", async () => {
  process.env.SERVER_MANAGEMENT_URL = "https://example.invalid";
  process.env.SECURITY_MANAGER_CREDENTIAL_SYNC_SECRET =
    "synthetic-fresh-sync-key";
  globalThis.fetch = (async (_url: any, init: any) => {
    expect(init.headers.Authorization).toBe("Bearer synthetic-fresh-sync-key");
    return Response.json({ credentials: [] });
  }) as typeof fetch;
  const mutations: string[] = [];
  const ctx = {
    runQuery: async (ref: any) => {
      expect(getFunctionName(ref)).toBe("rocketAccounts:listAll");
      return [{ _id: "existing-account", label: "Existing account" }];
    },
    runMutation: async (ref: any) => {
      mutations.push(getFunctionName(ref));
    },
  };
  expect(await (pullFromServerManagement as any)._handler(ctx, {})).toEqual({
    synced: 0,
    removed: 0,
  });
  expect(mutations).toEqual([]);
});
test("test provider, test seeder, embedded test login, and generic settings API are removed", () => {
  const root = `${import.meta.dir}/..`;
  expect(existsSync(`${root}/convex/seedTestUser.ts`)).toBe(false);
  expect(existsSync(`${root}/convex/testAuth.ts`)).toBe(false);
  expect(readFileSync(`${root}/convex/auth.ts`, "utf8")).not.toContain(
    "TestCredentials",
  );
  expect(
    readFileSync(`${root}/src/components/TestUserLoginSection.tsx`, "utf8"),
  ).not.toContain("password");
  expect(readFileSync(`${root}/convex/settings.ts`, "utf8")).not.toMatch(
    /export const get = query/,
  );
});
