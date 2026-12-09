import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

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
