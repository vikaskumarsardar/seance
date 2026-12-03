import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
// @ts-expect-error untyped .mjs helper shared with scripts/new-app.mjs
import { deriveNames, validateAppName, wiringLines, MAX_APP_NAME_LENGTH } from "../../../scripts/appNames.mjs";
// @ts-expect-error untyped .mjs helper
import { addApp } from "../../../scripts/new-app.mjs";
// @ts-expect-error untyped .mjs helper
import { removeApp } from "../../../scripts/remove-app.mjs";

describe("deriveNames", () => {
  it("derives camel and pascal case from a kebab-case name", () => {
    expect(deriveNames("haunted-chess")).toEqual({ camel: "hauntedChess", pascal: "HauntedChess" });
  });

  it("handles single-word names and digits", () => {
    expect(deriveNames("ouija")).toEqual({ camel: "ouija", pascal: "Ouija" });
    expect(deriveNames("app-2-go")).toEqual({ camel: "app2Go", pascal: "App2Go" });
  });
});

describe("validateAppName", () => {
  it("returns null for valid names", () => {
    for (const n of ["ouija", "haunted-chess", "a", "app-2", "a1-b2-c3"]) {
      expect(validateAppName(n)).toBeNull();
    }
  });

  it("returns usage when the name is missing", () => {
    expect(validateAppName(undefined)).toBe("usage");
    expect(validateAppName("")).toBe("usage");
  });

  it("returns invalid for malformed names", () => {
    for (const n of ["Haunted", "1app", "-a", "a-", "a--b", "a_b", "a b", "../x", "a/b"]) {
      expect(validateAppName(n)).toBe("invalid");
    }
  });

  it("accepts a 40-character name and rejects a 41-character name", () => {
    expect(MAX_APP_NAME_LENGTH).toBe(40);
    expect(validateAppName("a".repeat(40))).toBeNull();
    expect(validateAppName("a".repeat(41))).toBe("invalid");
  });
});

describe("wiringLines", () => {
  it("lists the lines inserted at each marker of both wiring files", () => {
    const lines = wiringLines("haunted-chess");
    expect(lines["packages/server/src/apps.ts"]).toEqual({
      "// @seance:imports": ['import { hauntedChessPlugin } from "@seance/haunted-chess";'],
      "// @seance:apps": ["hauntedChessPlugin,"],
    });
    expect(lines["packages/host/plugins/register.tsx"]["// @seance:imports"]).toEqual([
      "import { hauntedChessMeta } from '@seance/haunted-chess';",
      "import { HauntedChess } from '@seance/haunted-chess/client';",
    ]);
  });
});

// ---------------------------------------------------------------------------
// Property 8: Removing an app undoes adding it
// ---------------------------------------------------------------------------
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const WIRING_FILES = [
  "packages/server/src/apps.ts",
  "packages/host/plugins/register.tsx",
  "packages/server/package.json",
  "packages/host/package.json",
  "packages/server/tsconfig.json",
  "tsconfig.json",
];

/** Builds a temp repo root holding copies of the wiring files and the template. Real apps/ is only listed, never copied. */
function seedTempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "seance-roundtrip-"));
  for (const rel of WIRING_FILES) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    cpSync(join(REPO_ROOT, rel), join(root, rel));
  }
  cpSync(join(REPO_ROOT, "templates", "app"), join(root, "templates", "app"), { recursive: true });
  mkdirSync(join(root, "apps"), { recursive: true });
  for (const existing of readdirSync(join(REPO_ROOT, "apps"))) mkdirSync(join(root, "apps", existing));
  return root;
}

const snapshot = (root: string) => WIRING_FILES.map((rel) => readFileSync(join(root, rel), "utf8"));

const segment = fc.stringMatching(/^[a-z0-9]{1,8}$/);
const validAppName = fc
  .tuple(
    fc.stringMatching(/^[a-z][a-z0-9]{0,7}$/),
    fc.array(segment, { maxLength: 3 }),
  )
  .map(([first, rest]) => [first, ...rest].join("-"))
  .filter((n) => validateAppName(n) === null);

