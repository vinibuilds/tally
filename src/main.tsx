import { registerSW } from "virtual:pwa-register";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ConsentPage } from "./components/ConsentPage";
import { MovedPage } from "./components/MovedPage";
import { PrivacyPage } from "./components/PrivacyPage";
import { isOldAddress } from "./lib/site";
import "./index.css";

registerSW({ immediate: true });

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      {isOldAddress(window.location.hostname) ? (
        <MovedPage />
      ) : window.location.pathname === "/oauth/consent" ? (
        <ConsentPage />
      ) : window.location.pathname === "/privacy" ? (
        <PrivacyPage />
      ) : (
        <App />
      )}
    </StrictMode>,
  );
}
