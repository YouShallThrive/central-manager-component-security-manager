import { afterEach, describe, expect, test } from "bun:test";
import { getFunctionName } from "convex/server";
import {
  notifySlack,
  scanAllSites,
  scanAllSitesInternal,
} from "../convex/vulnScan";

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };
afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const key of ["SLACK_WEBHOOK_URL", "APP_URL"]) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

function fixture(options: { empty?: boolean; storedWebhook?: string } = {}) {
  const marked: string[][] = [];
  const scheduled: string[] = [];
  const ctx = {
    runQuery: async (ref: any) => {
      const name = getFunctionName(ref);
      if (name === "vulnerabilities:listUnnotified")
        return options.empty
          ? []
          : [
              {
                _id: "vuln-test",
                siteId: "site-test",
                pluginSlug: "fake-plugin",
                title: "Synthetic test finding",
                severity: "high",
                slackNotified: false,
              },
            ];
      if (name === "sites:listAll")
        return [{ _id: "site-test", domain: "example.invalid" }];
      if (name === "settings:getInternal") return options.storedWebhook ?? null;
      return [];
    },
    runMutation: async (ref: any, args: any) => {
      if (getFunctionName(ref) === "vulnerabilities:markNotified")
        marked.push(args.ids);
      return null;
    },
    scheduler: {
      runAfter: async (_delay: number, ref: any) => {
        scheduled.push(getFunctionName(ref));
      },
    },
  };
  return { ctx, marked, scheduled };
}

function mockDelivery(response: () => Promise<Response>) {
  const requests: { url: string; body: string }[] = [];
  globalThis.fetch = (async (url: any, init: any) => {
    requests.push({ url: String(url), body: init.body });
    return response();
  }) as typeof fetch;
  return requests;
}

// Exercise registered handlers with fake storage and HTTP only.
const notify = (ctx: any) => (notifySlack as any)._handler(ctx, {});
// Cron path: internal variant, no user identity.
const scan = (ctx: any, notify: boolean) =>
  (scanAllSitesInternal as any)._handler(ctx, { notify });
// UI path: public action, called by a signed-in user.
const manualScan = (ctx: any) =>
  (scanAllSites as any)._handler(
    { ...ctx, auth: { getUserIdentity: async () => ({ subject: "user" }) } },
    {},
  );

describe("Slack vulnerability delivery", () => {
  test("missing webhook fails without acknowledging findings", async () => {
    delete process.env.SLACK_WEBHOOK_URL;
    const f = fixture();
    const requests = mockDelivery(async () => new Response("ok"));
    await expect(notify(f.ctx)).rejects.toThrow();
    expect(f.marked).toEqual([]);
    expect(requests).toHaveLength(0);
  });
  for (const status of [400, 429, 500]) {
    test(`HTTP ${status} leaves findings pending`, async () => {
      process.env.SLACK_WEBHOOK_URL = "https://example.invalid/test-webhook";
      const f = fixture();
      mockDelivery(async () => new Response("rejected", { status }));
      await expect(notify(f.ctx)).rejects.toThrow();
      expect(f.marked).toEqual([]);
    });
  }
  test("network failure leaves findings pending without exposing URL", async () => {
    process.env.SLACK_WEBHOOK_URL = "https://example.invalid/test-webhook";
    const f = fixture();
    mockDelivery(async () => {
      throw new Error(process.env.SLACK_WEBHOOK_URL);
    });
    await expect(notify(f.ctx)).rejects.toThrow(
      "Slack notification request failed",
    );
    expect(f.marked).toEqual([]);
  });
  test("HTTP 200 without Slack acknowledgement leaves findings pending", async () => {
    process.env.SLACK_WEBHOOK_URL = "https://example.invalid/test-webhook";
    const f = fixture();
    mockDelivery(async () => new Response("not_ok"));
    await expect(notify(f.ctx)).rejects.toThrow();
    expect(f.marked).toEqual([]);
  });
  test("acknowledged delivery marks exactly the sent findings", async () => {
    process.env.SLACK_WEBHOOK_URL = "https://example.invalid/test-webhook";
    delete process.env.APP_URL;
    const f = fixture();
    const requests = mockDelivery(async () => new Response("ok\n"));
    expect(await notify(f.ctx)).toEqual({ notified: 1 });
    expect(f.marked).toEqual([["vuln-test"]]);
    expect(requests[0].body).toContain(
      "https://security-manager.ystvps.com/dashboard",
    );
  });
  test("blank env webhook falls back to stored setting and respects APP_URL", async () => {
    process.env.SLACK_WEBHOOK_URL = " ";
    process.env.APP_URL =
      "https://staging-security-manager.ystvps.com/dashboard";
    const f = fixture({
      storedWebhook: "https://example.invalid/stored-webhook",
    });
    const requests = mockDelivery(async () => new Response("ok"));
    expect(await notify(f.ctx)).toEqual({ notified: 1 });
    expect(requests[0].url).toBe("https://example.invalid/stored-webhook");
    expect(requests[0].body).toContain(process.env.APP_URL);
  });
  test("no pending findings sends and marks nothing", async () => {
    const f = fixture({ empty: true });
    const requests = mockDelivery(async () => new Response("ok"));
    expect(await notify(f.ctx)).toEqual({ notified: 0 });
    expect(requests).toHaveLength(0);
    expect(f.marked).toEqual([]);
  });
  test("scheduled scan retries pending notifications without new discoveries", async () => {
    const f = fixture();
    const requests = mockDelivery(async () => {
      throw new Error("Unexpected HTTP");
    });
    const result = await scan(f.ctx, true);
    expect(result.newVulns).toBe(0);
    expect(f.scheduled).toEqual(["vulnScan:notifySlack"]);
    expect(requests).toHaveLength(0);
  });
  test("manual scan without notification flag does not schedule delivery", async () => {
    const f = fixture();
    await manualScan(f.ctx);
    expect(f.scheduled).toEqual([]);
  });
});
