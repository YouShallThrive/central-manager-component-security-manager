import { describe, expect, test } from "bun:test";
import { productionWording } from "../convex/fixSections";
import { assertWriteTarget, type StagingParent } from "../convex/stagingGuard";
import { filterSites, sortSites } from "../src/lib/siteList";

const site: StagingParent = { rocketSiteId: 100, stagingSiteId: 200 };
const productionTarget = { id: 100, domain: "example.com", production: undefined };
const stagingTarget = {
  id: 200,
  domain: "abc-staging.wpdns.site",
  production: 100,
};

describe("write guard", () => {
  test("a run without a mode can only write to staging", () => {
    expect(assertWriteTarget(stagingTarget, site)).toBe(200);
    expect(() => assertWriteTarget(productionTarget, site)).toThrow("Refusing");
  });

  test("a production run can only write to the production site", () => {
    const production: StagingParent = { ...site, mode: "production" };
    expect(assertWriteTarget(productionTarget, production)).toBe(100);
    for (const bad of [
      stagingTarget,
      { ...productionTarget, id: 101 },
      { ...productionTarget, domain: "abc-staging.onrocket.site" },
      { ...productionTarget, domain: undefined },
      { ...productionTarget, production: 99 },
    ]) {
      expect(() => assertWriteTarget(bad, production)).toThrow("Refusing");
    }
  });
});

describe("production wording", () => {
  test("a missing update offer reads correctly for a production run", () => {
    expect(
      productionWording(
        "No update offered on staging (v1), though the last scan showed v2 as available",
      ),
    ).toBe(
      "No update offered on the production site (v1), though the last scan showed v2 as available",
    );
  });
  test("staging messages are reworded for a production run", () => {
    expect(productionWording("Not installed on staging")).toBe(
      "Not installed on the production site",
    );
    expect(productionWording("Staging still reports v1")).toBe(
      "The production site still reports v1",
    );
    expect(
      productionWording("check the site on staging before pushing to production"),
    ).toBe("check the production site now");
    expect(productionWording("re-run Process on staging")).toBe(
      "re-run Process on production",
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
