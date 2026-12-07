# Capability: playground-routing

## Requirements

### Requirement: Additive Route Registration
The route registry MUST resolve exactly the set of registered views, and registering an additional view MUST require no edit to the shell (no switch statement, no central view list to modify). The set of registered views is exactly the set of modules imported by the one registration file `apps/playground/src/views/index.ts`.

#### Scenario: The registry resolves exactly the 12 registered views
- **GIVEN**: the playground with every view module imported by `apps/playground/src/views/index.ts` registered
- **WHEN**: the registry's list of resolvable paths is inspected
- **THEN**: it equals exactly the 12-route set `/home`, `/core-math`, `/svg-export`, `/engine-parity`, `/streaming-transport`, `/engine-controller`, `/viewport-interaction`, `/multi-chart-sync`, `/measurement-markers`, `/wafer-die-map`, `/spectral-heatmap`, and `/stress-test-lab`, and no other path

### Requirement: Landing View and Default Route
A `/home` view MUST be registered, listing every other registered view (read from the registry
at mount time, not hand-maintained) as a navigable link. When the location hash is empty or
does not resolve to a registered path, the shell MUST land on `/home` rather than rendering a
"not found" panel — the professional-tool convention of an index page instead of a dead root
route.

#### Scenario: A fresh visit with no hash lands on the landing view
- **GIVEN**: the app is loaded with an empty `location.hash`
- **WHEN**: the shell finishes its initial navigation
- **THEN**: `/home` is mounted, and `location.hash` is updated to `#/home` (so a refresh or a
  shared link reproduces the same view)

#### Scenario: The landing view lists every other registered view
- **GIVEN**: `/home` is mounted with `/core-math` registered alongside it
- **WHEN**: the landing view's content is inspected
- **THEN**: it contains a link to `/core-math` and does not list itself

### Requirement: Balanced Mount/Unmount Lifecycle
A view's mount and unmount pair MUST be balanced: after unmount, the view MUST hold no event
listener, no animation-frame callback, and no observer that it registered during mount. This
MUST be asserted by count, not by manual inspection.

#### Scenario: Unmounting a fixture view leaves zero registered listeners
- **GIVEN**: a fixture view that registers one `resize` listener and one
  `requestAnimationFrame` callback during mount
- **WHEN**: the view is mounted and then unmounted, and the test instruments
  `addEventListener`/`removeEventListener` and `requestAnimationFrame`/`cancelAnimationFrame`
  call counts
- **THEN**: after unmount, the number of `removeEventListener` calls matching the mount's
  `addEventListener` calls is equal, and the animation-frame callback is cancelled, leaving a
  net-zero outstanding registration count

### Requirement: The SVG Export View Registers at `/svg-export` Without Shell Edits
The SVG export view MUST be registered through the registry's registration function at the path
`/svg-export` with a human-readable label, a mount function and an unmount function. Registering it
MUST require no edit to the shell sources, and it MUST appear automatically as a link on `/home`
(which reads the registry at mount time).

#### Scenario: The route resolves to the view
- **GIVEN**: the playground with all views registered
- **WHEN**: the registry resolves `/svg-export`
- **THEN**: it returns the SVG export view's mount function

#### Scenario: The landing view lists it
- **GIVEN**: `/home` mounted
- **WHEN**: its links are enumerated
- **THEN**: one link targets `/svg-export`

#### Scenario: Registration needs no shell or router edit
- **GIVEN**: the view registry, which the playground's registry test imports as the real view
  registration
- **WHEN**: routes are resolved from that registry
- **THEN**: the view's route resolves through the registry alone; no shell or router file is needed

### Requirement: The Engine Parity View Registers at `/engine-parity` Without Shell Edits
The engine-parity view (`playground-engine-parity-view`) MUST be registered through the registry's
registration function at the path `/engine-parity` with the label "Engine Parity", a mount function
and an unmount function, from a `register.ts` under
`apps/playground/src/views/engine-parity/` imported by `views/index.ts`. Registering it MUST
require no edit to the shell sources (router, landing, registry implementation), and it MUST
appear automatically as a link on `/home`.

#### Scenario: The route resolves to the view
- **GIVEN**: the playground with all views registered
- **WHEN**: the registry resolves `/engine-parity`
- **THEN**: it returns the engine-parity view's mount function

#### Scenario: The landing view lists it
- **GIVEN**: `/home` mounted
- **WHEN**: its links are enumerated
- **THEN**: one link targets `/engine-parity` with the label "Engine Parity"

