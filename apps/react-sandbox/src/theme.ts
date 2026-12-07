import { TRACEKIT_INTER_FAMILY, type FigureStyle } from "@nmdevs/trace-kit-renderers";

export type ThemePreference = "system" | "dark" | "light";
export type ResolvedScheme = "dark" | "light";

export const THEME_STORAGE_KEY = "tk-sandbox-scheme";

export const DARK_FIGURE_STYLE: Partial<FigureStyle> = Object.freeze({
  backgroundColor: "#090c10",
  gridColor: "#1b2430",
  axisColor: "#3a4756",
  labelColor: "#8b9bb0",
  traceColor: "#38bdf8",
  lineWidthCss: 1.5,
  font: `11px "${TRACEKIT_INTER_FAMILY}"`,
});

export const LIGHT_FIGURE_STYLE: Partial<FigureStyle> = Object.freeze({
  backgroundColor: "#f8fafc",
  gridColor: "#e2e8f0",
  axisColor: "#94a3b8",
  labelColor: "#475569",
  traceColor: "#0284c7",
  lineWidthCss: 1.5,
  font: `11px "${TRACEKIT_INTER_FAMILY}"`,
});

export function figureStyleForScheme(scheme: ResolvedScheme): Partial<FigureStyle> {
  return scheme === "dark" ? DARK_FIGURE_STYLE : LIGHT_FIGURE_STYLE;
}

export interface ThemeSnapshot {
  readonly preference: ThemePreference;
  readonly resolvedScheme: ResolvedScheme;
}

export interface ThemeController {
  readonly getSnapshot: () => ThemeSnapshot;
  readonly subscribe: (listener: () => void) => () => void;
  readonly setPreference: (next: ThemePreference) => void;
  readonly dispose: () => void;
}

function readStoredPreference(): ThemePreference {
  if (typeof window === "undefined") return "system";
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === "dark" || raw === "light") {
      return raw;
    }
  } catch {
    // Ignore storage access restrictions (private mode / sandboxed iframe).
  }
  return "system";
}

function applyColorSchemeMeta(preference: ThemePreference): void {
  if (typeof document === "undefined") return;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta === null) return;
  meta.content = preference === "system" ? "light dark" : preference;
}

function resolveScheme(preference: ThemePreference, systemPrefersDark: boolean): ResolvedScheme {
  if (preference === "dark" || preference === "light") {
    return preference;
  }
  return systemPrefersDark ? "dark" : "light";
}

/**
 * Manages the 3-state (`system` | `dark` | `light`) color-scheme preference.
 * Syncs `<meta name="color-scheme">`, persists explicit overrides to `localStorage`
 * (removing the key on `"system"`), listens to `matchMedia` without ever retroactively
 * clearing a stored override, and synchronizes across tabs via the `storage` event.
 */
export function createThemeController(): ThemeController {
  let preference: ThemePreference = readStoredPreference();
  const darkQuery: MediaQueryList | null =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-color-scheme: dark)")
      : null;
  let systemPrefersDark = darkQuery?.matches ?? true;
  let snapshot: ThemeSnapshot = Object.freeze({
    preference,
    resolvedScheme: resolveScheme(preference, systemPrefersDark),
  });

  const listeners = new Set<() => void>();

  applyColorSchemeMeta(preference);

  function notifyIfChanged(): void {
    const nextResolved = resolveScheme(preference, systemPrefersDark);
    if (snapshot.preference === preference && snapshot.resolvedScheme === nextResolved) {
      return;
    }
    snapshot = Object.freeze({
      preference,
      resolvedScheme: nextResolved,
    });
    for (const listener of listeners) {
      listener();
    }
  }

  function setPreference(next: ThemePreference): void {
    preference = next;
    applyColorSchemeMeta(next);
    if (typeof window !== "undefined") {
      try {
        if (next === "system") {
          window.localStorage.removeItem(THEME_STORAGE_KEY);
        } else {
          window.localStorage.setItem(THEME_STORAGE_KEY, next);
        }
      } catch {
        // Ignore storage write failures.
      }
    }
    notifyIfChanged();
  }

  const onMediaChange = (event: MediaQueryListEvent): void => {
    // Never clear a user's stored override when OS appearance changes.
    systemPrefersDark = event.matches;
    notifyIfChanged();
  };

  const onStorageChange = (event: StorageEvent): void => {
    if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
    preference = readStoredPreference();
    applyColorSchemeMeta(preference);
    notifyIfChanged();
  };

  if (darkQuery !== null && typeof darkQuery.addEventListener === "function") {
    darkQuery.addEventListener("change", onMediaChange);
  }
  if (typeof window !== "undefined") {
    window.addEventListener("storage", onStorageChange);
  }

  function dispose(): void {
    if (darkQuery !== null && typeof darkQuery.removeEventListener === "function") {
      darkQuery.removeEventListener("change", onMediaChange);
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", onStorageChange);
    }
    listeners.clear();
  }

  return {
    getSnapshot(): ThemeSnapshot {
      return snapshot;
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setPreference,
    dispose,
  };
}
