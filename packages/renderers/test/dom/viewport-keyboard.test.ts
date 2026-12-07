/** @vitest-environment happy-dom */
import {
  AXIS_SIDE_LEFT,
  Y_SCALE_KIND_LINEAR,
  Y_SCALE_KIND_LOG,
  createViewportTransform,
  type ViewportTransform,
  type YAxisRegistration,
} from "@nmdevs/trace-kit-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FigureRenderer, FigureRendererKind } from "../../src/figure-renderer.js";
import {
  createSpectrumEngineController,
  createViewportInteractionController,
  type SpectrumEngineController,
  type ViewportDomain,
  type ViewportInvalidationEvent,
  type ViewportMutationReason,
} from "../../src/controller/index.js";

interface ResizableSurface {
  width: number;
  height: number;
}

class DomStubRenderer implements FigureRenderer {
  readonly kind: FigureRendererKind;
  readonly #surfaces: readonly ResizableSurface[];
  readonly #yAxes: readonly YAxisRegistration[] | undefined;
  #disposed = false;
  #width = 800;
  #height = 400;
  #dpr = 1;
  #xMin = 0;
  #xMax = 100;
  #yMin = -50;
  #yMax = 50;
  #transform: ViewportTransform;
  renderCount = 0;

  constructor(
    kind: FigureRendererKind,
    surfaces: readonly ResizableSurface[],
    yAxes?: readonly YAxisRegistration[],
  ) {
    this.kind = kind;
    this.#surfaces = surfaces;
    this.#yAxes = yAxes;
    if (yAxes !== undefined && yAxes.length === 1 && yAxes[0] !== undefined) {
      this.#yMin = yAxes[0].domainMin;
      this.#yMax = yAxes[0].domainMax;
    }
    this.#transform = this.#computeTransform();
  }

  #computeTransform(): ViewportTransform {
    const singleAxis =
      this.#yAxes !== undefined && this.#yAxes.length === 1 ? this.#yAxes[0] : undefined;
    const yScaleKind = singleAxis !== undefined ? singleAxis.scaleKind : Y_SCALE_KIND_LINEAR;
    return createViewportTransform({
      cssWidth: this.#width,
      cssHeight: this.#height,
      dpr: this.#dpr,
      insetLeft: 80,
      insetRight: 20,
      insetTop: 20,
      insetBottom: 50,
      xDomainMin: this.#xMin,
      xDomainMax: this.#xMax,
      yDomainMin: this.#yMin,
      yDomainMax: this.#yMax,
      xOrigin: 0,
      yScaleKind,
    });
  }

  get disposed(): boolean {
    return this.#disposed;
  }

  get transform(): ViewportTransform {
    return this.#transform;
  }

  setData(): void {}
  setTraces(): void {}

  setDomain(xMin: number, xMax: number, yMin: number, yMax: number): void {
    if (this.#disposed) return;
    this.#xMin = xMin;
    this.#xMax = xMax;
    this.#yMin = yMin;
    this.#yMax = yMax;
    this.#transform = this.#computeTransform();
  }

  resize(width: number, height: number, dpr: number): void {
    if (this.#disposed) return;
    this.#width = width;
    this.#height = height;
    this.#dpr = dpr;
    const devW = Math.round(width * dpr);
    const devH = Math.round(height * dpr);
    for (let i = 0; i < this.#surfaces.length; i += 1) {
      const surface = this.#surfaces[i];
      if (surface !== undefined) {
        surface.width = devW;
        surface.height = devH;
      }
    }
    this.#transform = this.#computeTransform();
  }

  render(): void {
    if (this.#disposed) return;
    this.renderCount += 1;
  }

  clear(): void {}
  setDecimation(): void {}

  dispose(): void {
    this.#disposed = true;
  }
}

interface ManualRafQueue {
  readonly requestAnimationFrame: (cb: FrameRequestCallback) => number;
  readonly cancelAnimationFrame: (handle: number) => void;
  readonly flushAll: () => number;
}

function createManualRafQueue(): ManualRafQueue {
  let nextHandle = 1;
  const callbacks = new Map<number, FrameRequestCallback>();
  let now = 0;
  return {
    requestAnimationFrame(cb: FrameRequestCallback): number {
      const handle = nextHandle++;
      callbacks.set(handle, cb);
      return handle;
    },
    cancelAnimationFrame(handle: number): void {
      callbacks.delete(handle);
    },
    flushAll(): number {
      let ran = 0;
      while (callbacks.size > 0) {
        const snapshot = [...callbacks.entries()];
        callbacks.clear();
        for (const [, cb] of snapshot) {
          now += 16;
          cb(now);
          ran += 1;
        }
      }
      return ran;
    },
  };
}

interface ManualTimerQueue {
  readonly setTimeout: (cb: () => void, ms: number) => number;
  readonly clearTimeout: (handle: number) => void;
  readonly advanceBy: (ms: number) => void;
}

function createManualTimerQueue(): ManualTimerQueue {
  let currentMs = 0;
  let nextHandle = 1;
  const timers = new Map<number, { dueMs: number; cb: () => void }>();
  return {
    setTimeout(cb: () => void, ms: number): number {
      const handle = nextHandle++;
      timers.set(handle, { dueMs: currentMs + Math.max(0, ms), cb });
      return handle;
    },
    clearTimeout(handle: number): void {
      timers.delete(handle);
    },
    advanceBy(ms: number): void {
      const targetMs = currentMs + ms;
      while (true) {
        let nextId: number | null = null;
        let earliestDue = Infinity;
        for (const [id, entry] of timers.entries()) {
          if (entry.dueMs <= targetMs && entry.dueMs < earliestDue) {
            earliestDue = entry.dueMs;
            nextId = id;
          }
        }
        if (nextId === null) break;
        const entry = timers.get(nextId);
        timers.delete(nextId);
        currentMs = earliestDue;
        entry?.cb();
      }
      currentMs = targetMs;
    },
  };
}

function makeDomRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON() {
      return { x: left, y: top, left, top, width, height, right: left + width, bottom: top + height };
    },
  };
}

