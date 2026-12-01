import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Asserts exact set equality in both directions between the files listed in `SIDE-EFFECTS.md`
// and the actual `.ts` files under `src/`: bundlers rely on this audit to tree-shake safely
// (`"sideEffects": false`), so a file added to `src/` without an audit row must fail this check
// just as a stale row for a removed file does. Every audited file must declare side effect `none`.
const packageRoot = path.resolve(fileURLToPath(import.meta.url), "../../..");

interface AuditRow {
  readonly file: string;
  readonly sideEffect: string;
}

function extractAuditRows(markdown: string): AuditRow[] {
  const rows: AuditRow[] = [];
  const rowPattern = /^\|\s*`([^`]+\.ts)`\s*\|(.*)\|\s*([^|]*?)\s*\|\s*$/gm;
  for (const match of markdown.matchAll(rowPattern)) {
    const file = match[1];
    const sideEffect = match[3];
    if (file !== undefined && sideEffect !== undefined) {
      rows.push({ file: file.startsWith("src/") ? file : `src/${file}`, sideEffect });
    }
  }
  return rows;
}

function walkTsFiles(dir: string, out: Set<string>): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const absolutePath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTsFiles(absolutePath, out);
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      out.add(path.relative(packageRoot, absolutePath).split(path.sep).join("/"));
    }
  }
}

describe("SIDE-EFFECTS.md audit", () => {
  const rows = extractAuditRows(readFileSync(path.join(packageRoot, "SIDE-EFFECTS.md"), "utf8"));
  const audited = new Set(rows.map((row) => row.file));
  const actual = new Set<string>();
  walkTsFiles(path.join(packageRoot, "src"), actual);

  it("lists exactly the .ts files under src/ — no more, no fewer", () => {
    const missingFromAudit = [...actual].filter((file) => !audited.has(file)).sort();
    const staleInAudit = [...audited].filter((file) => !actual.has(file)).sort();

    expect(missingFromAudit).toEqual([]);
    expect(staleInAudit).toEqual([]);
    expect(actual.size).toBe(57);
  });

  it("lists each file once and declares side effect `none` for every row", () => {
    expect(rows.length).toBe(audited.size);
    const offenders = rows.filter((row) => row.sideEffect !== "none").map((row) => row.file);
    expect(offenders).toEqual([]);
  });
});
