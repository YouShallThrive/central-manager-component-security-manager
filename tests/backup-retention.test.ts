import { describe, expect, test } from "bun:test";
import { isExpiredRunBackup } from "../convex/backupRetention";

const now = Date.parse("2027-02-15T00:00:00Z");
const old = {
  id: "7b67ed65",
  label: "Before Process on production 2026-12-31T15:56 UTC",
  status: "DONE",
  created_at: "2026-12-31T15:56:18",
};

describe("run backup retention", () => {
  test("a run backup older than 30 days is removed", () => {
    expect(isExpiredRunBackup(old, now)).toBe(true);
    expect(isExpiredRunBackup({ ...old, status: "ERROR" }, now)).toBe(true);
  });

  test("a newer run backup is kept", () => {
    expect(
      isExpiredRunBackup(old, Date.parse("2027-01-30T15:00:00Z")),
    ).toBe(false);
  });

  test("other backups and unclear records are kept", () => {
    for (const kept of [
      { ...old, label: "Manual backup" },
      { ...old, label: undefined },
      { ...old, id: undefined },
      { ...old, status: "PROGRESS" },
      { ...old, status: "RESTORING" },
      { ...old, created_at: undefined },
      { ...old, created_at: "not a date" },
    ]) {
      expect(isExpiredRunBackup(kept, now)).toBe(false);
    }
  });
});
