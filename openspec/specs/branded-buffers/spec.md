# Capability: branded-buffers

> Change: `core-decimation-math`. New capability.

## Requirements

### Requirement: Type-Level-Only Branding With No Runtime Cost
Branded typed-buffer types (an X buffer, a Y buffer, an index buffer, and a Z/matrix buffer) MUST be distinguished only at the type level using generics and unique-symbol brands (`BufferAxis = "x" | "y" | "index" | "z"`), and MUST erase completely at runtime: no wrapper object, no additional property, no runtime representation distinct from the underlying `Float32Array` / `Float64Array` / `Int32Array`.

#### Scenario: A branded `MatrixBuffer` is identical at runtime to its underlying `Float32Array`
- **GIVEN**: a value constructed via `asMatrixBuffer(new Float32Array(16))`
- **WHEN**: `Object.getPrototypeOf(value) === Float32Array.prototype` and `value instanceof Float32Array` are evaluated at runtime
- **THEN**: both are `true`, and `value` carries no additional own property beyond what `Float32Array` itself defines

#### Scenario: `MatrixBuffer` is not assignable to `XBuffer` or `YBuffer` and vice versa
- **GIVEN**: a function `acceptsMatrixBuffer(buf: MatrixBuffer): void` and a function `acceptsYBuffer(buf: YBuffer): void`
- **WHEN**: a `YBuffer` is passed to `acceptsMatrixBuffer` or a `MatrixBuffer` is passed to `acceptsYBuffer` in a TypeScript fixture
- **THEN**: `tsc --noEmit` reports a type error for both fixtures

### Requirement: Retained / Transit Ownership-Class Brand
The branded-buffer types MUST gain a `Retained` / `Transit` ownership-class brand, orthogonal to
the X/Y/index axis brand, so a function accepting `Transit<T>` rejects a `Retained<T>` value at
compile time and vice versa. The two brands MUST be applied through distinct `unique symbol`
tags, independent of the axis tag, so a value can be described by both axis and ownership
simultaneously (e.g. `Retained<XBuffer>`, `Transit<Float32Array>`).

#### Scenario: A Retained buffer does not satisfy a Transit-typed parameter
- **GIVEN**: a function `submitToPool(buf: Transit<Float32Array>): void`
- **WHEN**: a `Retained<Float32Array>` value is passed to it in a fixture
- **THEN**: `tsc --noEmit` reports a type error for the fixture

#### Scenario: A Transit buffer does not satisfy a Retained-typed parameter
- **GIVEN**: a function `readFromPayload(buf: Retained<Float32Array>): void`
- **WHEN**: a `Transit<Float32Array>` value is passed to it in a fixture
- **THEN**: `tsc --noEmit` reports a type error for the fixture

### Requirement: Construction and Narrowing Contract
For every branded axis (`"x"`, `"y"`, `"index"`, `"z"`), `@nmdevs/trace-kit-core` MUST export a narrowing constructor (`asXBuffer`, `asYBuffer`, `asIndexBuffer`, `asMatrixBuffer`) that accepts a plain, unbranded typed array of the matching element type and returns the branded retained type (`XBuffer`, `YBuffer`, `IndexBuffer`, `MatrixBuffer`), and an allocating constructor (`allocateXBuffer`, `allocateYBuffer`, `allocateIndexBuffer`, `allocateMatrixBuffer`) that accepts a capacity and returns a newly allocated branded buffer of that capacity. Both constructor kinds MUST validate their input at the boundary (a detached source is rejected by the narrowing constructor; a negative or non-integer capacity is rejected by the allocating constructor) before returning a branded value, and MUST NOT use `as unknown as` or any other double assertion to produce the brand. `TransferableBacking` MUST remain unchanged (`TransitXBuffer | TransitYBuffer | TransitIndexBuffer`).

#### Scenario: `asMatrixBuffer` rejects a detached `Float32Array` and `allocateMatrixBuffer` rejects invalid capacities
- **GIVEN**: a detached `Float32Array` (`byteLength === 0` while `length > 0`) and invalid capacities `-1` and `1.5`
- **WHEN**: `asMatrixBuffer` is called with the detached buffer and `allocateMatrixBuffer` is called with `-1` and `1.5`
- **THEN**: every call throws `RangeError` before returning a branded value

#### Scenario: `allocateMatrixBuffer` produces a `MatrixBuffer` of the requested capacity
- **GIVEN**: a capacity of `256`
- **WHEN**: `allocateMatrixBuffer(256)` runs
- **THEN**: the returned value's `.length` is `256` and it satisfies the `MatrixBuffer` (`Branded<Float32Array, "z", "retained">`) branded type

### Requirement: Public Export Surface
`@nmdevs/trace-kit-core`'s package entry point (`src/index.ts`) MUST export, and MUST export only as `export type` for type-only bindings (because `isolatedModules: true` is on): the axis and ownership brand types (`BufferAxis`, `OwnershipClass`, `Branded`, `XBuffer`, `YBuffer`, `IndexBuffer`, `MatrixBuffer`, `Retained`, `Transit`, `TransitXBuffer`, `TransitYBuffer`, `TransitIndexBuffer`, `TransitMatrixBuffer`, `TransferableBacking`) and the narrowing/allocating constructor functions for each axis (`asXBuffer`, `asYBuffer`, `asIndexBuffer`, `asMatrixBuffer`, `allocateXBuffer`, `allocateYBuffer`, `allocateIndexBuffer`, `allocateMatrixBuffer`). It MUST NOT export the internal boundary validators (`assertUsableBuffer`, `assertCapacity`).

#### Scenario: `MatrixBuffer`, `TransitMatrixBuffer`, `asMatrixBuffer`, and `allocateMatrixBuffer` are exported cleanly under `isolatedModules: true`
- **GIVEN**: `packages/core/src/index.ts`
- **WHEN**: `tsc --noEmit` runs with `isolatedModules: true` and runtime exports are enumerated
- **THEN**: `asMatrixBuffer` and `allocateMatrixBuffer` appear as runtime exports, `MatrixBuffer` and `TransitMatrixBuffer` are exported via `export type`, and `assertUsableBuffer` / `assertCapacity` remain unexported

### Requirement: No `any` in Brand Machinery
The branding implementation (generics, unique-symbol brand fields) MUST NOT use `any` in any
form banned by CLAUDE.md rule 1.

#### Scenario: Lint passes over the brand module
- **GIVEN**: `packages/core/src/buffers/brand.ts` implements the brand generics
- **WHEN**: `pnpm exec turbo run lint --filter=@nmdevs/trace-kit-core` runs
- **THEN**: no violation is reported for `brand.ts`
