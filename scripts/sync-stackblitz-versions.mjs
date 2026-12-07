#!/usr/bin/env node
/**
 * Syncs `@nmdevs/trace-kit-*` semver ranges in `examples/stackblitz/*\/package.json`
 * with the current versions in `packages/*\/package.json` after `changeset version`.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const packagesDir = path.join(rootDir, "packages");
const templatesDir = path.join(rootDir, "examples", "stackblitz");

const workspaceVersions = new Map();
for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const manifestPath = path.join(packagesDir, entry.name, "package.json");
  if (!existsSync(manifestPath)) continue;
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (typeof manifest.name === "string" && typeof manifest.version === "string") {
    workspaceVersions.set(manifest.name, manifest.version);
  }
}

let updatedCount = 0;
if (existsSync(templatesDir)) {
  for (const entry of readdirSync(templatesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const tplPkgPath = path.join(templatesDir, entry.name, "package.json");
    if (!existsSync(tplPkgPath)) continue;
    const manifest = JSON.parse(readFileSync(tplPkgPath, "utf8"));
    let dirty = false;

    for (const field of ["dependencies", "devDependencies"]) {
      const deps = manifest[field];
      if (!deps || typeof deps !== "object") continue;
      for (const [depName, currentRange] of Object.entries(deps)) {
        const wsVersion = workspaceVersions.get(depName);
        if (!wsVersion) continue;
        const targetRange = `^${wsVersion}`;
        if (currentRange !== targetRange) {
          deps[depName] = targetRange;
          dirty = true;
        }
      }
    }

    if (dirty) {
      writeFileSync(tplPkgPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
      updatedCount += 1;
      console.log(`Synced StackBlitz template versions in examples/stackblitz/${entry.name}/package.json`);
    }
  }
}

console.log(`StackBlitz version sync complete (${updatedCount} template(s) updated).`);
