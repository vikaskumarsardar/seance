// Shared by scripts/new-app.mjs and scripts/remove-app.mjs so that what one
// inserts is exactly what the other removes.

export const APP_NAME_PATTERN = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
export const MAX_APP_NAME_LENGTH = 40;

const SERVER_APPS = "packages/server/src/apps.ts";
const HOST_REGISTER = "packages/host/plugins/register.tsx";

/** "haunted-chess" -> { camel: "hauntedChess", pascal: "HauntedChess" } */
export function deriveNames(name) {
  const words = name.split("-");
  const pascal = words.map((w) => w[0].toUpperCase() + w.slice(1)).join("");
  const camel = pascal[0].toLowerCase() + pascal.slice(1);
  return { camel, pascal };
}

/** Returns "usage" when no name was given, "invalid" for a bad name, otherwise null. */
export function validateAppName(name) {
  if (!name) return "usage";
  if (!APP_NAME_PATTERN.test(name) || name.length > MAX_APP_NAME_LENGTH) return "invalid";
  return null;
}

/**
 * The exact lines new-app inserts (without indentation), keyed by wiring file
 * (relative to the repo root) and then by marker. Lines are listed in insertion order.
 */
export function wiringLines(name) {
  const { camel, pascal } = deriveNames(name);
  const pkgName = `@seance/${name}`;
  return {
    [SERVER_APPS]: {
      "// @seance:imports": [`import { ${camel}Plugin } from "${pkgName}";`],
      "// @seance:apps": [`${camel}Plugin,`],
    },
    [HOST_REGISTER]: {
      "// @seance:imports": [
        `import { ${camel}Meta } from '${pkgName}';`,
        `import { ${pascal} } from '${pkgName}/client';`,
      ],
      "// @seance:apps": [`{ meta: ${camel}Meta, Component: ${pascal} as React.ComponentType<unknown> },`],
    },
  };
}
