import { describe, expect, test } from "bun:test";
import { liveWording } from "../convex/fixSections";
import { assertWriteTarget, type StagingParent } from "../convex/stagingGuard";
import { filterSites, sortSites } from "../src/lib/siteList";

const site: StagingParent = { rocketSiteId: 100, stagingSiteId: 200 };
const liveTarget = { id: 100, domain: "example.com", production: undefined };
const stagingTarget = {
  id: 200,
  domain: "abc-staging.wpdns.site",
  production: 100,
};

describe("write guard", () => {
  test("a run without a mode can only write to staging", () => {
    expect(assertWriteTarget(stagingTarget, site)).toBe(200);
    expect(() => assertWriteTarget(liveTarget, site)).toThrow("Refusing");
  });

  test("a live run can only write to the live site", () => {
    const live: StagingParent = { ...site, mode: "live" };
    expect(assertWriteTarget(liveTarget, live)).toBe(100);
    for (const bad of [
      stagingTarget,
      { ...liveTarget, id: 101 },
      { ...liveTarget, domain: "abc-staging.onrocket.site" },
      { ...liveTarget, domain: undefined },
      { ...liveTarget, production: 99 },
    ]) {
      expect(() => assertWriteTarget(bad, live)).toThrow("Refusing");
    }
  });
});

describe("live wording", () => {
  test("staging messages are reworded for a live run", () => {
    expect(liveWording("Not installed on staging")).toBe(
      "Not installed on the live site",
    );
    expect(liveWording("Staging still reports v1")).toBe(
      "The live site still reports v1",
    );
    expect(
      liveWording("check the site on staging before pushing live"),
    ).toBe("check the live site now");
    expect(liveWording("re-run Process on staging")).toBe(
      "re-run Process on live",
    );
  });
});

describe("site list", () => {
  const action = (status: "done" | "failed") => ({
    kind: "update_plugin" as const,
    slug: status,
    status,
  });
  const sites = [
    { domain: "b.com", status: "done", actions: [action("done")] },
    { domain: "a.com", status: "skipped", actions: [] },
    { domain: "c.com", status: "failed", actions: [action("failed")] },
  ];
  const all = { search: "", status: "all", result: "all" as const };
  const domains = (list: typeof sites) => list.map(s => s.domain);

  test("filters by domain, status and result", () => {
    expect(domains(filterSites(sites, { ...all, search: "B." }))).toEqual([
      "b.com",
    ]);
    expect(domains(filterSites(sites, { ...all, status: "skipped" }))).toEqual([
      "a.com",
    ]);
    expect(domains(filterSites(sites, { ...all, result: "failed" }))).toEqual([
      "c.com",
    ]);
  });

  test("sorts by domain, status and counts", () => {
    expect(domains(sortSites(sites, "domain", "run"))).toEqual([
      "a.com",
      "b.com",
      "c.com",
    ]);
    expect(domains(sortSites(sites, "status", "run"))[0]).toBe("c.com");
    expect(domains(sortSites(sites, "failed", "run"))[0]).toBe("c.com");
    expect(domains(sortSites(sites, "updates", "run"))[0]).toBe("b.com");
  });
});
