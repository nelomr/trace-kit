import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  auditPackageManifest,
  auditTarballEntries,
  auditWorkspaceRootAndChangeset,
  discoverPublishablePackages,
  runAttwOnTarball,
  runPublintOnTarball,
  verifyUseClientDirective,
} from "../../../scripts/verify-package-exports.mjs";

const testFileDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(testFileDir, "../../..");

function withTempDir<T>(prefix: string, fn: (dir: string) => T): T {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function withTempDirAsync<T>(prefix: string, fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function writeFiles(rootDir: string, files: Readonly<Record<string, string>>): void {
  for (const [relPath, content] of Object.entries(files)) {
    const absPath = path.join(rootDir, relPath);
    mkdirSync(path.dirname(absPath), { recursive: true });
    writeFileSync(absPath, content, "utf8");
  }
}

function createValidExtractedPackage(
  rootDir: string,
  pkgName = "@nmdevs/trace-kit-example",
): { pkgDir: string; manifest: Record<string, unknown> } {
  const pkgDir = path.join(rootDir, "package");
  const manifest: Record<string, unknown> = {
    name: pkgName,
    version: "0.0.1",
    type: "module",
    sideEffects: false,
    license: "MPL-2.0",
    main: "./dist/index.cjs",
    module: "./dist/index.js",
    types: "./dist/index.d.ts",
    exports: {
      ".": {
        import: {
          types: "./dist/index.d.ts",
          default: "./dist/index.js",
        },
        require: {
          types: "./dist/index.d.cts",
          default: "./dist/index.cjs",
        },
      },
    },
    files: ["dist", "LICENSE"],
    publishConfig: { access: "public" },
    author: "Nelo Martinez",
    repository: {
      type: "git",
      url: "git+https://github.com/nelomr/trace-kit.git",
      directory: "packages/example",
    },
    homepage: "https://github.com/nelomr/trace-kit#readme",
    bugs: { url: "https://github.com/nelomr/trace-kit/issues" },
    keywords: ["trace-kit"],
  };

  const prefix = pkgName === "@nmdevs/trace-kit-react" ? '"use client";\n' : "";
  writeFiles(pkgDir, {
    "package.json": JSON.stringify(manifest, null, 2),
    LICENSE: "MIT License\n",
    "dist/index.js": `${prefix}export const value = 1;\n`,
    "dist/index.cjs": `${prefix}"use strict";\nexports.value = 1;\n`,
    "dist/index.d.ts": "export declare const value: number;\n",
    "dist/index.d.ts.map": '{"version":3,"file":"index.d.ts","sources":[],"mappings":""}\n',
    "dist/index.d.cts": "export declare const value: number;\n",
  });

  return { pkgDir, manifest };
}

function packDirectoryAsTarball(parentDir: string, tgzName = "synthetic.tgz"): Buffer {
  const tgzPath = path.join(parentDir, tgzName);
  execFileSync("tar", ["--format=ustar", "-czf", tgzPath, "-C", parentDir, "package"], {
    env: { ...process.env, COPYFILE_DISABLE: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  return readFileSync(tgzPath);
}

describe("verify-package-exports gate: negative fixtures & anti-vacuity contract", () => {
  describe("1. Dynamic publishable package discovery (anti-vacuity)", () => {
    it("discovers all 4 publishable @nmdevs/trace-kit-* packages in the real repo and excludes private apps", () => {
      const discovered = discoverPublishablePackages(repoRoot);
      expect(discovered.map((pkg) => pkg.name)).toEqual([
        "@nmdevs/trace-kit-core",
        "@nmdevs/trace-kit-react",
        "@nmdevs/trace-kit-renderers",
        "@nmdevs/trace-kit-vue",
      ]);
      for (const pkg of discovered) {
        expect(pkg.dir.startsWith("apps/")).toBe(false);
      }
    });

    it("throws when zero publishable packages are discovered in a private-only workspace fixture", () => {
      withTempDir("tk-exports-private-only-", (tmpRoot) => {
        writeFiles(tmpRoot, {
          "pnpm-workspace.yaml": "packages:\n  - 'packages/*'\n  - 'apps/*'\n",
          "apps/demo/package.json": JSON.stringify({
            name: "@nmdevs/trace-kit-demo",
            private: true,
            version: "0.0.1",
          }),
          "packages/internal/package.json": JSON.stringify({
            name: "@nmdevs/trace-kit-internal",
            private: true,
            version: "0.0.1",
          }),
        });

        expect(() => discoverPublishablePackages(tmpRoot)).toThrow(
          /zero publishable packages/i,
        );
      });
    });
  });

  describe("2. Manifest, exports shape, unresolved protocols, engines, root & changeset invariants", () => {
    it("accepts the real workspace root package.json and .changeset/config.json", () => {
      expect(auditWorkspaceRootAndChangeset(repoRoot)).toEqual([]);
    });

    it("rejects root package.json declaring exports and .changeset/config.json with access: restricted", () => {
      withTempDir("tk-exports-root-changeset-", (tmpRoot) => {
        writeFiles(tmpRoot, {
          "package.json": JSON.stringify({
            name: "trace-kit",
            private: true,
            exports: { ".": "./packages/core/dist/index.js" },
          }),
          ".changeset/config.json": JSON.stringify({
            access: "restricted",
          }),
        });

        const violations = auditWorkspaceRootAndChangeset(tmpRoot);
        expect(violations.some((v) => /exports/i.test(v))).toBe(true);
        expect(violations.some((v) => /changeset/i.test(v) && /public/i.test(v))).toBe(true);
      });
    });

    it("rejects flat exports manifest { types, import, require }", () => {
      withTempDir("tk-exports-flat-", (tmpRoot) => {
        const { pkgDir, manifest } = createValidExtractedPackage(tmpRoot);
        manifest["exports"] = {
          ".": {
            types: "./dist/index.d.ts",
            import: "./dist/index.js",
            require: "./dist/index.cjs",
          },
        };

        const violations = auditPackageManifest("@nmdevs/trace-kit-example", manifest, pkgDir);
        expect(violations.length).toBeGreaterThan(0);
        expect(violations.some((v) => /nested/i.test(v) || /import.*types/i.test(v))).toBe(true);
      });
    });

    it("rejects misordered default before types inside nested import/require conditions", () => {
      withTempDir("tk-exports-order-", (tmpRoot) => {
        const { pkgDir, manifest } = createValidExtractedPackage(tmpRoot);
        manifest["exports"] = {
          ".": {
            import: {
              default: "./dist/index.js",
              types: "./dist/index.d.ts",
            },
            require: {
              default: "./dist/index.cjs",
              types: "./dist/index.d.cts",
            },
          },
        };

        const violations = auditPackageManifest("@nmdevs/trace-kit-example", manifest, pkgDir);
        expect(violations.some((v) => /import/i.test(v) && /types.*default/i.test(v))).toBe(true);
        expect(violations.some((v) => /require/i.test(v) && /types.*default/i.test(v))).toBe(true);
      });
    });

    it("rejects unresolved workspace: and catalog: specifiers in packed dependencies", () => {
      withTempDir("tk-exports-protocols-", (tmpRoot) => {
        const { pkgDir, manifest } = createValidExtractedPackage(tmpRoot);
        manifest["dependencies"] = {
          "@nmdevs/trace-kit-core": "workspace:*",
        };
        manifest["optionalDependencies"] = {
          esbuild: "catalog:",
        };

        const violations = auditPackageManifest("@nmdevs/trace-kit-example", manifest, pkgDir);
        expect(violations.some((v) => v.includes("workspace:*"))).toBe(true);
        expect(violations.some((v) => v.includes("catalog:"))).toBe(true);
      });
    });

    it('rejects "engines": { "node": ">=24" } on a published package', () => {
      withTempDir("tk-exports-engines-", (tmpRoot) => {
        const { pkgDir, manifest } = createValidExtractedPackage(tmpRoot);
        manifest["engines"] = { node: ">=24" };

        const violations = auditPackageManifest("@nmdevs/trace-kit-example", manifest, pkgDir);
        expect(violations.some((v) => /engines\.node/i.test(v))).toBe(true);
      });
    });
  });

  describe("3. Tarball whitelist hygiene & forbidden path leakage", () => {
    it("rejects leaked test, src, bench, screenshot, tsconfig, and tsup.config entries", () => {
      const leakedEntries = [
        "package/package.json",
        "package/LICENSE",
        "package/dist/index.js",
        "package/test/foo.test.ts",
        "package/src/index.ts",
        "package/bench/x.ts",
        "package/test/visual/__screenshots__/a.png",
        "package/tsconfig.json",
        "package/tsup.config.ts",
      ];

      const violations = auditTarballEntries("@nmdevs/trace-kit-core", leakedEntries);
      expect(violations.some((v) => v.includes("package/test/foo.test.ts"))).toBe(true);
      expect(violations.some((v) => v.includes("package/src/index.ts"))).toBe(true);
      expect(violations.some((v) => v.includes("package/bench/x.ts"))).toBe(true);
      expect(
        violations.some((v) => v.includes("package/test/visual/__screenshots__/a.png")),
      ).toBe(true);
      expect(violations.some((v) => v.includes("package/tsconfig.json"))).toBe(true);
      expect(violations.some((v) => v.includes("package/tsup.config.ts"))).toBe(true);
    });
  });

  describe("4. LICENSE & SIL OFL 1.1 LICENSE-Inter.txt audit", () => {
    it("rejects @nmdevs/trace-kit-renderers tarball missing package/dist/font/LICENSE-Inter.txt", () => {
      const entriesMissingInterLicense = [
        "package/package.json",
        "package/LICENSE",
        "package/dist/index.js",
        "package/dist/font/index.js",
      ];

      const violations = auditTarballEntries("@nmdevs/trace-kit-renderers", entriesMissingInterLicense);
      expect(violations.some((v) => v.includes("LICENSE-Inter.txt"))).toBe(true);
    });

    it("rejects any package tarball missing package/LICENSE", () => {
      const entriesMissingLicense = [
        "package/package.json",
        "package/dist/index.js",
      ];

      const violations = auditTarballEntries("@nmdevs/trace-kit-core", entriesMissingLicense);
      expect(violations.some((v) => v.includes("package/LICENSE"))).toBe(true);
    });
  });

  describe('5. @nmdevs/trace-kit-react byte-0 "use client" directive verification', () => {
    it('accepts leading byte-0 "use client" directive in ESM and CJS', () => {
      expect(verifyUseClientDirective("dist/index.js", '"use client";\nexport {};\n')).toEqual([]);
      expect(
        verifyUseClientDirective("dist/index.cjs", '"use client";\n"use strict";\n'),
      ).toEqual([]);
    });

    it('rejects missing "use client" or directive placed after import / "use strict"', () => {
      const missing = verifyUseClientDirective("dist/index.js", "export const x = 1;\n");
      expect(missing.length).toBeGreaterThan(0);

      const afterImport = verifyUseClientDirective(
        "dist/index.js",
        'import * as React from "react";\n"use client";\n',
      );
      expect(afterImport.length).toBeGreaterThan(0);

      const afterUseStrict = verifyUseClientDirective(
        "dist/index.cjs",
        '"use strict";\n"use client";\n',
      );
      expect(afterUseStrict.length).toBeGreaterThan(0);
    });

    it('fails auditPackageManifest when @nmdevs/trace-kit-react dist/index.js or dist/index.cjs lacks byte-0 "use client"', () => {
      withTempDir("tk-exports-react-rsc-", (tmpRoot) => {
        const { pkgDir, manifest } = createValidExtractedPackage(tmpRoot, "@nmdevs/trace-kit-react");
        writeFileSync(
          path.join(pkgDir, "dist/index.cjs"),
          '"use strict";\n"use client";\nexports.value = 1;\n',
          "utf8",
        );

        const violations = auditPackageManifest("@nmdevs/trace-kit-react", manifest, pkgDir);
        expect(violations.some((v) => v.includes("use client") && v.includes("index.cjs"))).toBe(
          true,
        );
      });
    });
  });

  describe("6. Strict publint runner catches real packaging errors", () => {
    it("fails when an export points to a missing file", async () => {
      await withTempDirAsync("tk-publint-missing-", async (tmpRoot) => {
        const { pkgDir, manifest } = createValidExtractedPackage(tmpRoot);
        manifest["exports"] = {
          ".": {
            import: {
              types: "./dist/index.d.ts",
              default: "./dist/missing.js",
            },
            require: {
              types: "./dist/index.d.cts",
              default: "./dist/index.cjs",
            },
          },
        };
        writeFileSync(path.join(pkgDir, "package.json"), JSON.stringify(manifest, null, 2), "utf8");

        const result = await runPublintOnTarball(pkgDir, "@nmdevs/trace-kit-example");
        expect(result.ok).toBe(false);
        expect(result.issueCount).toBeGreaterThan(0);
      });
    });

    it("fails when default condition is placed before types condition", async () => {
      await withTempDirAsync("tk-publint-order-", async (tmpRoot) => {
        const { pkgDir, manifest } = createValidExtractedPackage(tmpRoot);
        manifest["exports"] = {
          ".": {
            import: {
              default: "./dist/index.js",
              types: "./dist/index.d.ts",
            },
            require: {
              types: "./dist/index.d.cts",
              default: "./dist/index.cjs",
            },
          },
        };
        writeFileSync(path.join(pkgDir, "package.json"), JSON.stringify(manifest, null, 2), "utf8");

        const result = await runPublintOnTarball(pkgDir, "@nmdevs/trace-kit-example");
        expect(result.ok).toBe(false);
        expect(result.issueCount).toBeGreaterThan(0);
      });
    });
  });

  describe("7. @arethetypeswrong/core node16 profile reproduces FalseESM on flat exports", () => {
    it('fails with FalseESM under node16 CJS for a "type": "module" flat exports tarball', async () => {
      await withTempDirAsync("tk-attw-false-esm-", async (tmpRoot) => {
        const { pkgDir, manifest } = createValidExtractedPackage(tmpRoot);
        manifest["exports"] = {
          ".": {
            types: "./dist/index.d.ts",
            import: "./dist/index.js",
            require: "./dist/index.cjs",
          },
        };
        writeFileSync(path.join(pkgDir, "package.json"), JSON.stringify(manifest, null, 2), "utf8");

        const tgzBuffer = packDirectoryAsTarball(tmpRoot);
        const result = await runAttwOnTarball(tgzBuffer, "@nmdevs/trace-kit-example", 1);

        expect(result.ok).toBe(false);
        expect(result.problemCount).toBeGreaterThan(0);
        expect(result.violations.some((v) => v.includes("FalseESM"))).toBe(true);
      });
    });
  });
});
