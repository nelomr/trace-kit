import { defineComponent, h, ref } from "vue";
import {
  VALID_FRAMEWORKS,
  useFrameworkPreference,
  type FrameworkId,
} from "../composables/useFrameworkPreference.ts";

interface FrameworkTabMeta {
  readonly id: FrameworkId;
  readonly label: string;
}

const FRAMEWORK_TABS: readonly FrameworkTabMeta[] = [
  { id: "vue", label: "Vue 3" },
  { id: "react", label: "React 19" },
  { id: "vanilla", label: "Vanilla TS" },
];

export const FrameworkSwitcher = defineComponent({
  name: "FrameworkSwitcher",
  props: {
    label: {
      type: String,
      default: "Framework",
    },
  },
  setup(props) {
    const { activeFramework, setFramework } = useFrameworkPreference();
    const tablistRef = ref<HTMLElement | null>(null);

    function activateAt(index: number): void {
      const count = VALID_FRAMEWORKS.length;
      const normalized = ((index % count) + count) % count;
      const next = VALID_FRAMEWORKS[normalized];
      if (next === undefined) {
        return;
      }
      setFramework(next);
      const list = tablistRef.value;
      if (list !== null) {
        const target = list.querySelector<HTMLButtonElement>(
          `[role="tab"][data-framework="${next}"]`,
        );
        target?.focus();
      }
    }

    function onTabKeydown(event: KeyboardEvent, currentIndex: number): void {
      switch (event.key) {
        case "ArrowRight":
          event.preventDefault();
          activateAt(currentIndex + 1);
          break;
        case "ArrowLeft":
          event.preventDefault();
          activateAt(currentIndex - 1);
          break;
        case "Home":
          event.preventDefault();
          activateAt(0);
          break;
        case "End":
          event.preventDefault();
          activateAt(VALID_FRAMEWORKS.length - 1);
          break;
        default:
          break;
      }
    }

    return () =>
      h(
        "div",
        {
          ref: tablistRef,
          class: "tk-framework-switcher",
          role: "tablist",
          "aria-label": props.label,
        },
        FRAMEWORK_TABS.map((tab, index) => {
          const isActive = activeFramework.value === tab.id;
          return h(
            "button",
            {
              key: tab.id,
              type: "button",
              role: "tab",
              "data-framework": tab.id,
              "aria-selected": isActive ? "true" : "false",
              tabindex: isActive ? 0 : -1,
              class: ["tk-framework-tab", isActive ? "is-active" : ""],
              onClick: () => {
                setFramework(tab.id);
              },
              onKeydown: (event: KeyboardEvent) => {
                onTabKeydown(event, index);
              },
            },
            tab.label,
          );
        }),
      );
  },
});
