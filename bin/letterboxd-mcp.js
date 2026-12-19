#!/usr/bin/env node
// Node refuses to strip types from .ts files under node_modules, where npx and pnpm dlx install
// this package, so strip them here as each one loads.
import { registerHooks, stripTypeScriptTypes } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

registerHooks({
  load(url, context, next) {
    if (!url.endsWith(".ts")) return next(url, context);
    const source = stripTypeScriptTypes(readFileSync(fileURLToPath(url), "utf8"));
    return { format: "module", source, shortCircuit: true };
  },
});

await import("../src/index.ts");
