import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { Pane } from "tweakpane";
import { asRoutePath } from "../../src/shell/view.js";
import { registerView } from "../../src/shell/registry.js";
import { mount } from "../../src/views/home/mount.js";

interface PlaygroundPackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

describe("/home landing view", () => {
  it("lists every other registered view and does not list itself", () => {
    registerView({
      path: asRoutePath("/home-view-fixture"),
      label: "Fixture View",
      mount: () => () => {},
    });

    const container = document.createElement("div");
    const panel = new Pane();
    const controller = new AbortController();
    const teardown = mount({ container, panel, signal: controller.signal });

    const links = Array.from(container.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(links).toContain("#/home-view-fixture");
    expect(links).not.toContain("#/home");

    void teardown();
    expect(container.childElementCount).toBe(0);
  });

  it("renders balanced dual-card showcase links to ./vue/ and ./react/ with zero framework deps and clean teardown", () => {
    registerView({
      path: asRoutePath("/home-dual-card-fixture"),
      label: "Dual Card Verification Fixture",
      mount: () => () => {},
    });

    const container = document.createElement("div");
    const panel = new Pane();
    const controller = new AbortController();
    const teardown = mount({ container, panel, signal: controller.signal });

    const vueAnchor = container.querySelector<HTMLAnchorElement>('a[href="./vue/"]');
    const reactAnchor = container.querySelector<HTMLAnchorElement>('a[href="./react/"]');
    const fixtureAnchor = container.querySelector<HTMLAnchorElement>(
      'a[href="#/home-dual-card-fixture"]',
    );

    expect(vueAnchor).not.toBeNull();
    expect(reactAnchor).not.toBeNull();
    expect(fixtureAnchor).not.toBeNull();
    expect(vueAnchor?.textContent).toMatch(/vue/i);
    expect(reactAnchor?.textContent).toMatch(/react/i);

    const dir = path.dirname(fileURLToPath(import.meta.url));
    const pkgRaw = readFileSync(path.join(dir, "../../package.json"), "utf8");
    const pkg = JSON.parse(pkgRaw) as PlaygroundPackageJson;
    const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };
    expect(allDeps["@nmdevs/trace-kit-vue"]).toBeUndefined();
    expect(allDeps["@nmdevs/trace-kit-react"]).toBeUndefined();

    void teardown();
    expect(container.childElementCount).toBe(0);
  });
});
