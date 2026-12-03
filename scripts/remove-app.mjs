#!/usr/bin/env node
// pnpm remove-app <name>
//
// Exact inverse of `pnpm new-app <name>`: deletes apps/<name> and removes the
// wiring that new-app added (server + host dependency, tsconfig references,
// and the marker entries in apps.ts and register.tsx).
//
// The repo root is the parent of this folder, or $SEANCE_ROOT when set (used by tests).
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { validateAppName, wiringLines } from "./appNames.mjs";

export const defaultRoot = () => process.env.SEANCE_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "..");

/** Returns { ok: true, warnings } or { ok: false, message }. Writes nothing when ok is false. */
export function removeApp(root, name) {
  const problem = validateAppName(name);
  if (problem === "usage") {
    return { ok: false, message: "usage: pnpm remove-app <name>   e.g. pnpm remove-app haunted-chess" };
  }
  if (problem === "invalid") {
    return {
      ok: false,
      message: `"${name}" is not a valid app name. Use lowercase letters, digits and dashes, e.g. haunted-chess.`,
    };
  }
  const appDir = join(root, "apps", name);
  if (!existsSync(appDir)) return { ok: false, message: `apps/${name} does not exist.` };

  const warnings = [];
  const pkgName = `@seance/${name}`;

  // Removes the lines new-app inserted. Exact matches first (so new-app then
  // remove-app restores the original bytes). Entries written by hand under
  // other names are then found through what they import: every import from
  // "@seance/<name>" or "@seance/<name>/client", and every list entry that
  // uses one of those imported identifiers.
  function removeLines(rel, expected) {
    const p = join(root, rel);
    if (!existsSync(p)) {
      warnings.push(`${rel} not found; nothing removed from it.`);
      return;
    }
    let lines = readFileSync(p, "utf8").split("\n");
    const missing = [];
    for (const entry of expected) {
      const i = lines.findIndex((l) => l.trim() === entry);
      if (i === -1) missing.push(entry);
      else lines.splice(i, 1);
    }

    if (missing.length > 0) {
      const esc = pkgName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const importRe = new RegExp(`^\\s*import\\s*(?:type\\s*)?\\{([^}]*)\\}\\s*from\\s*['"]${esc}(?:/client)?['"];?\\s*$`);
      const ids = [];
      lines = lines.filter((l) => {
        const m = l.match(importRe);
        if (!m) return true;
        for (const part of m[1].split(",")) {
          const local = part.trim().split(/\s+as\s+/).pop()?.trim();
          if (local) ids.push(local);
        }
        return false;
      });
      const usesId = (l) => ids.some((id) => new RegExp(`(^|[^\\w$])${id}([^\\w$]|$)`).test(l));
      const before = lines.length;
      // List entries only: lines inside an array literal, never declarations.
      lines = lines.filter((l) => !(usesId(l) && /^\s*(\{.*\},?|[\w$]+,)\s*$/.test(l)));
      if (ids.length === 0 && before === lines.length) {
        for (const entry of missing) warnings.push(`${rel}: entry not found: ${entry}`);
      }
    }
    writeFileSync(p, lines.join("\n"));
  }

  function editJson(rel, fn) {
    const p = join(root, rel);
    if (!existsSync(p)) {
      warnings.push(`${rel} not found; nothing removed from it.`);
      return;
    }
    const data = JSON.parse(readFileSync(p, "utf8"));
    fn(data, (what) => warnings.push(`${rel}: ${what} not found`));
    writeFileSync(p, JSON.stringify(data, null, 2) + "\n");
  }

  const removeDependency = (d, warn) => {
    if (d.dependencies && pkgName in d.dependencies) delete d.dependencies[pkgName];
    else warn(`dependency ${pkgName}`);
  };
  const removeReference = (refPath) => (d, warn) => {
    const before = d.references ?? [];
    const after = before.filter((r) => r.path !== refPath);
    if (after.length === before.length) warn(`reference ${refPath}`);
    else d.references = after;
  };

  for (const [rel, byMarker] of Object.entries(wiringLines(name))) {
    removeLines(rel, Object.values(byMarker).flat());
  }
  editJson("packages/server/package.json", removeDependency);
  editJson("packages/host/package.json", removeDependency);
  editJson("packages/server/tsconfig.json", removeReference(`../../apps/${name}`));
  editJson("tsconfig.json", removeReference(`./apps/${name}`));

  rmSync(appDir, { recursive: true, force: true });
  return { ok: true, warnings };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const name = process.argv[2];
  const result = removeApp(defaultRoot(), name);
  if (!result.ok) {
    console.error(`✖ ${result.message}`);
    process.exit(1);
  }
  result.warnings.forEach((w) => console.warn(`⚠ ${w}`));
  console.log(`
✔ Removed apps/${name} and its wiring.
Next:
  pnpm install   # update the lockfile
`);
}