function dispatchKey(
  target: EventTarget,
  key: string,
  init: {
    shiftKey?: boolean;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
    bubbles?: boolean;
    cancelable?: boolean;
  } = {},
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: init.bubbles ?? true,
    cancelable: init.cancelable ?? true,
    shiftKey: init.shiftKey ?? false,
    ctrlKey: init.ctrlKey ?? false,
    metaKey: init.metaKey ?? false,
    altKey: init.altKey ?? false,
  });
  target.dispatchEvent(event);
  return event;
}

function dispatchPointer(
  target: EventTarget,
  type: string,
  init: {
    clientX?: number;
    clientY?: number;
    pointerId?: number;
    button?: number;
    shiftKey?: boolean;
  } = {},
): PointerEvent {
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
    pointerId: init.pointerId ?? 1,
    pointerType: "mouse",
    button: init.button ?? 0,
    shiftKey: init.shiftKey ?? false,
  });
  target.dispatchEvent(event);
  return event;
}

function dispatchWheel(
  target: EventTarget,
  init: { clientX?: number; clientY?: number; deltaY?: number } = {},
): WheelEvent {
  const clientX = init.clientX ?? 400;
  const clientY = init.clientY ?? 180;
  const event = new WheelEvent("wheel", {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    deltaX: 0,
    deltaY: init.deltaY ?? 0,
    deltaMode: 0,
  });
  if (typeof event.clientX !== "number") {
    Object.defineProperties(event, {
      clientX: { value: clientX, configurable: true },
      clientY: { value: clientY, configurable: true },
      shiftKey: { value: false, configurable: true },
      altKey: { value: false, configurable: true },
      ctrlKey: { value: false, configurable: true },
    });
  }
  target.dispatchEvent(event);
  return event;
}

