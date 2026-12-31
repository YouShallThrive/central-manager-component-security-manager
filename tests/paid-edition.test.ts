import { describe, expect, test } from "bun:test";
import {
  isPaidEditionRefusal,
  paidEditionReason,
  productionWording,
} from "../convex/fixSections";

const REFUSAL =
  "PUT /plugins failed (500): Unable to update plugin: Warning: updraftplus: version higher than expected.,Error: No plugins updated.";

describe("paid edition refusal", () => {
  test("the urogenedbarrie.com error is recognised", () => {
    expect(isPaidEditionRefusal(REFUSAL)).toBe(true);
  });

  test("other update errors stay failures", () => {
    expect(
      isPaidEditionRefusal("PUT /plugins failed (500): Unable to update plugin"),
    ).toBe(false);
    expect(isPaidEditionRefusal("")).toBe(false);
  });

  test("the reason reads correctly on staging and production", () => {
    const reason = paidEditionReason("plugin", "2.26.16.26");
    expect(reason).toContain("(v2.26.16.26)");
    expect(reason).toContain("wp-admin on staging");
    expect(productionWording(reason)).toContain("wp-admin on the production site");
  });
});