describe("add/remove round trip (Property 8)", () => {
  // Feature: template-dx, Property 8: Removing an app undoes adding it
  // **Validates: Requirements 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.10, 8.1, 8.3, 8.4**
  it("addApp followed by removeApp restores every wiring file and leaves no apps/<name>", () => {
    const root = seedTempRoot();
    try {
      const present = new Set(readdirSync(join(root, "apps")));
      fc.assert(
        fc.property(
          validAppName.filter((n) => !present.has(n)),
          (name) => {
            const before = snapshot(root);
            const appsBefore = readdirSync(join(root, "apps")).sort();

            addApp(root, name, undefined);
            const result = removeApp(root, name);

            expect(result.ok).toBe(true);
            expect(result.warnings).toEqual([]);
            expect(snapshot(root)).toEqual(before);
            expect(readdirSync(join(root, "apps")).sort()).toEqual(appsBefore);
          },
        ),
        { numRuns: 100 },
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------
// Example and CLI tests for remove-app (temp roots only)
// ---------------------------------------------------------------------------
const REMOVE_SCRIPT = join(REPO_ROOT, "scripts", "remove-app.mjs");

function runRemoveCli(root: string, ...args: string[]) {
  return spawnSync(process.execPath, [REMOVE_SCRIPT, ...args], {
    env: { ...process.env, SEANCE_ROOT: root },
    encoding: "utf8",
  });
}

describe("remove-app CLI and examples", () => {
  it("root package.json defines remove-app pointing at scripts/remove-app.mjs", () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));
    expect(pkg.scripts["remove-app"]).toContain("scripts/remove-app.mjs");
  });

  it("unknown name exits non-zero and changes nothing", () => {
    const root = seedTempRoot();
    try {
      const before = snapshot(root);
      const appsBefore = readdirSync(join(root, "apps")).sort();
      const res = runRemoveCli(root, "no-such-app-xyz");
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain("does not exist");
      expect(snapshot(root)).toEqual(before);
      expect(readdirSync(join(root, "apps")).sort()).toEqual(appsBefore);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("missing or invalid name exits non-zero and changes nothing", () => {
    const root = seedTempRoot();
    try {
      const before = snapshot(root);
      expect(runRemoveCli(root).status).not.toBe(0);
      expect(runRemoveCli(root, "Bad_Name").status).not.toBe(0);
      expect(snapshot(root)).toEqual(before);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("successful removal prints next steps including pnpm install", () => {
    const root = seedTempRoot();
    try {
      const before = snapshot(root);
      addApp(root, "tmp-demo", undefined);
      const res = runRemoveCli(root, "tmp-demo");
      expect(res.status).toBe(0);
      expect(res.stdout).toContain("pnpm install");
      expect(existsSync(join(root, "apps", "tmp-demo"))).toBe(false);
      expect(snapshot(root)).toEqual(before);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("a missing marker line yields a warning naming the file and the other entries are still removed", () => {
    const root = seedTempRoot();
    try {
      addApp(root, "tmp-demo", undefined);
      const appsFile = join(root, "packages/server/src/apps.ts");
      const lines = readFileSync(appsFile, "utf8").split("\n");
      const kept = lines.filter((l) => l.trim() !== "tmpDemoPlugin,");
      expect(kept.length).toBe(lines.length - 1);
      writeFileSync(appsFile, kept.join("\n"));

      const res = runRemoveCli(root, "tmp-demo");
      expect(res.status).toBe(0);
      expect(res.stderr).toContain("packages/server/src/apps.ts");
      expect(readFileSync(appsFile, "utf8")).not.toContain("tmp-demo");
      expect(readFileSync(join(root, "packages/host/plugins/register.tsx"), "utf8")).not.toContain("tmp-demo");
      expect(readFileSync(join(root, "packages/server/package.json"), "utf8")).not.toContain("@seance/tmp-demo");
      expect(existsSync(join(root, "apps", "tmp-demo"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("remove-app on the hand-written demo apps", () => {
  // The demo apps were not generated by new-app, so their identifiers do not
  // follow the template's naming (OuijaBoard, retroPlugin, retroMeta).
  // remove-app must still find their wiring through what it imports.
  it.each(["ouija", "haunted-retro"])("removes every trace of %s", (name) => {
    if (!existsSync(join(REPO_ROOT, "apps", name))) return; // already removed from this repo
    const root = seedTempRoot();
    try {
      mkdirSync(join(root, "apps", name), { recursive: true });
      const result = removeApp(root, name);
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.warnings).toEqual([]);
      for (const rel of WIRING_FILES) {
        expect(readFileSync(join(root, rel), "utf8")).not.toContain(`@seance/${name}`);
      }
      const apps = readFileSync(join(root, "packages/server/src/apps.ts"), "utf8");
      const register = readFileSync(join(root, "packages/host/plugins/register.tsx"), "utf8");
      expect(apps).toContain("// @seance:apps");
      expect(register).toContain("// @seance:apps");
      expect(existsSync(join(root, "apps", name))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