function setupViewerHarness(options: {
  domain?: readonly [number, number, number, number];
  yAxes?: readonly YAxisRegistration[];
  mode?: "auto" | "canvas2d" | "webgl2";
} = {}): {
  viewerEl: HTMLDivElement;
  surfaceEl: HTMLDivElement;
  controller: SpectrumEngineController;
  raf: ManualRafQueue;
  timers: ManualTimerQueue;
} {
  const viewerEl = document.createElement("div");
  viewerEl.tabIndex = 0;
  const surfaceEl = document.createElement("div");
  surfaceEl.setAttribute("aria-hidden", "true");
  viewerEl.appendChild(surfaceEl);
  document.body.appendChild(viewerEl);

  const width = 800;
  const height = 400;
  surfaceEl.getBoundingClientRect = () => makeDomRect(0, 0, width, height);

  const raf = createManualRafQueue();
  const timers = createManualTimerQueue();

  const controller = createSpectrumEngineController({
    container: surfaceEl,
    mode: options.mode ?? "canvas2d",
    autoResize: false,
    initialWidth: width,
    initialHeight: height,
    initialDpr: 1,
    ...(options.yAxes !== undefined ? { yAxes: options.yAxes } : {}),
    requestAnimationFrame: raf.requestAnimationFrame,
    cancelAnimationFrame: raf.cancelAnimationFrame,
    createCanvas2DRenderer: (opts) => new DomStubRenderer("canvas2d", [opts.surface], opts.yAxes),
    createWebGL2Renderer: (opts) =>
      new DomStubRenderer(
        "webgl2",
        [opts.surfaces.underlay, opts.surfaces.plot, opts.surfaces.overlay],
        opts.yAxes,
      ),
  });

  if (options.domain !== undefined) {
    controller.setDomain(
      options.domain[0],
      options.domain[1],
      options.domain[2],
      options.domain[3],
    );
  } else if (options.yAxes === undefined) {
    controller.setDomain(0, 100, 0, 100);
  }

  return { viewerEl, surfaceEl, controller, raf, timers };
}

