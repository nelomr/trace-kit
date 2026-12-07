import { registeredViews } from "../../shell/registry.js";
import type { ViewHost, ViewTeardown } from "../../shell/view.js";

interface CompanionCardSpec {
  readonly badge: string;
  readonly title: string;
  readonly description: string;
  readonly href: string;
  readonly ctaLabel: string;
  readonly accentColor: string;
}

const COMPANION_CARDS: readonly CompanionCardSpec[] = [
  {
    badge: "VUE 3 // @nmdevs/trace-kit-vue",
    title: "Vue 3 OSA-1550 Sandbox",
    description:
      "Full-bleed OSA-1550 benchtop workbench powered by @nmdevs/trace-kit-vue with zero-proxy " +
      "telemetry, 60 Hz streaming, log-Y power scaling, and live WebGL2 context loss/recovery.",
    href: "./vue/",
    ctaLabel: "Launch Vue 3 OSA-1550 Sandbox ->",
    accentColor: "#42b883",
  },
  {
    badge: "REACT 19 // @nmdevs/trace-kit-react",
    title: "React 19 OSA-1550 Sandbox + A11y Inspector",
    description:
      "Pure-TypeScript React 19 OSA-1550 workbench powered by @nmdevs/trace-kit-react with " +
      "unmanaged-canvas 60 Hz streaming, synchronized Split Compare, and the interactive " +
      "Accessibility & Keyboard Inspector.",
    href: "./react/",
    ctaLabel: "Launch React 19 OSA-1550 Sandbox ->",
    accentColor: "var(--tk-color-accent)",
  },
];

function createCompanionCard(spec: CompanionCardSpec): HTMLElement {
  const card = document.createElement("article");
  card.style.cssText =
    "display:flex;flex-direction:column;justify-content:space-between;gap:var(--tk-space-4);" +
    "padding:var(--tk-space-4);background:var(--tk-color-surface);" +
    `border:1px solid var(--tk-color-border);border-left:3px solid ${spec.accentColor};` +
    "border-radius:var(--tk-radius-sm);";

  const copy = document.createElement("div");

  const badge = document.createElement("div");
  badge.textContent = spec.badge;
  badge.style.cssText =
    "font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:0.7rem;" +
    `letter-spacing:0.08em;color:${spec.accentColor};margin-bottom:var(--tk-space-1);`;
  copy.appendChild(badge);

  const title = document.createElement("h2");
  title.textContent = spec.title;
  title.style.cssText =
    "font-weight:600;font-size:var(--tk-font-size-base);margin:0 0 var(--tk-space-1) 0;";
  copy.appendChild(title);

  const desc = document.createElement("p");
  desc.textContent = spec.description;
  desc.style.cssText =
    "margin:0;color:var(--tk-color-text-muted);font-size:var(--tk-font-size-sm);line-height:1.45;";
  copy.appendChild(desc);

  const cta = document.createElement("a");
  cta.href = spec.href;
  cta.textContent = spec.ctaLabel;
  cta.style.cssText =
    "display:inline-flex;align-items:center;align-self:flex-start;padding:0.55rem 0.95rem;" +
    `background:var(--tk-color-surface-raised);border:1px solid ${spec.accentColor};` +
    `border-radius:var(--tk-radius-sm);color:${spec.accentColor};text-decoration:none;` +
    "font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:var(--tk-font-size-sm);" +
    "font-weight:600;white-space:nowrap;";

  card.append(copy, cta);
  return card;
}

/**
 * The landing view, reached at `/home` and as the default when the hash is empty. Lists every
 * other registered view as an interactive lab card alongside a balanced dual-card companion
 * showcase linking to both the Vue 3 (`./vue/`) and React 19 (`./react/`) OSA-1550 Sandboxes.
 * Native hash navigation (`<a href="#/path">`) handles route transitions — the router's own
 * `hashchange` listener reacts to it — so this view adds no listener of its own and its
 * teardown is a plain DOM removal.
 *
 * Reads `registeredViews()` at mount time, after every view module has registered itself
 * through `views/index.ts`'s import chain, so the list is always the real registered set and
 * never hand-maintained.
 */
