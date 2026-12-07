import { defineComponent, h, type PropType } from "vue";
import {
  useFrameworkPreference,
  type FrameworkId,
} from "../composables/useFrameworkPreference.ts";

export const FrameworkBlock = defineComponent({
  name: "FrameworkBlock",
  props: {
    framework: {
      type: String as PropType<FrameworkId | undefined>,
      default: undefined,
    },
  },
  setup(props, { slots }) {
    const { activeFramework } = useFrameworkPreference();

    return () => {
      const current = activeFramework.value;

      if (props.framework !== undefined) {
        if (props.framework !== current) {
          return null;
        }
        return h(
          "div",
          {
            class: "tk-framework-panel",
            role: "tabpanel",
            "data-framework": props.framework,
          },
          slots.default?.(),
        );
      }

      const activeSlot = slots[current];
      return h(
        "div",
        {
          class: "tk-framework-panel",
          role: "tabpanel",
          "data-framework": current,
        },
        activeSlot?.(),
      );
    };
  },
});
