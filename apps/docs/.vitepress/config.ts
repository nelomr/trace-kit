import { defineConfig } from "vitepress";

export default defineConfig({
  base: process.env.DOCS_BASE ?? "/trace-kit/docs/",
  title: "TraceKit",
  description:
    "Zero-copy, dual-engine scientific telemetry and physical signal visualization engine for mission-critical hardware characterization and semiconductor wafer yield analytics.",
  appearance: true,
  ignoreDeadLinks: false,
  themeConfig: {
    search: {
      provider: "local",
    },
    nav: [
      { text: "Guide", link: "/guide/getting-started" },
      {
        text: "Architecture",
        link: "/architecture/mathematical-foundations",
      },
      { text: "API Reference", link: "/api/" },
      {
        text: "Workbenches",
        items: [
          {
            text: "Vanilla Playground",
            link: "https://nelomr.github.io/trace-kit/",
          },
          {
            text: "Vue 3 Sandbox",
            link: "https://nelomr.github.io/trace-kit/vue/",
          },
          {
            text: "React 19 Sandbox",
            link: "https://nelomr.github.io/trace-kit/react/",
          },
        ],
      },
    ],
    sidebar: [
      {
        text: "1. Getting Started & Architecture",
        items: [
          { text: "Getting Started", link: "/guide/getting-started" },
          { text: "Architecture Overview", link: "/guide/architecture" },
        ],
      },
      {
        text: "2. Mathematical Foundations",
        items: [
          {
            text: "Decimation, Transforms & Metrology",
            link: "/architecture/mathematical-foundations",
          },
        ],
      },
      {
        text: "3. Streaming & Worker Transport",
        items: [
          {
            text: "Zero-Copy Transport & Workers",
            link: "/architecture/streaming-and-workers",
          },
        ],
      },
      {
        text: "4. Renderers & Export",
        items: [
          {
            text: "Dual-Engine Renderers & Export",
            link: "/architecture/renderers-and-export",
          },
        ],
      },
      {
        text: "5. Framework Adapters & Accessibility",
        items: [
          {
            text: "Vue 3, React 19 & Accessibility",
            link: "/guide/framework-adapters",
          },
        ],
      },
      {
        text: "6. Multi-Chart Sync & Measurement Markers",
        items: [
          {
            text: "Crosshair Sync, Range & Markers",
            link: "/guide/multi-chart-sync",
          },
        ],
      },
      {
        text: "7. 2D Scientific Visualizations",
        items: [
          {
            text: "Wafer Die Maps & Spectral Heatmaps",
            link: "/architecture/scientific-2d",
          },
        ],
      },
      {
        text: "API Reference",
        items: [
          { text: "Packages & 13 Entrypoints", link: "/api/" },
          { text: "@nmdevs/trace-kit-core", link: "/api/core" },
          { text: "@nmdevs/trace-kit-renderers", link: "/api/renderers" },
          {
            text: "@nmdevs/trace-kit-vue & @nmdevs/trace-kit-react",
            link: "/api/frameworks",
          },
        ],
      },
    ],
    socialLinks: [
      { icon: "github", link: "https://github.com/nelomr/trace-kit" },
    ],
    footer: {
      message: "Released under the Mozilla Public License 2.0 (MPL-2.0).",
      copyright: "TraceKit v1.1.0 — Copyright (c) Nelo Martinez",
    },
  },
});