function countListeners(target: EventTarget): {
  readonly getAddCount: () => number;
  readonly getRemoveCount: () => number;
} {
  let addCount = 0;
  let removeCount = 0;
  const origAdd = target.addEventListener.bind(target);
  const origRemove = target.removeEventListener.bind(target);
  target.addEventListener = (
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    opts?: boolean | AddEventListenerOptions,
  ) => {
    addCount += 1;
    origAdd(type, listener, opts);
  };
  target.removeEventListener = (
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    opts?: boolean | EventListenerOptions,
  ) => {
    removeCount += 1;
    origRemove(type, listener, opts);
  };
  return {
    getAddCount: () => addCount,
    getRemoveCount: () => removeCount,
  };
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("ViewportInteractionController — keyboard-viewport-control & pointer-input-normalization", () => {
  it("routes keyboard navigation to custom keyboardTarget while surface stays aria-hidden", () => {
    const { viewerEl, surfaceEl, controller } = setupViewerHarness({ domain: [100, 200, -80, 20] });
    const surfaceKeySpy = vi.fn();
    surfaceEl.addEventListener("keydown", surfaceKeySpy);

    const interaction = createViewportInteractionController({
      controller,
      keyboardTarget: viewerEl,
    });

    const ev = dispatchKey(viewerEl, "ArrowRight");
    expect(ev.defaultPrevented).toBe(true);
    expect(surfaceKeySpy).not.toHaveBeenCalled();
    expect(controller.domain.xMin).toBeCloseTo(110, 9);
    expect(controller.domain.xMax).toBeCloseTo(210, 9);

    interaction.dispose();
    controller.dispose();
  });

  it("defaults keyboardTarget cleanly to controller.container when omitted and skips attachment when null", () => {
    const { surfaceEl, controller } = setupViewerHarness({ domain: [100, 200, -80, 20] });
    const interaction = createViewportInteractionController({ controller });

    const ev = dispatchKey(surfaceEl, "ArrowLeft");
    expect(ev.defaultPrevented).toBe(true);
    expect(controller.domain.xMin).toBeCloseTo(90, 9);
    expect(controller.domain.xMax).toBeCloseTo(190, 9);
    interaction.dispose();

    const nullInteraction = createViewportInteractionController({
      controller,
      keyboardTarget: null,
    });
    const evNull = dispatchKey(surfaceEl, "ArrowRight");
    expect(evNull.defaultPrevented).toBe(false);
    expect(controller.domain.xMin).toBeCloseTo(90, 9);

    nullInteraction.dispose();
    controller.dispose();
  });

  it("pans 10% on Arrow keys and 2% on Shift+Arrow keys along X and Y, respecting constraints and log-Y positivity", () => {
    const { viewerEl, controller } = setupViewerHarness({ domain: [100, 200, -80, 20] });
    const interaction = createViewportInteractionController({
      controller,
      keyboardTarget: viewerEl,
    });

    dispatchKey(viewerEl, "ArrowRight");
    expect(controller.domain.xMin).toBeCloseTo(110, 9);
    expect(controller.domain.xMax).toBeCloseTo(210, 9);

    dispatchKey(viewerEl, "ArrowLeft", { shiftKey: true });
    expect(controller.domain.xMin).toBeCloseTo(108, 9);
    expect(controller.domain.xMax).toBeCloseTo(208, 9);

    dispatchKey(viewerEl, "ArrowUp");
    expect(controller.domain.yMin).toBeCloseTo(-70, 9);
    expect(controller.domain.yMax).toBeCloseTo(30, 9);

    dispatchKey(viewerEl, "ArrowDown", { shiftKey: true });
    expect(controller.domain.yMin).toBeCloseTo(-72, 9);
    expect(controller.domain.yMax).toBeCloseTo(28, 9);

    interaction.dispose();
    controller.dispose();

    // Constraints clamping + log-Y positivity guard.
    const logHarness = setupViewerHarness({
      yAxes: [
        {
          id: "power",
          side: AXIS_SIDE_LEFT,
          scaleKind: Y_SCALE_KIND_LOG,
          domainMin: 1,
          domainMax: 100,
        },
      ],
    });
    logHarness.controller.setDomain(0, 100, 1, 100);
    const constrained = createViewportInteractionController({
      controller: logHarness.controller,
      keyboardTarget: logHarness.viewerEl,
      constraints: { bounds: { xMin: 0, xMax: 105 } },
    });

    // Pan right clamped at maxX = 105 (span 100 -> [5, 105]).
    dispatchKey(logHarness.viewerEl, "ArrowRight");
    expect(logHarness.controller.domain.xMin).toBeCloseTo(5, 9);
    expect(logHarness.controller.domain.xMax).toBeCloseTo(105, 9);

    // Log-Y pan down preserves strict positivity (yMin > 0) and decade ratio (yMax / yMin = 100).
    dispatchKey(logHarness.viewerEl, "ArrowDown");
    expect(logHarness.controller.domain.yMin).toBeGreaterThan(0);
    expect(logHarness.controller.domain.yMin).toBeLessThan(1);
    expect(logHarness.controller.domain.yMax / logHarness.controller.domain.yMin).toBeCloseTo(
      100,
      6,
    );

    constrained.dispose();
    logHarness.controller.dispose();
  });

  it("zooms in by 0.8x on '+'/'=' and zooms out by 1.25x on '-'/'_' anchored at viewport center", () => {
    const { viewerEl, controller } = setupViewerHarness({ domain: [0, 100, 0, 100] });
    const interaction = createViewportInteractionController({
      controller,
      keyboardTarget: viewerEl,
    });

    const plusEv = dispatchKey(viewerEl, "+");
    expect(plusEv.defaultPrevented).toBe(true);
    expect(controller.domain.xMin).toBeCloseTo(10, 9);
    expect(controller.domain.xMax).toBeCloseTo(90, 9);
    expect(controller.domain.yMin).toBeCloseTo(10, 9);
    expect(controller.domain.yMax).toBeCloseTo(90, 9);

    const minusEv = dispatchKey(viewerEl, "-");
    expect(minusEv.defaultPrevented).toBe(true);
    expect(controller.domain.xMin).toBeCloseTo(0, 9);
    expect(controller.domain.xMax).toBeCloseTo(100, 9);
    expect(controller.domain.yMin).toBeCloseTo(0, 9);
    expect(controller.domain.yMax).toBeCloseTo(100, 9);

    const eqEv = dispatchKey(viewerEl, "=");
    expect(eqEv.defaultPrevented).toBe(true);
    expect(controller.domain.xMin).toBeCloseTo(10, 9);
    expect(controller.domain.xMax).toBeCloseTo(90, 9);

    const underscoreEv = dispatchKey(viewerEl, "_", { shiftKey: true });
    expect(underscoreEv.defaultPrevented).toBe(true);
    expect(controller.domain.xMin).toBeCloseTo(0, 9);
    expect(controller.domain.xMax).toBeCloseTo(100, 9);

    interaction.dispose();
    controller.dispose();
  });

  it("restores homeDomain on 'Home' and '0' with reason 'reset', and cancels active gestures on 'Escape'", () => {
    const { viewerEl, surfaceEl, controller } = setupViewerHarness({
      domain: [1530, 1565, -80, 0],
    });
    const reasons: ViewportMutationReason[] = [];
    const interaction = createViewportInteractionController({
      controller,
      keyboardTarget: viewerEl,
      homeDomain: { xMin: 1530, xMax: 1565, yMin: -80, yMax: 0 },
      onDomainChange: (_domain, reason) => reasons.push(reason),
    });

    controller.setDomain(1545, 1555, -60, -10);
    const homeEv = dispatchKey(viewerEl, "Home");
    expect(homeEv.defaultPrevented).toBe(true);
    expect(controller.domain).toEqual({ xMin: 1530, xMax: 1565, yMin: -80, yMax: 0 });
    expect(reasons).toEqual(["reset"]);

    controller.setDomain(1545, 1555, -60, -10);
    const zeroEv = dispatchKey(viewerEl, "0");
    expect(zeroEv.defaultPrevented).toBe(true);
    expect(controller.domain).toEqual({ xMin: 1530, xMax: 1565, yMin: -80, yMax: 0 });
    expect(reasons).toEqual(["reset", "reset"]);

    // Escape when already idle leaves defaultPrevented === false.
    const idleEsc = dispatchKey(viewerEl, "Escape");
    expect(idleEsc.defaultPrevented).toBe(false);

    // Escape during active box-zoom cancels gesture and prevents default.
    dispatchPointer(surfaceEl, "pointerdown", { clientX: 200, clientY: 120, shiftKey: true });
    dispatchPointer(surfaceEl, "pointermove", { clientX: 360, clientY: 240, shiftKey: true });
    expect(interaction.state).toBe("box-active");
    expect(controller.gestureActive).toBe(true);

    const activeEsc = dispatchKey(viewerEl, "Escape");
    expect(activeEsc.defaultPrevented).toBe(true);
    expect(interaction.state).toBe("idle");
    expect(controller.gestureActive).toBe(false);

    // Escape during active pan gesture also cancels cleanly.
    dispatchPointer(surfaceEl, "pointerdown", { clientX: 300, clientY: 160 });
    expect(interaction.state).toBe("panning");
    const panEsc = dispatchKey(viewerEl, "Escape");
    expect(panEsc.defaultPrevented).toBe(true);
    expect(interaction.state).toBe("idle");
    expect(controller.gestureActive).toBe(false);

    interaction.dispose();
    controller.dispose();
  });

  it("emits reason 'keyboard' on onDomainChange and settled onInvalidate with strictly monotonic seq while preserving 'programmatic' and 'reset'", () => {
    const { viewerEl, controller } = setupViewerHarness({ domain: [0, 100, 0, 100] });
    const domainChanges: Array<{ domain: ViewportDomain; reason: ViewportMutationReason }> = [];
    const invalidations: ViewportInvalidationEvent[] = [];

    const interaction = createViewportInteractionController({
      controller,
      keyboardTarget: viewerEl,
      onDomainChange: (domain, reason) => domainChanges.push({ domain: { ...domain }, reason }),
      onInvalidate: (event) => invalidations.push(event),
    });

    dispatchKey(viewerEl, "ArrowRight");
    dispatchKey(viewerEl, "+");
    interaction.panByFraction(0.1, 0);
    interaction.zoomByFactor(0.9, 1);
    dispatchKey(viewerEl, "Home");

    expect(domainChanges.map((entry) => entry.reason)).toEqual([
      "keyboard",
      "keyboard",
      "programmatic",
      "programmatic",
      "reset",
    ]);
    expect(invalidations.map((entry) => entry.reason)).toEqual([
      "keyboard",
      "keyboard",
      "programmatic",
      "programmatic",
      "reset",
    ]);
    expect(invalidations.every((entry) => entry.phase === "settled")).toBe(true);
    for (let i = 1; i < invalidations.length; i += 1) {
      expect(invalidations[i]!.seq).toBeGreaterThan(invalidations[i - 1]!.seq);
    }

    interaction.dispose();
    controller.dispose();
  });

  it("enforces modifier guard for Ctrl/Meta/Alt shortcuts without mutating domain or calling preventDefault", () => {
    const { viewerEl, controller } = setupViewerHarness({ domain: [0, 100, 0, 100] });
    const onDomainChange = vi.fn();
    const interaction = createViewportInteractionController({
      controller,
      keyboardTarget: viewerEl,
      onDomainChange,
    });

    const events = [
      dispatchKey(viewerEl, "+", { ctrlKey: true }),
      dispatchKey(viewerEl, "-", { metaKey: true }),
      dispatchKey(viewerEl, "0", { ctrlKey: true }),
      dispatchKey(viewerEl, "ArrowLeft", { altKey: true }),
    ];

    for (const ev of events) {
      expect(ev.defaultPrevented).toBe(false);
    }
    expect(onDomainChange).not.toHaveBeenCalled();
    expect(controller.domain).toEqual({ xMin: 0, xMax: 100, yMin: 0, yMax: 100 });

    interaction.dispose();
    controller.dispose();
  });

  it("enforces interactive-descendant guard across native controls, contenteditable, and ARIA widget roles", () => {
    const { viewerEl, controller } = setupViewerHarness({ domain: [0, 100, 0, 100] });
    const onDomainChange = vi.fn();
    const interaction = createViewportInteractionController({
      controller,
      keyboardTarget: viewerEl,
      onDomainChange,
    });

    const overlay = document.createElement("div");
    viewerEl.appendChild(overlay);

    const input = document.createElement("input");
    input.type = "text";
    const textarea = document.createElement("textarea");
    const select = document.createElement("select");
    const button = document.createElement("button");
    const buttonSpan = document.createElement("span");
    button.appendChild(buttonSpan);
    const link = document.createElement("a");
    link.setAttribute("href", "#details");
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    details.appendChild(summary);
    const editableTrue = document.createElement("div");
    editableTrue.setAttribute("contenteditable", "true");
    const editableEmpty = document.createElement("div");
    editableEmpty.setAttribute("contenteditable", "");

    const ariaRoles = [
      "textbox",
      "combobox",
      "listbox",
      "slider",
      "spinbutton",
      "button",
      "menuitem",
      "tab",
      "checkbox",
      "radio",
      "switch",
    ] as const;
    const roleNodes = ariaRoles.map((role) => {
      const el = document.createElement("div");
      el.setAttribute("role", role);
      return el;
    });

    const interactiveTargets: HTMLElement[] = [
      input,
      textarea,
      select,
      button,
      buttonSpan,
      link,
      summary,
      details,
      editableTrue,
      editableEmpty,
      ...roleNodes,
    ];
    for (const node of interactiveTargets) {
      if (node.parentElement === null) {
        overlay.appendChild(node);
      }
    }

    const keys = ["ArrowLeft", "+", "0", "-"] as const;
    for (const target of interactiveTargets) {
      for (const key of keys) {
        const ev = dispatchKey(target, key, { bubbles: true });
        expect(ev.defaultPrevented, `${target.tagName}[role=${target.getAttribute("role")}] key=${key}`).toBe(false);
      }
    }
    expect(onDomainChange).not.toHaveBeenCalled();
    expect(controller.domain).toEqual({ xMin: 0, xMax: 100, yMin: 0, yMax: 100 });

    // Non-interactive descendant (plain span or <a> without href) bubbling to viewerEl still pans.
    const plainSpan = document.createElement("span");
    overlay.appendChild(plainSpan);
    const spanEv = dispatchKey(plainSpan, "ArrowRight", { bubbles: true });
    expect(spanEv.defaultPrevented).toBe(true);
    expect(controller.domain.xMin).toBeCloseTo(10, 9);

    interaction.dispose();
    controller.dispose();
  });

  it("applies selective preventDefault() so Tab, Enter, Space, and unbound letters pass through untouched", () => {
    const { viewerEl, controller } = setupViewerHarness({ domain: [0, 100, 0, 100] });
    const interaction = createViewportInteractionController({
      controller,
      keyboardTarget: viewerEl,
    });

    for (const key of ["Tab", "Enter", " ", "a"]) {
      const ev = dispatchKey(viewerEl, key);
      expect(ev.defaultPrevented, `key=${JSON.stringify(key)}`).toBe(false);
    }
    expect(controller.domain).toEqual({ xMin: 0, xMax: 100, yMin: 0, yMax: 100 });

    interaction.dispose();
    controller.dispose();
  });

  it("handles keyboard: false, setEnabled(false), engine swaps, decoupled document Escape, and idempotent balanced dispose", () => {
    const { viewerEl, surfaceEl, controller, raf, timers } = setupViewerHarness({
      domain: [0, 100, 0, 100],
      mode: "canvas2d",
    });

    // keyboard: false suppresses keyboard navigation without attaching or calling preventDefault.
    const viewerCountsDisabled = countListeners(viewerEl);
    const disabledKb = createViewportInteractionController({
      controller,
      keyboardTarget: viewerEl,
      keyboard: false,
    });
    expect(viewerCountsDisabled.getAddCount()).toBe(0);
    const evDisabled = dispatchKey(viewerEl, "ArrowRight");
    expect(evDisabled.defaultPrevented).toBe(false);
    expect(controller.domain.xMin).toBe(0);
    disabledKb.dispose();
    expect(viewerCountsDisabled.getRemoveCount()).toBe(0);

    // Active controller with separate surfaceEl and viewerEl listener tracking.
    const surfaceCounts = countListeners(surfaceEl);
    const viewerCounts = countListeners(viewerEl);

    const interaction = createViewportInteractionController({
      controller,
      keyboardTarget: viewerEl,
      requestAnimationFrame: raf.requestAnimationFrame,
      cancelAnimationFrame: raf.cancelAnimationFrame,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
    });
    expect(viewerCounts.getAddCount()).toBe(1);
    expect(surfaceCounts.getAddCount()).toBeGreaterThanOrEqual(7);

    // setEnabled(false) suppresses keyboard navigation without calling preventDefault.
    interaction.setEnabled(false);
    const suppressedEv = dispatchKey(viewerEl, "ArrowRight");
    expect(suppressedEv.defaultPrevented).toBe(false);
    expect(controller.domain.xMin).toBe(0);
    interaction.setEnabled(true);

    // Active-gesture document Escape listener remains decoupled from persistent keyboardTarget listener.
    dispatchPointer(surfaceEl, "pointerdown", { clientX: 300, clientY: 160 });
    expect(interaction.state).toBe("panning");
    dispatchKey(document, "Escape", { bubbles: true });
    expect(interaction.state).toBe("idle");
    expect(controller.gestureActive).toBe(false);

    // Engine swap: 1-canvas (canvas2d) -> 3-canvas (webgl2) without re-attaching.
    expect(controller.activeKind).toBe("canvas2d");
    expect(controller.canvases.length).toBe(1);
    controller.setMode("webgl2");
    controller.render();
    expect(controller.activeKind).toBe("webgl2");
    expect(controller.canvases.length).toBe(3);

    // Wheel zoom on container survives swap.
    const spanBeforeWheel = controller.domain.xMax - controller.domain.xMin;
    dispatchWheel(surfaceEl, { clientX: 400, clientY: 180, deltaY: -100 });
    expect(controller.domain.xMax - controller.domain.xMin).toBeLessThan(spanBeforeWheel);
    timers.advanceBy(120);
    expect(controller.gestureActive).toBe(false);

    // Pointer drag pan on container survives swap.
    const xMinBeforePan = controller.domain.xMin;
    dispatchPointer(surfaceEl, "pointerdown", { clientX: 400, clientY: 180 });
    dispatchPointer(surfaceEl, "pointermove", { clientX: 470, clientY: 180 });
    raf.flushAll();
    dispatchPointer(surfaceEl, "pointerup", { clientX: 470, clientY: 180 });
    expect(controller.domain.xMin).toBeLessThan(xMinBeforePan);

    // Keyboard pan on viewerEl survives swap.
    const xMinBeforeKey = controller.domain.xMin;
    const afterSwapKey = dispatchKey(viewerEl, "ArrowRight");
    expect(afterSwapKey.defaultPrevented).toBe(true);
    expect(controller.domain.xMin).toBeGreaterThan(xMinBeforeKey);

    // Dispose twice: balanced removals on both targets, idempotent second dispose.
    interaction.dispose();
    expect(interaction.disposed).toBe(true);
    expect(surfaceCounts.getRemoveCount()).toBe(surfaceCounts.getAddCount());
    expect(viewerCounts.getRemoveCount()).toBe(viewerCounts.getAddCount());

    const xMinAfterDispose = controller.domain.xMin;
    const postDisposeEv = dispatchKey(viewerEl, "ArrowRight");
    expect(postDisposeEv.defaultPrevented).toBe(false);
    expect(controller.domain.xMin).toBe(xMinAfterDispose);

    const surfaceRemovesAfterFirst = surfaceCounts.getRemoveCount();
    const viewerRemovesAfterFirst = viewerCounts.getRemoveCount();
    expect(() => interaction.dispose()).not.toThrow();
    expect(surfaceCounts.getRemoveCount()).toBe(surfaceRemovesAfterFirst);
    expect(viewerCounts.getRemoveCount()).toBe(viewerRemovesAfterFirst);

    controller.dispose();
  });
});
