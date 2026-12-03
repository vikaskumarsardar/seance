#!/usr/bin/env node
// pnpm new-app <name> ["Display Title"]
//
// Creates apps/<name> from templates/app and wires it into the skeleton:
//   - packages/server: dependency, tsconfig reference, entry in src/apps.ts
//   - packages/host:   dependency, entry in plugins/register.tsx
//   - root tsconfig:   project reference
// Then run `pnpm install && pnpm dev` and open http://localhost:3000.
//
// The repo root is the parent of this folder, or $SEANCE_ROOT when set (used by tests).

import { cpSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deriveNames, validateAppName, wiringLines } from "./appNames.mjs";

export const defaultRoot = () => process.env.SEANCE_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "..");

const USAGE = 'usage: pnpm new-app <name> ["Display Title"]   e.g. pnpm new-app haunted-chess "Haunted Chess"';

/** Throws an Error with a user-facing message on any failure. */
export function addApp(root, name, titleArg) {
  const problem = validateAppName(name);
  if (problem === "usage") throw new Error(USAGE);
  if (problem === "invalid") {
    throw new Error(`"${name}" is not a valid app name. Use lowercase letters, digits and dashes, e.g. haunted-chess.`);
  }

  const appDir = join(root, "apps", name);
  if (existsSync(appDir)) throw new Error(`apps/${name} already exists.`);

  const { camel, pascal } = deriveNames(name);
  const title =
    titleArg?.trim() ||
    name
      .split("-")
      .map((w) => w[0].toUpperCase() + w.slice(1))
      .join(" ");

  const replacements = [
    ["__APP_NAME__", name],
    ["__APP_TITLE__", title],
    ["__CAMEL__", camel],
    ["__PASCAL__", pascal],
  ];
  const fill = (text) => replacements.reduce((t, [from, to]) => t.split(from).join(to), text);

  // 1. Copy the template, filling in names.
  cpSync(join(root, "templates", "app"), appDir, { recursive: true });
  (function walk(dir) {
    for (const entry of readdirSync(dir)) {
      const p = join(dir, entry);
      if (statSync(p).isDirectory()) walk(p);
      else writeFileSync(p, fill(readFileSync(p, "utf8")));
    }
  })(appDir);

  // 2. Helpers for wiring.
  function editJson(rel, fn) {
    const p = join(root, rel);
    const data = JSON.parse(readFileSync(p, "utf8"));
    fn(data);
    writeFileSync(p, JSON.stringify(data, null, 2) + "\n");
  }

  function insertAtMarker(rel, marker, line) {
    const p = join(root, rel);
    const text = readFileSync(p, "utf8");
    const lines = text.split("\n");
    const i = lines.findIndex((l) => l.trim() === marker);
    if (i === -1) throw new Error(`could not find "${marker}" in ${rel}; add the entry by hand.`);
    const indent = lines[i].match(/^\s*/)[0];
    lines.splice(i, 0, indent + line);
    writeFileSync(p, lines.join("\n"));
  }

  const insertWiring = (rel) => {
    for (const [marker, lines] of Object.entries(wiringLines(name)[rel])) {
      for (const line of lines) insertAtMarker(rel, marker, line);
    }
  };

  const pkgName = `@seance/${name}`;

  // 3. Server: depend on the app and list its plugin.
  editJson("packages/server/package.json", (d) => {
    d.dependencies[pkgName] = "workspace:*";
  });
  editJson("packages/server/tsconfig.json", (d) => {
    d.references = [...(d.references ?? []), { path: `../../apps/${name}` }];
  });
  insertWiring("packages/server/src/apps.ts");

  // 4. Host: depend on the app and register its component.
  editJson("packages/host/package.json", (d) => {
    d.dependencies[pkgName] = "workspace:*";
  });
  insertWiring("packages/host/plugins/register.tsx");

  // 5. Root project references (editor / tsc -b).
  editJson("tsconfig.json", (d) => {
    d.references = [...(d.references ?? []), { path: `./apps/${name}` }];
  });

  return { title, pkgName };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [name, titleArg] = process.argv.slice(2);
  let result;
  try {
    result = addApp(defaultRoot(), name, titleArg);
  } catch (err) {
    console.error(`✖ ${err.message}`);
    process.exit(1);
  }
  const { title, pkgName } = result;
  console.log(`
✔ Created apps/${name} (${pkgName}) and wired it into the server and host.

Next:
  pnpm install
  pnpm dev                          # every app, gallery at http://localhost:3000
  SEANCE_APPS=${name} pnpm dev      # just ${title}

Make it yours:
  apps/${name}/src/reducer.ts       state, actions and rules (runs on the server)
  apps/${name}/src/client/App.tsx   the screen (useSharedState / usePresence)
  apps/${name}/src/index.ts         title, emoji and tagline
`);
}
