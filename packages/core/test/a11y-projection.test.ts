import { describe, expect, it, vi } from "vitest";
import {
  AXIS_SIDE_LEFT,
  DEFAULT_A11Y_MAX_ROWS,
  MAX_A11Y_ROWS,
  MIN_A11Y_ROWS,
  Y_SCALE_KIND_LINEAR,
  commitPayloadRevision,
  createSpectrumDataPayload,
  createTraceCollection,
  formatA11yDomainSummary,
  formatA11yNumber,
  projectA11yTable,
  type A11yDomainWindow,
  type A11yLiveStatus,
  type A11yTableProjection,
  type A11yTableRow,
  type SpectrumDataPayload,
  type YAxisRegistration,
} from "../src/index.js";

function populatePayload(
  capacity: number,
  xOrigin: number,
  xUnit: string,
  yUnit: string,
  fill: (x: Float32Array, y: Float32Array) => number,
): SpectrumDataPayload {
  const payload = createSpectrumDataPayload({ capacity, xOrigin, xUnit, yUnit });
  const count = fill(payload.x, payload.y);
  commitPayloadRevision(payload, count);
  return payload;
}

describe("a11y-tabular-projection", () => {
  describe("plain Node execution, immutability, and freezing", () => {
    it("runs cleanly in plain Node with no DOM globals, freezes outputs, and does not mutate inputs", () => {
      expect(typeof window).toBe("undefined");
      expect(typeof document).toBe("undefined");

      const payload = populatePayload(16, 1549, "nm", "dBm", (x, y) => {
        for (let i = 0; i < 16; i += 1) {
          x[i] = i * 0.1;
          y[i] = -20 - i * 0.5;
        }
        return 16;
      });
      const xBefore = Float32Array.from(payload.x);
      const yBefore = Float32Array.from(payload.y);
      const revisionBefore = payload.revision;
      const sampleCountBefore = payload.sampleCount;

      const domain: A11yDomainWindow = { xMin: 1549, xMax: 1551 };
      const domainSnapshot = { ...domain };

      const projection: A11yTableProjection = projectA11yTable(payload, domain);
      const liveSummary = formatA11yDomainSummary(projection);

      expect(typeof liveSummary).toBe("string");
      expect(liveSummary.length).toBeGreaterThan(0);

      // Inputs remain strictly unmutated.
      expect(payload.x).toEqual(xBefore);
      expect(payload.y).toEqual(yBefore);
      expect(payload.revision).toBe(revisionBefore);
      expect(payload.sampleCount).toBe(sampleCountBefore);
      expect(domain).toEqual(domainSnapshot);

      // Returned data structures are deeply frozen.
      expect(Object.isFrozen(projection)).toBe(true);
      expect(Object.isFrozen(projection.columns)).toBe(true);
      expect(Object.isFrozen(projection.rows)).toBe(true);
      expect(Object.isFrozen(projection.summary)).toBe(true);
      expect(Object.isFrozen(projection.summary.traces)).toBe(true);
      for (const row of projection.rows) {
        expect(Object.isFrozen(row)).toBe(true);
      }
      for (const traceSummary of projection.summary.traces) {
        expect(Object.isFrozen(traceSummary)).toBe(true);
      }
    });
  });

  describe("authoritative O(log N) window resolution with f64 xOrigin precision", () => {
    it("filters a sub-nanometer 1550.0 + [0, 0.002] nm window accurately in f64", () => {
      const sampleCount = 120_000;
      const spanNm = 0.002;
      const payload = populatePayload(sampleCount, 1550.0, "nm", "dBm", (x, y) => {
        for (let i = 0; i < sampleCount; i += 1) {
          const offset = (i / (sampleCount - 1)) * spanNm;
          x[i] = offset;
          const dist = Math.abs(offset - 0.0001);
          y[i] = dist < 0.000002 ? -52.4 : -15.0;
        }
        return sampleCount;
      });

      const xMin = 1550.00005;
      const xMax = 1550.00015;
      const projection = projectA11yTable(payload, { xMin, xMax }, { maxRows: 32 });

      // Count authoritative in-window samples in f64 to verify exact match.
      let expectedVisible = 0;
      for (let i = 0; i < sampleCount; i += 1) {
        const absX = payload.xOrigin + (payload.x[i] as number);
        if (absX >= xMin && absX <= xMax) {
          expectedVisible += 1;
        }
      }

      expect(expectedVisible).toBeGreaterThan(0);
      expect(expectedVisible).toBeLessThan(sampleCount);
      expect(projection.summary.totalVisibleSamples).toBe(expectedVisible);
      expect(projection.rows.length).toBeGreaterThan(0);
      expect(projection.rows.length).toBeLessThanOrEqual(32);

      for (const row of projection.rows) {
        expect(row.x).toBeGreaterThanOrEqual(xMin);
        expect(row.x).toBeLessThanOrEqual(xMax);
      }
    });
  });

  describe("single-pass point-pair envelope bucketing", () => {
    it("preserves a narrow 4.0 pm pi-FBG notch (-52.4 dBm at 1550.000100 nm) across 120,000 samples in 32 rows", () => {
      const sampleCount = 120_000;
      const xOrigin = 1550.0;
      // Span 1549.5 to 1550.5 nm as offsets [-0.5, +0.5] from xOrigin = 1550.0.
      const notchOffset = 0.0001; // 1550.000100 nm
      const notchHalfWidth = 0.002; // 4.0 pm total width = 0.004 nm
      let exactNotchIdx = -1;

      const payload = populatePayload(sampleCount, xOrigin, "nm", "dBm", (x, y) => {
        for (let i = 0; i < sampleCount; i += 1) {
          const offset = -0.5 + (i / (sampleCount - 1)) * 1.0;
          x[i] = offset;
          const dist = Math.abs(offset - notchOffset);
          if (dist < notchHalfWidth) {
            const norm = dist / notchHalfWidth;
            y[i] = -15.0 - 37.4 * (1 - norm);
          } else {
            y[i] = -15.0;
          }
        }
        // Pin the exact notch center sample to -52.4 dBm at 1550.000100 nm.
        exactNotchIdx = Math.round(((notchOffset + 0.5) / 1.0) * (sampleCount - 1));
        x[exactNotchIdx] = notchOffset;
        y[exactNotchIdx] = -52.4;
        return sampleCount;
      });

      const projection = projectA11yTable(
        payload,
        { xMin: 1549.5, xMax: 1550.5 },
        { maxRows: 32 },
      );

      expect(projection.maxRows).toBe(32);
      expect(projection.truncated).toBe(true);
      expect(projection.rows.length).toBeLessThanOrEqual(32);
      expect(projection.rows.length).toBeGreaterThan(0);

      // Non-decreasing X order across all emitted rows.
      for (let i = 1; i < projection.rows.length; i += 1) {
        expect(projection.rows[i]!.x).toBeGreaterThanOrEqual(projection.rows[i - 1]!.x);
      }

      // Notch minimum (-52.4 dBm at 1550.000100 nm) must be preserved in an emitted row.
      const notchRow = projection.rows.find(
        (row) => row.y !== null && Math.abs(row.y - Math.fround(-52.4)) < 1e-4,
      );
      expect(notchRow).toBeDefined();
      expect(notchRow!.kind).toBe("min");
      expect(notchRow!.sampleIndex).toBe(exactNotchIdx);
      expect(notchRow!.x).toBeCloseTo(1550.0001, 6);
      expect(notchRow!.isGap).toBe(false);
      expect(notchRow!.hasGap).toBe(false);
      expect(notchRow!.gapCount).toBe(0);

      expect(projection.summary.yMin).toBeCloseTo(-52.4, 4);
      expect(projection.summary.minX).toBeCloseTo(1550.0001, 6);
    });

    it("retains finite peak and trough across a partial NaN gap inside a bucket with explicit gap metadata", () => {
      const sampleCount = 1_000;
      const payload = populatePayload(sampleCount, 0, "nm", "dBm", (x, y) => {
        for (let i = 0; i < sampleCount; i += 1) {
          x[i] = i;
          y[i] = -30.0;
        }
        // With maxRows = 16 -> bucketCount = 8 -> bucket 2 covers [250, 375).
        y[270] = -3.2; // sharp peak (earlier in bucket)
        y[310] = -61.8; // deep trough (later in bucket)
        // 5 interspersed NaN gaps inside the exact same bucket [250, 375).
        y[260] = Number.NaN;
        y[280] = Number.NaN;
        y[295] = Number.NaN;
        y[330] = Number.NaN;
        y[350] = Number.NaN;
        return sampleCount;
      });

      const projection = projectA11yTable(
        payload,
        { xMin: 0, xMax: 999 },
        { maxRows: 16 },
      );

      expect(projection.rows.length).toBeLessThanOrEqual(16);
      expect(projection.summary.totalGapSamples).toBe(5);
      expect(projection.summary.totalFiniteSamples).toBe(995);

      const peakRow = projection.rows.find(
        (row) => row.y !== null && Math.abs(row.y - Math.fround(-3.2)) < 1e-4,
      );
      const troughRow = projection.rows.find(
        (row) => row.y !== null && Math.abs(row.y - Math.fround(-61.8)) < 1e-4,
      );
      expect(peakRow).toBeDefined();
      expect(troughRow).toBeDefined();

      // Monotone source-index / X order: peak at 270 comes before trough at 310.
      const peakPos = projection.rows.indexOf(peakRow!);
      const troughPos = projection.rows.indexOf(troughRow!);
      expect(peakPos).toBeLessThan(troughPos);

      for (const row of [peakRow!, troughRow!]) {
        expect(row.isGap).toBe(false);
        expect(row.hasGap).toBe(true);
        expect(row.gapCount).toBe(5);
        expect(row.note).toMatch(/5\s+gap/i);
        expect(row.yText).not.toMatch(/NaN|Infinity/i);
      }

      // Caption should also report the 5 gaps.
      expect(projection.caption).toMatch(/5\s+gap/i);
    });

    it("emits explicit gap rows for all-NaN buckets and never outputs NaN or Infinity text", () => {
      const sampleCount = 1_000;
      const payload = populatePayload(sampleCount, 0, "nm", "dBm", (x, y) => {
        for (let i = 0; i < sampleCount; i += 1) {
          x[i] = i;
          y[i] = i >= 400 && i < 600 ? Number.NaN : -25.0;
        }
        return sampleCount;
      });

      const projection = projectA11yTable(
        payload,
        { xMin: 0, xMax: 999 },
        { maxRows: 20 },
      );

      const gapRows = projection.rows.filter((row) => row.isGap);
      expect(gapRows.length).toBeGreaterThan(0);

      for (const gapRow of gapRows) {
        expect(gapRow.kind).toBe("gap");
        expect(gapRow.isGap).toBe(true);
        expect(gapRow.hasGap).toBe(true);
        expect(gapRow.y).toBeNull();
        expect(gapRow.gapCount).toBeGreaterThan(0);
        expect(gapRow.yText).toBe("Gap");
        expect(gapRow.yText).not.toMatch(/NaN|Infinity/i);
        expect(gapRow.note).toMatch(/missing/i);
      }

      // No row anywhere in the projection may ever emit "NaN" or "Infinity".
      for (const row of projection.rows) {
        expect(row.xText).not.toMatch(/NaN|Infinity/i);
        expect(row.yText).not.toMatch(/NaN|Infinity/i);
      }
      expect(projection.summary.totalGapSamples).toBe(200);
    });

    it("passes through exact samples in monotone X order when visibleSamples <= budget", () => {
      const payload = populatePayload(6, 1550, "nm", "dBm", (x, y) => {
        x[0] = 0.0;
        y[0] = -10.5;
        x[1] = 0.1;
        y[1] = -20.25;
        x[2] = 0.2;
        y[2] = Number.NaN;
        x[3] = 0.3;
        y[3] = Number.NaN;
        x[4] = 0.4;
        y[4] = Number.POSITIVE_INFINITY;
        x[5] = 0.5;
        y[5] = -12.0;
        return 6;
      });

      const projection = projectA11yTable(
        payload,
        { xMin: 1550, xMax: 1551 },
        { maxRows: 32 },
      );

      expect(projection.truncated).toBe(false);
      expect(projection.summary.totalVisibleSamples).toBe(6);
      expect(projection.summary.totalFiniteSamples).toBe(3);
      expect(projection.summary.totalGapSamples).toBe(3);

      // Rows must stay in monotone X order and preserve finite samples + gap row(s).
      for (let i = 1; i < projection.rows.length; i += 1) {
        expect(projection.rows[i]!.x).toBeGreaterThanOrEqual(projection.rows[i - 1]!.x);
      }

      const finiteRows = projection.rows.filter((r) => !r.isGap);
      const gapRows = projection.rows.filter((r) => r.isGap);
      expect(finiteRows.map((r) => r.sampleIndex)).toEqual([0, 1, 5]);
      expect(finiteRows.every((r) => r.kind === "sample" && r.y !== null)).toBe(true);
      expect(gapRows.length).toBeGreaterThanOrEqual(1);
      expect(gapRows.every((r) => r.y === null && r.yText === "Gap" && r.hasGap)).toBe(true);
      expect(gapRows.reduce((sum, r) => sum + r.gapCount, 0)).toBe(3);
    });
  });

  describe("multi-trace TraceCollection projection", () => {
    const linearLeftAxis: YAxisRegistration = {
      id: "y-primary",
      side: AXIS_SIDE_LEFT,
      scaleKind: Y_SCALE_KIND_LINEAR,
      domainMin: -80,
      domainMax: 0,
    };

    it("includes a leading Trace column and preserves per-entry traceId, xOrigin, and homogeneous units", () => {
      const refPayload = populatePayload(100, 1530, "nm", "dBm", (x, y) => {
        for (let i = 0; i < 100; i += 1) {
          x[i] = i * 0.02;
          y[i] = -30 + Math.sin(i * 0.2) * 10;
        }
        return 100;
      });
      const livePayload = populatePayload(100, 1530.5, "nm", "dBm", (x, y) => {
        for (let i = 0; i < 100; i += 1) {
          x[i] = i * 0.02;
          y[i] = -25 + Math.cos(i * 0.2) * 8;
        }
        return 100;
      });

      const collection = createTraceCollection(
        [
          { id: "ref-ch", payload: refPayload, yAxisId: "y-primary", style: {} },
          { id: "live-ch", payload: livePayload, yAxisId: "y-primary", style: {} },
        ],
        [linearLeftAxis],
        1530,
        1532,
      );

      const projection = projectA11yTable(collection, { xMin: 1530, xMax: 1532 }, { maxRows: 32 });

      expect(projection.hasTraceColumn).toBe(true);
      expect(projection.columns).toEqual(["Trace", "X (nm)", "Y (dBm)"]);
      expect(projection.summary.traceCount).toBe(2);
      expect(projection.summary.heterogeneousYUnits).toBe(false);
      expect(projection.summary.xUnit).toBe("nm");
      expect(projection.summary.yUnit).toBe("dBm");
      expect(projection.rows.length).toBeLessThanOrEqual(32);

      const refRows = projection.rows.filter((r) => r.traceId === "ref-ch");
      const liveRows = projection.rows.filter((r) => r.traceId === "live-ch");
      expect(refRows.length).toBeGreaterThan(0);
      expect(liveRows.length).toBeGreaterThan(0);

      // `ref-ch` starts at xOrigin = 1530, while `live-ch` starts at xOrigin = 1530.5.
      expect(refRows[0]!.x).toBeCloseTo(1530.0, 5);
      expect(liveRows[0]!.x).toBeGreaterThanOrEqual(1530.5);
      expect(projection.caption).toMatch(/2 traces/i);
    });

    it("handles heterogeneous Y units across TraceCollection entries without mixing headers", () => {
      const dbmPayload = populatePayload(10, 1550, "nm", "dBm", (x, y) => {
        for (let i = 0; i < 10; i += 1) {
          x[i] = i * 0.1;
          y[i] = -20 - i;
        }
        return 10;
      });
      const mwPayload = populatePayload(10, 1550, "nm", "mW", (x, y) => {
        for (let i = 0; i < 10; i += 1) {
          x[i] = i * 0.1;
          y[i] = 0.001 * (i + 1);
        }
        return 10;
      });
      const mwAxis: YAxisRegistration = {
        id: "y-mw",
        side: AXIS_SIDE_LEFT,
        scaleKind: Y_SCALE_KIND_LINEAR,
        domainMin: 0,
        domainMax: 10,
      };
      const collection = createTraceCollection(
        [
          { id: "trace-dbm", payload: dbmPayload, yAxisId: "y-primary", style: {} },
          { id: "trace-mw", payload: mwPayload, yAxisId: "y-mw", style: {} },
        ],
        [linearLeftAxis, mwAxis],
        1550,
        1551,
      );

      const projection = projectA11yTable(collection, { xMin: 1550, xMax: 1551 });

      expect(projection.hasTraceColumn).toBe(true);
      expect(projection.summary.heterogeneousYUnits).toBe(true);
      expect(projection.columns).toEqual(["Trace", "X (nm)", "Y"]);

      const dbmRow = projection.rows.find((r) => r.traceId === "trace-dbm");
      const mwRow = projection.rows.find((r) => r.traceId === "trace-mw");
      expect(dbmRow?.yUnit).toBe("dBm");
      expect(mwRow?.yUnit).toBe("mW");
      expect(mwRow?.yText).toBe("0.001");
    });
  });

  describe("bounded maxRows normalization and enforcement", () => {
    it("exports canonical bounds constants and clamps maxRows across edge values", () => {
      expect(DEFAULT_A11Y_MAX_ROWS).toBe(32);
      expect(MIN_A11Y_ROWS).toBe(2);
      expect(MAX_A11Y_ROWS).toBe(256);

      const payload = populatePayload(10_000, 0, "nm", "dBm", (x, y) => {
        for (let i = 0; i < 10_000; i += 1) {
          x[i] = i;
          y[i] = -40 + (i % 100) * 0.3;
        }
        return 10_000;
      });

      const defaultProj = projectA11yTable(payload, { xMin: 0, xMax: 9999 });
      expect(defaultProj.maxRows).toBe(32);
      expect(defaultProj.rows.length).toBeLessThanOrEqual(32);

      const clampedHigh = projectA11yTable(payload, { xMin: 0, xMax: 9999 }, { maxRows: 5000 });
      expect(clampedHigh.maxRows).toBe(256);
      expect(clampedHigh.rows.length).toBeLessThanOrEqual(256);

      for (const low of [-10, 0, 1, 1.9]) {
        const clampedLow = projectA11yTable(payload, { xMin: 0, xMax: 9999 }, { maxRows: low });
        expect(clampedLow.maxRows).toBe(2);
        expect(clampedLow.rows.length).toBeLessThanOrEqual(2);
      }

      for (const nonFinite of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        const normalized = projectA11yTable(
          payload,
          { xMin: 0, xMax: 9999 },
          { maxRows: nonFinite },
        );
        expect(normalized.maxRows).toBe(32);
        expect(normalized.rows.length).toBeLessThanOrEqual(32);
      }
    });

    it("never exceeds maxRows even when TraceCollection has more active traces than maxRows", () => {
      const axis: YAxisRegistration = {
        id: "y0",
        side: AXIS_SIDE_LEFT,
        scaleKind: Y_SCALE_KIND_LINEAR,
        domainMin: -100,
        domainMax: 0,
      };
      const entries = Array.from({ length: 6 }, (_, idx) => ({
        id: `ch-${idx}`,
        payload: populatePayload(50, 1550, "nm", "dBm", (x, y) => {
          for (let i = 0; i < 50; i += 1) {
            x[i] = i * 0.01;
            y[i] = -50 + idx + (i % 5);
          }
          return 50;
        }),
        yAxisId: "y0",
        style: {},
      }));
      const collection = createTraceCollection(entries, [axis], 1550, 1551);

      const proj2 = projectA11yTable(collection, { xMin: 1550, xMax: 1551 }, { maxRows: 2 });
      expect(proj2.rows.length).toBeLessThanOrEqual(2);
      expect(proj2.truncated).toBe(true);
      expect(proj2.summary.traceCount).toBe(6);
      expect(proj2.summary.totalVisibleSamples).toBe(300);

      const proj4 = projectA11yTable(collection, { xMin: 1550, xMax: 1551 }, { maxRows: 4 });
      expect(proj4.rows.length).toBeLessThanOrEqual(4);
      expect(proj4.truncated).toBe(true);
    });
  });

  describe("degenerate inputs and safe zero-row projections", () => {
    it("returns safe zero-row projections with descriptive captions for empty, out-of-range, inverted, NaN, and nullish inputs", () => {
      const emptyPayload = createSpectrumDataPayload({
        capacity: 16,
        xOrigin: 1550,
        xUnit: "nm",
        yUnit: "dBm",
      });

      const populated = populatePayload(10, 0, "nm", "dBm", (x, y) => {
        for (let i = 0; i < 10; i += 1) {
          x[i] = i;
          y[i] = -20;
        }
        return 10;
      });

      const cases: readonly A11yTableProjection[] = [
        projectA11yTable(emptyPayload, { xMin: 1549, xMax: 1551 }),
        projectA11yTable(populated, { xMin: 500, xMax: 600 }),
        projectA11yTable(populated, { xMin: 100, xMax: 50 }),
        projectA11yTable(populated, { xMin: Number.NaN, xMax: 100 }),
        projectA11yTable(populated, { xMin: 0, xMax: Number.NaN }),
        projectA11yTable(null, { xMin: 0, xMax: 100 }),
        projectA11yTable(undefined),
      ];

      for (const proj of cases) {
        expect(proj.rows).toEqual([]);
        expect(proj.summary.totalVisibleSamples).toBe(0);
        expect(proj.caption.length).toBeGreaterThan(0);
        expect(proj.caption).toMatch(/no visible samples/i);
        expect(formatA11yDomainSummary(proj)).toMatch(/no visible samples/i);
      }
    });

    it("projects the full payload extent when domain is omitted or null", () => {
      const payload = populatePayload(5, 1550, "nm", "dBm", (x, y) => {
        for (let i = 0; i < 5; i += 1) {
          x[i] = i;
          y[i] = -10 - i;
        }
        return 5;
      });

      const fromUndefined = projectA11yTable(payload);
      const fromNull = projectA11yTable(payload, null);

      expect(fromUndefined.summary.totalVisibleSamples).toBe(5);
      expect(fromNull.summary.totalVisibleSamples).toBe(5);
      expect(fromUndefined.rows.length).toBe(5);
      expect(fromNull.rows.length).toBe(5);
    });
  });

  describe("locale-independent deterministic formatting and live status summary", () => {
    it("formats numbers deterministically with ASCII '.', normalizes -0, preserves 0.001 mW, and never calls Intl or toLocaleString", () => {
      const toLocaleSpy = vi.spyOn(Number.prototype, "toLocaleString");
      const intlSpy = vi.spyOn(Intl, "NumberFormat");

      try {
        expect(formatA11yNumber(-0, 2)).toBe("0");
        expect(formatA11yNumber(-0.0001, 2)).toBe("0");
        expect(formatA11yNumber(1550.0001, 6)).toBe("1550.0001");
        expect(formatA11yNumber(1550.0, 4)).toBe("1550");
        expect(formatA11yNumber(-42.19384765625, 2)).toBe("-42.19");
        expect(formatA11yNumber(0.001, 4)).toBe("0.001");

        const payload = populatePayload(4, 1550, "nm", "dBm", (x, y) => {
          x[0] = 0;
          y[0] = -0;
          x[1] = 0.0001;
          y[1] = -42.19384765625;
          x[2] = 0.0002;
          y[2] = -10.5;
          x[3] = 0.0003;
          y[3] = 0;
          return 4;
        });

        const first = projectA11yTable(payload, { xMin: 1550, xMax: 1550.001 });
        const second = projectA11yTable(payload, { xMin: 1550, xMax: 1550.001 });

        expect(first.caption).toBe(second.caption);
        expect(first.rows.map((r: A11yTableRow) => [r.xText, r.yText])).toEqual(
          second.rows.map((r: A11yTableRow) => [r.xText, r.yText]),
        );

        // Ensure no locale commas and no "-0" anywhere.
        expect(first.rows[0]!.yText).toBe("0");
        expect(first.rows[1]!.xText).toBe("1550.0001");
        expect(first.rows[1]!.yText).toBe("-42.19");
        for (const row of first.rows) {
          expect(row.xText).not.toContain(",");
          expect(row.yText).not.toContain(",");
          expect(row.xText).not.toBe("-0");
          expect(row.yText).not.toBe("-0");
        }
        expect(first.caption).toContain("nm");
        expect(first.caption).toContain("dBm");

        // 5-decade optical mW precision: 0.001 mW must NOT round to "0".
        const mwPayload = populatePayload(3, 1550, "nm", "mW", (x, y) => {
          x[0] = 0;
          y[0] = 0.001;
          x[1] = 0.5;
          y[1] = 1.0;
          x[2] = 1.0;
          y[2] = 100.0;
          return 3;
        });
        const mwProj = projectA11yTable(mwPayload, { xMin: 1550, xMax: 1551 });
        expect(mwProj.rows[0]!.yText).toBe("0.001");
        expect(mwProj.caption).toContain("0.001");
        expect(mwProj.caption).toContain("mW");

        const live = formatA11yDomainSummary(first);
        expect(live).toContain("nm");
        expect(live).toContain("dBm");
        expect(live).not.toContain("-0");

        expect(toLocaleSpy).not.toHaveBeenCalled();
        expect(intlSpy).not.toHaveBeenCalled();
      } finally {
        toLocaleSpy.mockRestore();
        intlSpy.mockRestore();
      }
    });

    it("formats runtime engine, WebGL2 fallback, context loss/restore, reason, and custom prefix in formatA11yDomainSummary", () => {
      const payload = populatePayload(10, 1530, "nm", "dBm", (x, y) => {
        for (let i = 0; i < 10; i += 1) {
          x[i] = i * (35 / 9);
          y[i] = i === 0 ? -72.0 : i === 9 ? -10.5 : -40.0;
        }
        return 10;
      });
      const projection = projectA11yTable(payload, { xMin: 1530, xMax: 1565 });

      const fallbackStatus: A11yLiveStatus = {
        activeKind: "canvas2d",
        webgl2Fallback: true,
        contextLost: false,
      };
      const fallbackText = formatA11yDomainSummary(projection, fallbackStatus);
      expect(fallbackText).toContain("1530");
      expect(fallbackText).toContain("1565");
      expect(fallbackText).toContain("nm");
      expect(fallbackText).toContain("-72");
      expect(fallbackText).toContain("-10.5");
      expect(fallbackText).toContain("dBm");
      expect(fallbackText).toMatch(/Canvas2D/i);
      expect(fallbackText).toMatch(/fallback/i);

      const lostText = formatA11yDomainSummary(projection, { contextLost: true });
      expect(lostText).toMatch(/WebGL2/i);
      expect(lostText).toMatch(/context lost/i);

      const restoredText = formatA11yDomainSummary(projection, {
        activeKind: "webgl2",
        contextRestored: true,
      });
      expect(restoredText).toMatch(/context restored/i);
      expect(restoredText).toMatch(/WebGL2/i);

      const resetText = formatA11yDomainSummary(projection, {
        activeKind: "webgl2",
        reason: "reset",
      });
      expect(resetText).toMatch(/reset/i);

      const prefixedText = formatA11yDomainSummary(projection, {
        prefix: "OSA-1550",
        activeKind: "canvas2d",
      });
      expect(prefixedText.startsWith("OSA-1550")).toBe(true);
      expect(prefixedText).toMatch(/Canvas2D/i);
    });
  });
});
