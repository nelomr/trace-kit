import DefaultTheme from "vitepress/theme";
import type { Theme } from "vitepress";
import { FrameworkBlock } from "./components/FrameworkBlock.ts";
import { FrameworkSwitcher } from "./components/FrameworkSwitcher.ts";
import { HeatmapLiveDemo } from "./components/HeatmapLiveDemo.ts";
import { ReactDemoIsland } from "./components/ReactDemoIsland.ts";
import { SpectrumLiveDemo } from "./components/SpectrumLiveDemo.ts";
import { WaferLiveDemo } from "./components/WaferLiveDemo.ts";
import "./style.css";

const theme: Theme = {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component("FrameworkSwitcher", FrameworkSwitcher);
    app.component("FrameworkBlock", FrameworkBlock);
    app.component("FrameworkPanel", FrameworkBlock);
    app.component("ReactDemoIsland", ReactDemoIsland);
    app.component("SpectrumLiveDemo", SpectrumLiveDemo);
    app.component("WaferLiveDemo", WaferLiveDemo);
    app.component("HeatmapLiveDemo", HeatmapLiveDemo);
  },
};

export default theme;
