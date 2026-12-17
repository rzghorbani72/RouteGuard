import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { setWorkerUrl } from "maplibre-gl";
import mapWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { App } from "./app";

// Vite gives bundled dependencies a new URL; explicitly bundle the matching worker.
setWorkerUrl(mapWorkerUrl);

const root = document.getElementById("root");
if (!root) {
  throw new Error("Missing React root element");
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
