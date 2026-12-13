import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import { App } from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import "./styles.css";

// Keep the service worker scope limited to the Studio origin. The generated
// worker only caches the app shell; API responses are never cached because they
// contain private drafts (see vite.config.ts).
registerSW({ immediate: true });

const resetLocalStudioData = async (): Promise<void> => {
  if (!import.meta.env.DEV) return;
  if (window.location.pathname !== "/studio-reset") return;

  const { db } = await import("./storage/db");
  await db.delete();
  window.history.replaceState(null, "", "/");
};

const bootstrap = async (): Promise<void> => {
  await resetLocalStudioData();

  const container = document.getElementById("root");
  if (!container) {
    throw new Error("Missing #root element.");
  }

  createRoot(container).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );
};

void bootstrap();
