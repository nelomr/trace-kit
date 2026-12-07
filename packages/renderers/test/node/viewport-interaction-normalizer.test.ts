/** @vitest-environment node */
import {
  AXIS_MASK_NONE,
  AXIS_MASK_X,
  AXIS_MASK_XY,
  AXIS_MASK_Y,
  createViewportTransform,
} from "@nmdevs/trace-kit-core";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_KEYBOARD_FINE_PAN_FRACTION,
  DEFAULT_KEYBOARD_PAN_FRACTION,
  DEFAULT_KEYBOARD_ZOOM_IN_FACTOR,
  DEFAULT_KEYBOARD_ZOOM_OUT_FACTOR,
  DEFAULT_MIN_BOX_SIZE_CSS,
  DEFAULT_SETTLE_DEBOUNCE_MS,
  DEFAULT_WHEEL_LINE_HEIGHT_PX,
  DEFAULT_WHEEL_PAGE_FALLBACK_PX,
  DEFAULT_WHEEL_SENSITIVITY,
  MAX_WHEEL_DELTA_PX,
  classifyPointerRegion,
  isInteractiveKeyboardTarget,
  normalizeWheelDeltaPx,
  resolveKeyboardViewportAction,
  resolveWheelAxisMask,
} from "../../src/controller/input-normalizer.js";

