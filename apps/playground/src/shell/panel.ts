import { Pane } from "tweakpane";

export type { BindingScope } from "./binding-scope.js";
export { withBindingScope } from "./binding-scope.js";

// Dedicated in-flow host element for the shared tweakpane root. Mounting `Pane` inside an
// explicit container prevents tweakpane from injecting a `position: fixed; top: 8px; right: 8px`
// `.tp-dfwv` overlay directly on `document.body` that would cover view buttons and navigation
// controls underneath. `bootstrap.ts` mounts this host inside the dockable/hideable sidebar.
export const sharedPanelHost = document.createElement("div");
sharedPanelHost.id = "tk-panel-host";
sharedPanelHost.setAttribute("data-role", "options-panel-host");

// Exactly one tweakpane Pane at module scope: every view receives this
// same reference through `ViewHost.panel`, so a control contributed by one view and removed
// on unmount never leaves a second, orphaned panel instance behind. Requires a real DOM —
// deliberately NOT imported by the buffer-ownership module (`mount.ts`'s `createCoreMathState`
// uses `binding-scope.ts` directly instead), so that module stays importable from a Node test.
export const sharedPanel = new Pane({
  container: sharedPanelHost,
  title: "Options",
  expanded: true,
});
