import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@/lib/zodConfig";
import { App } from "@/App";
import { listenForChunkErrors } from "@/lib/chunks";
import "@/styles.css";

listenForChunkErrors();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Only the hosted build is a PWA. The single file runs from file:// and must never register a worker.
if (import.meta.env.VITE_TARGET === "hosted" && "serviceWorker" in navigator && isSecureContext) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch((err) => {
      console.warn("Offline support unavailable", err);
    });
  });
}