export function mount(host: ViewHost): ViewTeardown {
  const root = document.createElement("div");
  root.style.cssText =
    "max-width:960px;margin:0 auto;padding:var(--tk-space-6) 0;" +
    "font-family:var(--tk-font-family);color:var(--tk-color-text);";

  const header = document.createElement("header");
  header.style.cssText =
    "border-bottom:1px solid var(--tk-color-border);padding-bottom:var(--tk-space-6);" +
    "margin-bottom:var(--tk-space-6);";

  const eyebrow = document.createElement("div");
  eyebrow.textContent = "TRACEKIT // VANILLA TS LABORATORY";
  eyebrow.style.cssText =
    "font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:0.75rem;" +
    "letter-spacing:0.08em;color:var(--tk-color-accent);margin-bottom:var(--tk-space-2);";
  header.appendChild(eyebrow);

  const heading = document.createElement("h1");
  heading.textContent = "TraceKit Playground";
  heading.style.cssText =
    "font-size:var(--tk-font-size-xl);line-height:1.2;margin:0 0 var(--tk-space-2) 0;" +
    "letter-spacing:-0.015em;";
  header.appendChild(heading);

  const intro = document.createElement("p");
  intro.textContent =
    "Zero-framework testbed for @nmdevs/trace-kit-core decimation kernels, dual-engine Canvas2D/WebGL2 " +
    "orchestration, viewport interaction math, streaming transport, and publication-grade SVG export.";
  intro.style.cssText =
    "margin:0;max-width:68ch;color:var(--tk-color-text-muted);font-size:var(--tk-font-size-base);";
  header.appendChild(intro);
  root.appendChild(header);

  const companionShowcase = document.createElement("section");
  companionShowcase.setAttribute("aria-label", "Framework Instrument Sandboxes");
  companionShowcase.style.cssText =
    "display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));" +
    "gap:var(--tk-space-4);margin-bottom:var(--tk-space-6);";
  for (const spec of COMPANION_CARDS) {
    companionShowcase.appendChild(createCompanionCard(spec));
  }
  root.appendChild(companionShowcase);

  const sectionTitle = document.createElement("h2");
  sectionTitle.textContent = "Registered Verification Views";
  sectionTitle.style.cssText =
    "font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:0.75rem;" +
    "text-transform:uppercase;letter-spacing:0.08em;color:var(--tk-color-text-muted);" +
    "margin:0 0 var(--tk-space-3) 0;";
  root.appendChild(sectionTitle);

  const list = document.createElement("ul");
  list.style.cssText =
    "list-style:none;padding:0;margin:0;display:grid;" +
    "grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:var(--tk-space-3);";

  const views = registeredViews().filter((view) => view.path !== "/home");
  if (views.length === 0) {
    const empty = document.createElement("li");
    empty.textContent = "No views registered yet.";
    empty.style.cssText =
      "color:var(--tk-color-text-muted);padding:var(--tk-space-4);" +
      "background:var(--tk-color-surface);border:1px solid var(--tk-color-border);" +
      "border-radius:var(--tk-radius-sm);";
    list.appendChild(empty);
  }
  for (const view of views) {
    const item = document.createElement("li");
    item.style.margin = "0";

    const link = document.createElement("a");
    link.href = `#${view.path}`;
    link.style.cssText =
      "display:flex;flex-direction:column;gap:var(--tk-space-1);height:100%;" +
      "padding:var(--tk-space-4);background:var(--tk-color-surface);" +
      "border:1px solid var(--tk-color-border);border-radius:var(--tk-radius-sm);" +
      "text-decoration:none;color:var(--tk-color-text);";

    const labelEl = document.createElement("span");
    labelEl.textContent = view.label;
    labelEl.style.cssText = "font-weight:600;font-size:var(--tk-font-size-base);";
    link.appendChild(labelEl);

    const routeEl = document.createElement("span");
    routeEl.textContent = `#${view.path}`;
    routeEl.style.cssText =
      "font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:0.75rem;" +
      "color:var(--tk-color-accent);";
    link.appendChild(routeEl);

    item.appendChild(link);
    list.appendChild(item);
  }
  root.appendChild(list);

  host.container.appendChild(root);

  return () => {
    root.remove();
  };
}
