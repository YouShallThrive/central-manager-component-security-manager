import { expect, test } from "bun:test";
import { routeAccess } from "../src/lib/routeAccess";
test("anonymous visitors go to login before mounting business queries", () => {
  expect(routeAccess(false, false, undefined)).toBe("login");
});
test("pending auth and access checks do not mount protected children", () => {
  expect(routeAccess(true, false, undefined)).toBe("loading");
  expect(routeAccess(false, true, undefined)).toBe("loading");
});
test("rejected/old sessions show reauthentication instead of crashing business queries", () => {
  expect(routeAccess(false, true, null)).toBe("reauthenticate");
});
test("fresh authorized sessions mount the existing application", () => {
  expect(routeAccess(false, true, { email: "owner@example.invalid" })).toBe(
    "authorized",
  );
});