#### Scenario: Registration needs no shell or router edit
- **GIVEN**: the view registry, which the playground's registry test imports as the real view
  registration
- **WHEN**: routes are resolved from that registry
- **THEN**: the view's route resolves through the registry alone; no shell or router file is needed

### Requirement: The Streaming Transport View Registers at `/streaming-transport` Without Shell Edits
The streaming transport view (`playground-streaming-transport-view`) MUST be registered through the
registry's registration function at the path `/streaming-transport` with a human-readable label
(e.g., `"Streaming Transport"`), a mount function, and an unmount function, from a `register.ts`
under `apps/playground/src/views/streaming-transport/` imported by
`apps/playground/src/views/index.ts`. Registering it MUST require no edit to shell, router, or
landing view sources, and it MUST appear automatically as a link on `/home`.

#### Scenario: The route resolves to the streaming transport view
- **GIVEN**: the playground with all views registered
- **WHEN**: the registry resolves `/streaming-transport`
- **THEN**: it returns the streaming transport view's mount function

#### Scenario: The landing view lists `/streaming-transport` automatically
- **GIVEN**: `/home` mounted with all registered views
- **WHEN**: its navigation links are enumerated
- **THEN**: one link targets `/streaming-transport` without any edit to the `/home` view source

### Requirement: The Engine Controller View Registers at `/engine-controller` Without Shell Edits
The engine controller view (`playground-engine-controller-view`) MUST be registered through the
registry's registration function at the path `/engine-controller` with a human-readable label
(e.g., `"Engine Controller"`), a mount function, and an unmount function, from a `register.ts`
under `apps/playground/src/views/engine-controller/` imported by
`apps/playground/src/views/index.ts`. Registering it MUST require no edit to shell, router, or
landing view sources, and it MUST appear automatically as a link on `/home`.

#### Scenario: The route resolves to the engine controller view
- **GIVEN**: the playground with all views registered
- **WHEN**: the registry resolves `/engine-controller`
- **THEN**: it returns the engine controller view's mount function

#### Scenario: The landing view lists `/engine-controller` automatically
- **GIVEN**: `/home` mounted with all registered views
- **WHEN**: its navigation links are enumerated
- **THEN**: one link targets `/engine-controller` without any edit to the `/home` view source

### Requirement: The Viewport Interaction View Registers at `/viewport-interaction` Without Shell Edits
The viewport interaction view (`playground-viewport-interaction-view`) MUST be registered through the
registry's registration function at the path `/viewport-interaction` with a human-readable label
(e.g., `"Viewport Interaction"`), a mount function, and an unmount function, from a `register.ts`
under `apps/playground/src/views/viewport-interaction/` imported by
`apps/playground/src/views/index.ts`. Registering it MUST require no edit to shell, router, or
landing view sources, and it MUST appear automatically as a link on `/home`.

#### Scenario: The route resolves to the viewport interaction view
- **GIVEN**: the playground with all views registered
- **WHEN**: the registry resolves `/viewport-interaction`
- **THEN**: it returns the viewport interaction view's mount function

#### Scenario: The landing view lists `/viewport-interaction` automatically
- **GIVEN**: `/home` mounted with all registered views
- **WHEN**: its navigation links are enumerated
- **THEN**: one link targets `/viewport-interaction` without any edit to the `/home` view source

### Requirement: The Multi-Chart Sync View Registers at `/multi-chart-sync` Without Shell Edits
The multi-chart sync view (`playground-multi-chart-sync-view`) MUST be registered through the
registry's registration function at the path `/multi-chart-sync` with a human-readable label
(e.g., `"Multi-Chart Sync"`), a mount function, and an unmount function, from a `register.ts`
under `apps/playground/src/views/multi-chart-sync/` imported by `apps/playground/src/views/index.ts`.
Registering it MUST require no edit to shell, router, or landing view sources, and it MUST appear
automatically as a link on `/home`.

#### Scenario: The route resolves to the multi-chart sync view
- **GIVEN**: the playground with all views registered
- **WHEN**: the registry resolves `/multi-chart-sync`
- **THEN**: it returns the multi-chart sync view's mount function

#### Scenario: The landing view lists `/multi-chart-sync` automatically
- **GIVEN**: `/home` mounted with all registered views
- **WHEN**: its navigation links are enumerated
- **THEN**: one link targets `/multi-chart-sync` without any edit to the `/home` view source

