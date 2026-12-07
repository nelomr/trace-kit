import { getCurrentInstance, onMounted, readonly, ref, type DeepReadonly, type Ref } from "vue";

export const FRAMEWORK_STORAGE_KEY = "trace-kit-docs-framework";
export const VALID_FRAMEWORKS = ["vue", "react", "vanilla"] as const;
export type FrameworkId = (typeof VALID_FRAMEWORKS)[number];
export const DEFAULT_FRAMEWORK: FrameworkId = "vue";

export function isFrameworkId(value: unknown): value is FrameworkId {
  return value === "vue" || value === "react" || value === "vanilla";
}

const activeFrameworkState = ref<FrameworkId>(DEFAULT_FRAMEWORK);
let hasHydratedStorage = false;

function readStoredFramework(): FrameworkId | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(FRAMEWORK_STORAGE_KEY);
    return isFrameworkId(raw) ? raw : null;
  } catch {
    return null;
  }
}

function writeStoredFramework(next: FrameworkId): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(FRAMEWORK_STORAGE_KEY, next);
  } catch {
    // Ignore storage quota or SecurityError in restricted environments.
  }
}

export interface UseFrameworkPreferenceReturn {
  readonly activeFramework: DeepReadonly<Ref<FrameworkId>>;
  readonly setFramework: (next: FrameworkId) => void;
}

export function useFrameworkPreference(): UseFrameworkPreferenceReturn {
  if (getCurrentInstance() !== null) {
    onMounted(() => {
      if (hasHydratedStorage) {
        return;
      }
      hasHydratedStorage = true;
      const stored = readStoredFramework();
      if (stored !== null) {
        activeFrameworkState.value = stored;
      }
    });
  }

  function setFramework(next: FrameworkId): void {
    if (!isFrameworkId(next)) {
      return;
    }
    hasHydratedStorage = true;
    activeFrameworkState.value = next;
    writeStoredFramework(next);
  }

  return {
    activeFramework: readonly(activeFrameworkState),
    setFramework,
  };
}

export function resetFrameworkPreferenceForTests(): void {
  activeFrameworkState.value = DEFAULT_FRAMEWORK;
  hasHydratedStorage = false;
}
