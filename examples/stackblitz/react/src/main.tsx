import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";

const rootEl = document.getElementById("root");
if (!(rootEl instanceof HTMLElement)) {
  throw new Error("Missing #root container element");
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
