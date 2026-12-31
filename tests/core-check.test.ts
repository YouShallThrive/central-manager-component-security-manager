import { describe, expect, test } from "bun:test";
import { productionWording } from "../convex/fixSections";
import { isAllowedWpCli } from "../convex/stagingGuard";
import { checkCoreUpdate, newerRelease } from "../convex/wpCore";

const FLAGS = "--skip-plugins --skip-themes";

const run = async (...outputs: string[]) => {
  const sent: string[] = [];
  const check = await checkCoreUpdate(async command => {
    sent.push(command);
    return outputs[sent.length - 1] ?? "";
  }, FLAGS);
  return { check, sent };
};

describe("WordPress update check", () => {
  test("a blank answer is asked again in plain format", async () => {
    const { check, sent } = await run(
      "",
      "Success: WordPress is at the latest version.",
    );
    expect(check).toEqual({ kind: "latest" });
    expect(sent).toEqual([
      `core check-update --format=json ${FLAGS}`,
      `core check-update ${FLAGS}`,
    ]);
    expect(sent.every(isAllowedWpCli)).toBe(true);
  });

  test("an answered check is not asked again", async () => {
    const { check, sent } = await run('[{"version":"7.2","update_type":"major"}]');
    expect(check).toEqual({ kind: "update", version: "7.2", updateType: "major" });
    expect(sent).toHaveLength(1);
  });

  test("two blank answers are still an error", async () => {
    const { check } = await run("", "");
    expect(check).toEqual({ kind: "error", output: "" });
  });

  test("error output is not asked again", async () => {
    const { check, sent } = await run("PHP Parse error: syntax error");
    expect(check.kind).toBe("error");
    expect(sent).toHaveLength(1);
  });
});

describe("newer release", () => {
  test("finds the newest version above the current one", () => {
    expect(newerRelease("6.9.1", "7.2", "7.1")).toBe("7.2");
    expect(newerRelease("7.9", "7.10", undefined)).toBe("7.10");
  });

  test("nothing when already level or ahead", () => {
    expect(newerRelease("7.2", "7.2", undefined)).toBeUndefined();
    expect(newerRelease("7.2", "7.1")).toBeUndefined();
    expect(newerRelease("7.2")).toBeUndefined();
  });

  test("the message reads correctly for a production run", () => {
    expect(
      productionWording("WordPress v7.2 wasn't offered as an update on staging (still v7.1)"),
    ).toBe(
      "WordPress v7.2 wasn't offered as an update on the production site (still v7.1)",
    );
  });
});
