import { afterEach, expect, test } from "bun:test";
import {
  authorizeSession,
  isAllowedEmail,
  requireAccess,
} from "../convex/access";
import { currentUser } from "../convex/auth";
import { list } from "../convex/sites";
import { SSOCredentials } from "../convex/ssoAuth";
import http from "../convex/http";
import { getFunctionName } from "convex/server";
import { syncEverything } from "../convex/sync";

const env = { ...process.env };
afterEach(() => {
  for (const key of [
    "SECURITY_MANAGER_ALLOWED_EMAILS",
    "SECURITY_MANAGER_SESSION_NOT_BEFORE",
    "SECURITY_MANAGER_SSO_SECRET",
    "SECURITY_MANAGER_ADMIN_SECRET",
    "SSO_SHARED_SECRET",
  ]) {
    if (env[key] === undefined) delete process.env[key];
    else process.env[key] = env[key];
  }
});
function fixture(overrides: { user?: any; session?: any } = {}) {
  process.env.SECURITY_MANAGER_ALLOWED_EMAILS = "owner@example.invalid";
  process.env.SECURITY_MANAGER_SESSION_NOT_BEFORE = "1000";
  const user =
    overrides.user === undefined
      ? {
          _id: "user",
          email: "owner@example.invalid",
          emailVerificationTime: 1,
        }
      : overrides.user;
  const session =
    overrides.session === undefined
      ? {
          _id: "session",
          userId: "user",
          _creationTime: 1001,
          expirationTime: Date.now() + 60_000,
        }
      : overrides.session;
  return {
    auth: { getUserIdentity: async () => ({ subject: "user|session" }) },
    db: { get: async (id: string) => (id === "user" ? user : session) },
  };
}
test("exact verified member and fresh session are authorized", async () => {
  expect(await authorizeSession(fixture() as any)).toBe("user" as any);
});
test("allowlist is normalized, exact, and excludes test identities", () => {
  fixture();
  expect(isAllowedEmail("OWNER@example.invalid")).toBe(true);
  expect(isAllowedEmail("other@example.invalid")).toBe(false);
  expect(isAllowedEmail("owner@example.invalid.attacker.invalid")).toBe(false);
  process.env.SECURITY_MANAGER_ALLOWED_EMAILS += ",agent@test.local";
  expect(isAllowedEmail("agent@test.local")).toBe(false);
});
for (const [label, overrides] of [
  ["missing user", { user: null }],
  ["unverified user", { user: { email: "owner@example.invalid" } }],
  [
    "nonmember",
    { user: { email: "outsider@example.invalid", emailVerificationTime: 1 } },
  ],
  ["deleted session", { session: null }],
  [
    "pre-containment session",
    {
      session: {
        userId: "user",
        _creationTime: 999,
        expirationTime: Date.now() + 60_000,
      },
    },
  ],
  [
    "wrong session owner",
    {
      session: {
        userId: "other",
        _creationTime: 1001,
        expirationTime: Date.now() + 60_000,
      },
    },
  ],
  [
    "expired session",
    { session: { userId: "user", _creationTime: 1001, expirationTime: 1 } },
  ],
] as const) {
  test(`rejects ${label}`, async () => {
    await expect(authorizeSession(fixture(overrides) as any)).rejects.toThrow(
      "Unauthorized",
    );
  });
}
for (const cutoff of ["", "bad", "0", "-1", "Infinity"]) {
  test(`missing or invalid cutoff fails closed (${cutoff})`, async () => {
    const ctx = fixture();
    process.env.SECURITY_MANAGER_SESSION_NOT_BEFORE = cutoff;
    await expect(authorizeSession(ctx as any)).rejects.toThrow("Unauthorized");
  });
}
test("removed allowlist membership immediately denies an existing session", async () => {
  const ctx = fixture();
  delete process.env.SECURITY_MANAGER_ALLOWED_EMAILS;
  await expect(authorizeSession(ctx as any)).rejects.toThrow("Unauthorized");
  expect(await (currentUser as any)._handler(ctx, {})).toBeNull();
});
test("authorized sites read preserves the existing list behavior", async () => {
  const ctx = fixture();
  const data = [{ domain: "b.invalid" }, { domain: "a.invalid" }];
  const db = { ...ctx.db, query: () => ({ collect: async () => data }) };
  expect(await (list as any)._handler({ ...ctx, db }, {})).toEqual([
    { domain: "a.invalid" },
    { domain: "b.invalid" },
  ]);
});
test("authorized action checks membership before invoking internal worker", async () => {
  const ctx = fixture();
  const calls: string[] = [];
  const actionCtx = {
    auth: ctx.auth,
    runQuery: async (ref: any) => {
      calls.push(getFunctionName(ref));
      return authorizeSession(ctx as any);
    },
    runAction: async (ref: any) => {
      calls.push(getFunctionName(ref));
      return { sitesSynced: 0, sitesScanned: 0, errors: 0 };
    },
  };
  await (syncEverything as any)._handler(actionCtx, {});
  expect(calls).toEqual(["access:check", "sync:syncEverythingInternal"]);
});
test("authenticated nonmember action never reaches internal worker", async () => {
  const ctx = fixture({ user: null });
  let touched = false;
  await expect(
    requireAccess({
      auth: ctx.auth,
      runQuery: async () => authorizeSession(ctx as any),
      runAction: async () => {
        touched = true;
      },
    } as any),
  ).rejects.toThrow("Unauthorized");
  expect(touched).toBe(false);
});

