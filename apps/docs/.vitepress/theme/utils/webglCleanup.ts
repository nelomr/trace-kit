export interface DisposableController {
  readonly dispose?: () => void;
  readonly destroy?: () => void;
}

export interface DisconnectableObserver {
  disconnect(): void;
}

export interface DemoCleanupHandle {
  readonly container?: ParentNode | null | undefined;
  readonly controllers?: ReadonlyArray<DisposableController | null | undefined> | undefined;
  readonly observers?: ReadonlyArray<DisconnectableObserver | null | undefined> | undefined;
  readonly cleanups?: ReadonlyArray<(() => void) | null | undefined> | undefined;
  readonly rafId?: number | null | undefined;
  readonly cancelAnimationFrame?: ((handle: number) => void) | undefined;
}

interface LoseContextExtensionLike {
  loseContext(): void;
}

interface WebGLContextLike {
  isContextLost(): boolean;
  getExtension(name: "WEBGL_lose_context"): LoseContextExtensionLike | null;
}

function isWebGLContextLike(value: unknown): value is WebGLContextLike {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Partial<WebGLContextLike>;
  return (
    typeof candidate.isContextLost === "function" &&
    typeof candidate.getExtension === "function"
  );
}

function tryAcquireWebGLContext(canvas: HTMLCanvasElement): WebGLContextLike | null {
  try {
    const gl2: unknown = canvas.getContext("webgl2");
    if (isWebGLContextLike(gl2)) {
      return gl2;
    }
  } catch {
    // Ignore unsupported context errors in non-WebGL environments.
  }

  try {
    const gl1: unknown = canvas.getContext("webgl");
    if (isWebGLContextLike(gl1)) {
      return gl1;
    }
  } catch {
    // Ignore unsupported context errors in non-WebGL environments.
  }

  return null;
}

export function releaseCanvasWebGLContext(canvas: HTMLCanvasElement | null | undefined): boolean {
  if (canvas === null || canvas === undefined) {
    return false;
  }
  const gl = tryAcquireWebGLContext(canvas);
  if (gl === null) {
    return false;
  }
  try {
    if (gl.isContextLost()) {
      return false;
    }
    const ext = gl.getExtension("WEBGL_lose_context");
    if (ext !== null && typeof ext.loseContext === "function") {
      ext.loseContext();
      return true;
    }
  } catch {
    // Ignore context loss errors on detached or already-released canvases.
  }
  return false;
}

export function releaseContainerWebGLContexts(container: ParentNode | null | undefined): number {
  if (container === null || container === undefined) {
    return 0;
  }
  const canvases = container.querySelectorAll("canvas");
  let released = 0;
  for (let i = 0; i < canvases.length; i += 1) {
    if (releaseCanvasWebGLContext(canvases[i])) {
      released += 1;
    }
  }
  return released;
}

const disposedHandles = new WeakSet<DemoCleanupHandle>();

export function disposeDemoResources(resources: DemoCleanupHandle | null | undefined): void {
  if (resources === null || resources === undefined) {
    return;
  }
  if (disposedHandles.has(resources)) {
    return;
  }
  disposedHandles.add(resources);

  // Snapshot canvases prior to controller disposal so detached canvases still release GPU slots.
  const snapshottedCanvases: HTMLCanvasElement[] =
    resources.container !== null && resources.container !== undefined
      ? Array.from(resources.container.querySelectorAll("canvas"))
      : [];

  if (typeof resources.rafId === "number" && Number.isFinite(resources.rafId)) {
    const cancelRaf =
      resources.cancelAnimationFrame ??
      (typeof globalThis.cancelAnimationFrame === "function"
        ? globalThis.cancelAnimationFrame.bind(globalThis)
        : undefined);
    cancelRaf?.(resources.rafId);
  }

  if (resources.observers !== undefined) {
    for (let i = 0; i < resources.observers.length; i += 1) {
      const observer = resources.observers[i];
      if (observer !== null && observer !== undefined) {
        try {
          observer.disconnect();
        } catch {
          // Ignore teardown errors during unmount.
        }
      }
    }
  }

  if (resources.cleanups !== undefined) {
    for (let i = 0; i < resources.cleanups.length; i += 1) {
      const cleanup = resources.cleanups[i];
      if (typeof cleanup === "function") {
        try {
          cleanup();
        } catch {
          // Ignore teardown errors during unmount.
        }
      }
    }
  }

  if (resources.controllers !== undefined) {
    for (let i = 0; i < resources.controllers.length; i += 1) {
      const controller = resources.controllers[i];
      if (controller === null || controller === undefined) {
        continue;
      }
      try {
        if (typeof controller.destroy === "function") {
          controller.destroy();
        } else if (typeof controller.dispose === "function") {
          controller.dispose();
        }
      } catch {
        // Ignore teardown errors during unmount.
      }
    }
  }

  for (let i = 0; i < snapshottedCanvases.length; i += 1) {
    releaseCanvasWebGLContext(snapshottedCanvases[i]);
  }
  releaseContainerWebGLContexts(resources.container);
}