### Requirement: The Measurement Markers View Registers at `/measurement-markers` Without Shell Edits
The measurement markers view (`playground-measurement-markers-view`) MUST be registered through the registry's registration function at the path `/measurement-markers` with the label `"Measurement Markers"`, a mount function, and an unmount function, from `apps/playground/src/views/measurement-markers/register.ts` imported by `apps/playground/src/views/index.ts`. Registering it MUST require no edit to shell, router, or `/home` landing view sources, and it MUST appear automatically as a link on `/home`.

#### Scenario: The route resolves to the measurement markers view
- **GIVEN**: the playground with all views registered
- **WHEN**: the registry resolves `/measurement-markers`
- **THEN**: it returns the measurement markers view's mount function

#### Scenario: The landing view lists `/measurement-markers` automatically
- **GIVEN**: `/home` mounted with all registered views
- **WHEN**: its navigation links are enumerated
- **THEN**: one link targets `/measurement-markers` with the label `"Measurement Markers"` without any edit to the `/home` view source

### Requirement: The Wafer Die Map View Registers at `/wafer-die-map` Without Shell Edits
The wafer die map view (`playground-wafer-die-map-view`) MUST be registered through the registry's registration function at the path `/wafer-die-map` with the label `"Wafer Die Map"`, a mount function, and an unmount function, from `apps/playground/src/views/wafer-die-map/register.ts` imported additively by `apps/playground/src/views/index.ts`. Registering it MUST require no edit to shell, router, or `/home` landing view sources, MUST introduce zero `vue` or `react` dependencies into `apps/playground/package.json`, and MUST appear automatically as a link on `/home`.

#### Scenario: The route resolves to the wafer die map view
- **GIVEN**: the playground with all views registered
- **WHEN**: the registry resolves `/wafer-die-map`
- **THEN**: it returns the wafer die map view's mount function

#### Scenario: The landing view lists `/wafer-die-map` automatically
- **GIVEN**: `/home` mounted with all registered views
- **WHEN**: its navigation links are enumerated
- **THEN**: one link targets `/wafer-die-map` with the label `"Wafer Die Map"` without any edit to the `/home` view source

### Requirement: The Spectral Heatmap View Registers at `/spectral-heatmap` Without Shell Edits
The spectral heatmap view (`playground-spectral-heatmap-view`) MUST be registered through the registry's registration function at the path `/spectral-heatmap` with the label `"Spectral Heatmap"`, a mount function, and an unmount function, from `apps/playground/src/views/spectral-heatmap/register.ts` imported additively by `apps/playground/src/views/index.ts`. Registering it MUST require no edit to shell, router, or `/home` landing view sources, MUST introduce zero `vue` or `react` dependencies into `apps/playground/package.json`, and MUST appear automatically as a link on `/home`.

#### Scenario: The route resolves to the spectral heatmap view
- **GIVEN**: the playground with all views registered
- **WHEN**: the registry resolves `/spectral-heatmap`
- **THEN**: it returns the spectral heatmap view's mount function

#### Scenario: The landing view lists `/spectral-heatmap` automatically
- **GIVEN**: `/home` mounted with all registered views
- **WHEN**: its navigation links are enumerated
- **THEN**: one link targets `/spectral-heatmap` with the label `"Spectral Heatmap"` without any edit to the `/home` view source

### Requirement: The Stress-Test Lab View Registers at `/stress-test-lab` Without Shell Edits
The stress-test lab view (`playground-stress-test-lab`) MUST be registered through the registry's registration function at the path `/stress-test-lab` with the label `"Stress-Test Lab"`, a mount function, and an unmount function, from `apps/playground/src/views/stress-test-lab/register.ts` imported additively by `apps/playground/src/views/index.ts`. Registering it MUST require no edit to shell, router, or `/home` landing view sources, MUST introduce zero `vue` or `react` dependencies into `apps/playground/package.json`, and MUST appear automatically as a link on `/home`.

#### Scenario: The route resolves to the stress-test lab view
- **GIVEN**: the playground with all views registered
- **WHEN**: the registry resolves `/stress-test-lab`
- **THEN**: it returns the stress-test lab view's mount function

#### Scenario: The landing view lists `/stress-test-lab` automatically
- **GIVEN**: `/home` mounted with all registered views
- **WHEN**: its navigation links are enumerated
- **THEN**: one link targets `/stress-test-lab` with the label `"Stress-Test Lab"` without any edit to the `/home` view source