async function sign(payload: object, key = "synthetic-new-key") {
  const text = JSON.stringify(payload);
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    new TextEncoder().encode(text),
  );
  return `${Buffer.from(text).toString("base64url")}.${Buffer.from(sig).toString("base64url")}`;
}
test("SSO rejects global suite key even when it is configured", async () => {
  fixture();
  process.env.SSO_SHARED_SECRET = "synthetic-old-suite-key";
  process.env.SECURITY_MANAGER_SSO_SECRET = "synthetic-new-key";
  const token = await sign(
    {
      email: "owner@example.invalid",
      aud: "security-manager",
      exp: Date.now() + 60_000,
    },
    "synthetic-old-suite-key",
  );
  await expect(SSOCredentials.authorize!({ token }, {} as any)).rejects.toThrow(
    "Invalid SSO token signature",
  );
});
for (const [name, payload] of [
  ["wrong audience", { aud: "other-app", exp: Date.now() + 60_000 }],
  ["missing audience", { exp: Date.now() + 60_000 }],
  ["long-lived token", { aud: "security-manager", exp: Date.now() + 3600_000 }],
  ["expired token", { aud: "security-manager", exp: 1 }],
  ["non-numeric expiry", { aud: "security-manager", exp: "9999999999999" }],
] as const) {
  test(`SSO rejects ${name}`, async () => {
    fixture();
    process.env.SECURITY_MANAGER_SSO_SECRET = "synthetic-new-key";
    const token = await sign({ email: "owner@example.invalid", ...payload });
    await expect(
      SSOCredentials.authorize!({ token }, {} as any),
    ).rejects.toThrow();
  });
}
test("valid dedicated SSO token reaches existing-account retrieval", async () => {
  fixture();
  process.env.SECURITY_MANAGER_SSO_SECRET = "synthetic-new-key";
  const token = await sign({
    email: "OWNER@example.invalid",
    aud: "security-manager",
    exp: Date.now() + 60_000,
  });
  const user = { _id: "existing-user" };
  const ctx = { runMutation: async () => ({ user, account: {} }) };
  expect(await SSOCredentials.authorize!({ token }, ctx as any)).toEqual({
    userId: "existing-user",
  } as any);
});
test("all admin HTTP routes reject missing or old shared keys before effects", async () => {
  process.env.SSO_SHARED_SECRET = "synthetic-old-suite-key";
  delete process.env.SECURITY_MANAGER_ADMIN_SECRET;
  let touched = false;
  const ctx = new Proxy(
    {},
    {
      get: () => () => {
        touched = true;
        throw new Error("Unexpected effect");
      },
    },
  );
  for (const route of http.getRoutes()) {
    const [path, method, handler] = route;
    if (!path.startsWith("/api/admin/") || method !== "POST") continue;
    const response = await (handler as any)._handler(
      ctx,
      new Request(`https://example.invalid${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer undefined",
        },
        body: JSON.stringify({ adminKey: "synthetic-old-suite-key" }),
      }),
    );
    expect(response.status).toBe(403);
  }
  expect(touched).toBe(false);
});