describe("input-normalizer (pure DOM-free Node execution)", () => {
  it("runs cleanly with zero DOM globals and exposes exact default constants", () => {
    expect(typeof document).toBe("undefined");
    expect(typeof window).toBe("undefined");
    expect(DEFAULT_WHEEL_LINE_HEIGHT_PX).toBe(32);
    expect(DEFAULT_WHEEL_PAGE_FALLBACK_PX).toBe(800);
    expect(MAX_WHEEL_DELTA_PX).toBe(400);
    expect(DEFAULT_WHEEL_SENSITIVITY).toBe(0.001);
    expect(DEFAULT_MIN_BOX_SIZE_CSS).toBe(4);
    expect(DEFAULT_SETTLE_DEBOUNCE_MS).toBe(120);
    expect(DEFAULT_KEYBOARD_PAN_FRACTION).toBe(0.1);
    expect(DEFAULT_KEYBOARD_FINE_PAN_FRACTION).toBe(0.02);
    expect(DEFAULT_KEYBOARD_ZOOM_IN_FACTOR).toBe(0.8);
    expect(DEFAULT_KEYBOARD_ZOOM_OUT_FACTOR).toBe(1.25);
  });

  describe("classifyPointerRegion", () => {
    const transform = createViewportTransform({
      cssWidth: 800,
      cssHeight: 400,
      dpr: 1,
      insetLeft: 80,
      insetTop: 20,
      insetRight: 20,
      insetBottom: 50,
      xDomainMin: 0,
      xDomainMax: 100,
      yDomainMin: 0,
      yDomainMax: 50,
      xOrigin: 0,
    });

    it("classifies interior, x-gutter, y-gutter, and outside coordinates unambiguously", () => {
      expect(transform.deviceWidth).toBe(800);
      expect(transform.deviceHeight).toBe(400);
      expect(transform.plotLeft).toBe(80);
      expect(transform.plotTop).toBe(20);
      expect(transform.plotWidth).toBe(700);
      expect(transform.plotHeight).toBe(330);

      expect(classifyPointerRegion(transform, 400, 180)).toBe("plot");
      expect(classifyPointerRegion(transform, 400, 370)).toBe("x-gutter");
      expect(classifyPointerRegion(transform, 40, 180)).toBe("y-gutter");
      expect(classifyPointerRegion(transform, 40, 370)).toBe("outside");
      expect(classifyPointerRegion(transform, 790, 180)).toBe("outside");
    });

    it("handles boundary edges accurately", () => {
      // Plot boundary edges are inclusive.
      expect(classifyPointerRegion(transform, 80, 20)).toBe("plot");
      expect(classifyPointerRegion(transform, 780, 350)).toBe("plot");
      expect(classifyPointerRegion(transform, 80, 350)).toBe("plot");
      expect(classifyPointerRegion(transform, 780, 20)).toBe("plot");

      // Just outside plot into x-gutter and y-gutter.
      expect(classifyPointerRegion(transform, 80, 350.001)).toBe("x-gutter");
      expect(classifyPointerRegion(transform, 780, 400)).toBe("x-gutter");
      expect(classifyPointerRegion(transform, 0, 20)).toBe("y-gutter");
      expect(classifyPointerRegion(transform, 79.999, 350)).toBe("y-gutter");

      // Outside margins and out-of-bounds.
      expect(classifyPointerRegion(transform, -0.001, 180)).toBe("outside");
      expect(classifyPointerRegion(transform, 400, 19.999)).toBe("outside");
      expect(classifyPointerRegion(transform, 400, 400.001)).toBe("outside");
      expect(classifyPointerRegion(transform, 780.001, 370)).toBe("outside");
      expect(classifyPointerRegion(transform, 40, 19.999)).toBe("outside");
    });

    it("returns outside for non-finite coordinates", () => {
      expect(classifyPointerRegion(transform, Number.NaN, 180)).toBe("outside");
      expect(classifyPointerRegion(transform, 400, Number.NaN)).toBe("outside");
      expect(classifyPointerRegion(transform, Number.POSITIVE_INFINITY, 180)).toBe("outside");
      expect(classifyPointerRegion(transform, 400, Number.NEGATIVE_INFINITY)).toBe("outside");
    });
  });

  describe("normalizeWheelDeltaPx", () => {
    it("normalizes PIXEL, LINE, and PAGE delta modes and clamps spikes to ±MAX_WHEEL_DELTA_PX", () => {
      expect(normalizeWheelDeltaPx(0, -120, 0, false, 500)).toBe(-120);
      expect(normalizeWheelDeltaPx(0, 3, 1, false, 500)).toBe(96);
      expect(normalizeWheelDeltaPx(0, 1, 2, false, 500)).toBe(400);
      expect(normalizeWheelDeltaPx(0, 0.25, 2, false, 500)).toBe(125);
      expect(normalizeWheelDeltaPx(0, -900, 0, false, 500)).toBe(-400);
      expect(normalizeWheelDeltaPx(0, 900, 0, false, 500)).toBe(400);
    });

    it("falls back to DEFAULT_WHEEL_PAGE_FALLBACK_PX when pageHeightCss is invalid", () => {
      expect(normalizeWheelDeltaPx(0, 0.25, 2, false, 0)).toBe(200);
      expect(normalizeWheelDeltaPx(0, 0.25, 2, false, -100)).toBe(200);
      expect(normalizeWheelDeltaPx(0, 0.25, 2, false, Number.NaN)).toBe(200);
      expect(normalizeWheelDeltaPx(0, 1, 2, false, 0)).toBe(400);
    });

    it("preserves macOS Shift + Wheel dominant-axis deltaX remap", () => {
      expect(normalizeWheelDeltaPx(-120, 0, 0, true, 400)).toBe(-120);
      expect(normalizeWheelDeltaPx(120, 0, 0, true, 400)).toBe(120);
      expect(normalizeWheelDeltaPx(40, -120, 0, true, 400)).toBe(-120);
      expect(normalizeWheelDeltaPx(-120, 40, 0, true, 400)).toBe(-120);
      // Without shiftKey, deltaX is ignored and deltaY is read.
      expect(normalizeWheelDeltaPx(-120, 0, 0, false, 400)).toBe(0);
    });

    it("returns 0 for zero or non-finite inputs", () => {
      expect(normalizeWheelDeltaPx(0, 0, 0, false, 500)).toBe(0);
      expect(normalizeWheelDeltaPx(0, Number.NaN, 0, false, 500)).toBe(0);
      expect(normalizeWheelDeltaPx(0, Number.POSITIVE_INFINITY, 0, false, 500)).toBe(0);
      expect(normalizeWheelDeltaPx(Number.NEGATIVE_INFINITY, 0, 0, true, 500)).toBe(0);
    });
  });

  describe("resolveWheelAxisMask", () => {
    it("resolves plot, modifier, gutter, and outside masks when gutterInteraction is enabled", () => {
      expect(resolveWheelAxisMask("plot", "xy", true, false, false)).toBe(AXIS_MASK_XY);
      expect(resolveWheelAxisMask("plot", "xy", true, true, false)).toBe(AXIS_MASK_X);
      expect(resolveWheelAxisMask("plot", "xy", true, false, true)).toBe(AXIS_MASK_Y);
      expect(resolveWheelAxisMask("plot", "xy", true, true, true)).toBe(AXIS_MASK_XY);
      expect(resolveWheelAxisMask("x-gutter", "xy", true, false, false)).toBe(AXIS_MASK_X);
      expect(resolveWheelAxisMask("y-gutter", "xy", true, false, false)).toBe(AXIS_MASK_Y);
      expect(resolveWheelAxisMask("outside", "xy", true, false, false)).toBe(AXIS_MASK_NONE);
      expect(resolveWheelAxisMask("outside", "xy", true, true, false)).toBe(AXIS_MASK_NONE);
    });

    it("returns AXIS_MASK_NONE in gutters when gutterInteraction is false", () => {
      expect(resolveWheelAxisMask("x-gutter", "xy", false, false, false)).toBe(AXIS_MASK_NONE);
      expect(resolveWheelAxisMask("y-gutter", "xy", false, false, false)).toBe(AXIS_MASK_NONE);
      expect(resolveWheelAxisMask("plot", "xy", false, false, false)).toBe(AXIS_MASK_XY);
    });

    it("respects wheelAxis defaults 'x' and 'y' inside plot", () => {
      expect(resolveWheelAxisMask("plot", "x", true, false, false)).toBe(AXIS_MASK_X);
      expect(resolveWheelAxisMask("plot", "y", true, false, false)).toBe(AXIS_MASK_Y);
      // Modifiers still override wheelAxis inside plot.
      expect(resolveWheelAxisMask("plot", "x", true, false, true)).toBe(AXIS_MASK_Y);
      expect(resolveWheelAxisMask("plot", "y", true, true, false)).toBe(AXIS_MASK_X);
    });
  });

  describe("resolveKeyboardViewportAction", () => {
    it("maps Arrow*, Shift+Arrow*, +/-/=/_, Home/0, Escape, and returns null for unbound keys", () => {
      const resolve = (key: string, shift = false) =>
        resolveKeyboardViewportAction(key, shift, 0.1, 0.02, 0.8, 1.25);

      expect(resolve("ArrowLeft", false)).toEqual({ kind: "pan", fractionX: -0.1, fractionY: 0 });
      expect(resolve("ArrowRight", false)).toEqual({ kind: "pan", fractionX: 0.1, fractionY: 0 });
      expect(resolve("ArrowUp", false)).toEqual({ kind: "pan", fractionX: 0, fractionY: 0.1 });
      expect(resolve("ArrowDown", false)).toEqual({ kind: "pan", fractionX: 0, fractionY: -0.1 });

      expect(resolve("ArrowLeft", true)).toEqual({ kind: "pan", fractionX: -0.02, fractionY: 0 });
      expect(resolve("ArrowRight", true)).toEqual({ kind: "pan", fractionX: 0.02, fractionY: 0 });
      expect(resolve("ArrowUp", true)).toEqual({ kind: "pan", fractionX: 0, fractionY: 0.02 });
      expect(resolve("ArrowDown", true)).toEqual({ kind: "pan", fractionX: 0, fractionY: -0.02 });

      expect(resolve("+")).toEqual({ kind: "zoom", factorX: 0.8, factorY: 0.8 });
      expect(resolve("=")).toEqual({ kind: "zoom", factorX: 0.8, factorY: 0.8 });
      expect(resolve("-")).toEqual({ kind: "zoom", factorX: 1.25, factorY: 1.25 });
      expect(resolve("_", true)).toEqual({ kind: "zoom", factorX: 1.25, factorY: 1.25 });

      expect(resolve("Home")).toEqual({ kind: "reset" });
      expect(resolve("0")).toEqual({ kind: "reset" });
      expect(resolve("Escape")).toEqual({ kind: "cancel" });

      expect(resolve("Tab")).toBeNull();
      expect(resolve("Enter")).toBeNull();
      expect(resolve(" ")).toBeNull();
      expect(resolve("a")).toBeNull();
    });
  });

  describe("isInteractiveKeyboardTarget", () => {
    function mockElement(
      tagName: string,
      attrs: Record<string, string> = {},
      parentElement: EventTarget | null = null,
      isContentEditable = false,
    ): EventTarget {
      const target = new EventTarget();
      Object.assign(target, {
        tagName,
        parentElement,
        isContentEditable,
        hasAttribute: (name: string) => Object.prototype.hasOwnProperty.call(attrs, name),
        getAttribute: (name: string) => attrs[name] ?? null,
      });
      return target;
    }

    it("detects interactive tags, a[href], contenteditable, ARIA roles, and stops at boundary in plain Node", () => {
      const boundary = mockElement("DIV", { role: "region" });
      const plainChild = mockElement("SPAN", {}, boundary);
      const plainAnchor = mockElement("A", {}, boundary);
      const hrefAnchor = mockElement("A", { href: "#x" }, boundary);
      const input = mockElement("INPUT", {}, boundary);
      const nestedInsideButton = mockElement("SPAN", {}, mockElement("BUTTON", {}, boundary));
      const editableFalse = mockElement("DIV", { contenteditable: "false" }, boundary, false);
      const editableTrue = mockElement("DIV", { contenteditable: "true" }, boundary, false);
      const sliderRole = mockElement("DIV", { role: "slider" }, boundary);

      expect(isInteractiveKeyboardTarget(null, boundary)).toBe(false);
      expect(isInteractiveKeyboardTarget(boundary, boundary)).toBe(false);
      expect(isInteractiveKeyboardTarget(plainChild, boundary)).toBe(false);
      expect(isInteractiveKeyboardTarget(plainAnchor, boundary)).toBe(false);
      expect(isInteractiveKeyboardTarget(editableFalse, boundary)).toBe(false);

      expect(isInteractiveKeyboardTarget(hrefAnchor, boundary)).toBe(true);
      expect(isInteractiveKeyboardTarget(input, boundary)).toBe(true);
      expect(isInteractiveKeyboardTarget(nestedInsideButton, boundary)).toBe(true);
      expect(isInteractiveKeyboardTarget(editableTrue, boundary)).toBe(true);
      expect(isInteractiveKeyboardTarget(sliderRole, boundary)).toBe(true);
    });
  });
});
