// Type-only fixture (branded-buffers spec's "Mutually incompatible buffer brands are not
// assignable" and both Retained/Transit scenarios). This file is never executed by Vitest;
// its only purpose is to be type-checked by `tsc --noEmit`.
import type {
  MatrixBuffer,
  Retained,
  TransferableBacking,
  Transit,
  TransitMatrixBuffer,
  XBuffer,
  YBuffer,
} from "../../src/buffers/brand.js";

declare function acceptsXBuffer(buf: XBuffer): void;
declare function acceptsYBuffer(buf: YBuffer): void;
declare function acceptsMatrixBuffer(buf: MatrixBuffer): void;
declare function acceptsTransferableBacking(buf: TransferableBacking): void;
declare function submitToPool(buf: Transit<Float32Array>): void;
declare function readFromPayload(buf: Retained<Float32Array>): void;

declare const xBuffer: XBuffer;
declare const yBuffer: YBuffer;
declare const matrixBuffer: MatrixBuffer;
declare const transitMatrixBuffer: TransitMatrixBuffer;
declare const retainedFloat32: Retained<Float32Array>;
declare const transitFloat32: Transit<Float32Array>;

// @ts-expect-error — YBuffer's axis tag is 'y', not 'x'; axis brands must not be assignable.
acceptsXBuffer(yBuffer);
// @ts-expect-error — MatrixBuffer's axis tag is 'z', not 'x'.
acceptsXBuffer(matrixBuffer);
// @ts-expect-error — MatrixBuffer's axis tag is 'z', not 'y'.
acceptsYBuffer(matrixBuffer);
// @ts-expect-error — XBuffer's axis tag is 'x', not 'z'.
acceptsMatrixBuffer(xBuffer);
// @ts-expect-error — YBuffer's axis tag is 'y', not 'z'.
acceptsMatrixBuffer(yBuffer);
// @ts-expect-error — TransferableBacking remains TransitXBuffer | TransitYBuffer | TransitIndexBuffer.
acceptsTransferableBacking(transitMatrixBuffer);
// @ts-expect-error — ownership tag is 'retained', not 'transit'; Retained must not satisfy Transit.
submitToPool(retainedFloat32);
// @ts-expect-error — ownership tag is 'transit', not 'retained'; Transit must not satisfy Retained.
readFromPayload(transitFloat32);
