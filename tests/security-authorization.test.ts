import { afterEach, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { check } from "../convex/access";
import { getFunctionName } from "convex/server";

const savedEmails = process.env.SECURITY_MANAGER_ALLOWED_EMAILS;
const savedCutoff = process.env.SECURITY_MANAGER_SESSION_NOT_BEFORE;
afterEach(() => {
  if (savedEmails === undefined)
    delete process.env.SECURITY_MANAGER_ALLOWED_EMAILS;
  else process.env.SECURITY_MANAGER_ALLOWED_EMAILS = savedEmails;
  if (savedCutoff === undefined)
    delete process.env.SECURITY_MANAGER_SESSION_NOT_BEFORE;
  else process.env.SECURITY_MANAGER_SESSION_NOT_BEFORE = savedCutoff;
});

// Enumerate the real registered business API, not a hand-maintained subset.
const publicFunctions: { path: string; name: string; fn: any }[] = [];
for (const file of readdirSync(join(import.meta.dir, "../convex"))) {
  if (!file.endsWith(".ts") || file.endsWith(".d.ts") || file === "auth.ts")
    continue;
  const source = readFileSync(join(import.meta.dir, "../convex", file), "utf8");
  if (!/export const \w+ = (query|mutation|action)\(/.test(source)) continue;
  const module = await import(`../convex/${file}`);
  for (const [name, fn] of Object.entries(module)) {
    if ((fn as any)?.isPublic && (fn as any)?._handler) {
      publicFunctions.push({ path: file, name, fn });
    }
  }
}

describe("anonymous business API denial", () => {
  test("inventory includes queries, writes, and remote-operation actions", () => {
    expect(publicFunctions.length).toBeGreaterThan(25);
  });
  for (const { path, name, fn } of publicFunctions) {
    test(`${path}:${name} rejects before touching data or services`, async () => {
      let touched = false;
      const forbidden = () => {
        touched = true;
        throw new Error(
          "Business data/service was accessed before authorization",
        );
      };
      const ctx = {
        auth: { getUserIdentity: async () => null },
        db: new Proxy({}, { get: () => forbidden }),
        runQuery: forbidden,
        runMutation: forbidden,
        runAction: forbidden,
        scheduler: { runAfter: forbidden },
      };
      await expect(fn._handler(ctx, {})).rejects.toThrow(
        /Unauthorized|Not authenticated/,
      );
      expect(touched).toBe(false);
    });
  }
});

describe("authenticated rejected-identity matrix across every business API", () => {
  const user = {
    _id: "user",
    email: "owner@example.invalid",
    emailVerificationTime: 1,
  };
  const session = {
    _id: "session",
    userId: "user",
    _creationTime: 1001,
    expirationTime: Date.now() + 3600_000,
  };
  const cases = [
    [
      "verified outsider",
      { ...user, email: "outsider@example.invalid" },
      session,
    ],
    [
      "unverified member",
      { ...user, emailVerificationTime: undefined },
      session,
    ],
    ["deleted user", null, session],
    ["deleted session", user, null],
    ["pre-containment session", user, { ...session, _creationTime: 999 }],
    ["expired session", user, { ...session, expirationTime: 1 }],
    ["wrong-owner session", user, { ...session, userId: "outsider" }],
  ] as const;
  for (const [category, fixtureUser, fixtureSession] of cases) {
    for (const { path, name, fn } of publicFunctions) {
      test(`${category}: ${path}:${name} denies with no business effects`, async () => {
        process.env.SECURITY_MANAGER_ALLOWED_EMAILS = "owner@example.invalid";
        process.env.SECURITY_MANAGER_SESSION_NOT_BEFORE = "1000";
        let touched = false;
        const forbidden = () => {
          touched = true;
          throw new Error("Unexpected business side effect");
        };
        const ctx: any = {
          auth: { getUserIdentity: async () => ({ subject: "user|session" }) },
          db: {
            get: async (id: string) =>
              id === "user"
                ? fixtureUser
                : id === "session"
                  ? fixtureSession
                  : forbidden(),
            query: forbidden,
            insert: forbidden,
            patch: forbidden,
            delete: forbidden,
          },
          runQuery: async (ref: any) => {
            if (getFunctionName(ref) !== "access:check") return forbidden();
            return (check as any)._handler(ctx, {});
          },
          runMutation: forbidden,
          runAction: forbidden,
          scheduler: { runAfter: forbidden },
        };
        await expect(fn._handler(ctx, {})).rejects.toThrow("Unauthorized");
        expect(touched).toBe(false);
      });
    }
  }
});
