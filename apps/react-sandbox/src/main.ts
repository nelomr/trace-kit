import "./styles.css";
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.ts";

const mountPoint = document.getElementById("app");
if (mountPoint === null) {
  throw new Error('index.html is missing its "#app" mount element.');
}

createRoot(mountPoint).render(createElement(App));
