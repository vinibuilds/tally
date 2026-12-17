import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg"],
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        navigateFallback: "/index.html",
        // Endpoints answer requests themselves; a page visit must not get the app shell.
        navigateFallbackDenylist: [/^\/api\//, /^\/\.well-known\//],
      },
      manifest: {
        name: "Tally",
        short_name: "Tally",
        description: "What to do today, and what to do first.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        orientation: "portrait",
        theme_color: "#0a0b0e",
        background_color: "#0a0b0e",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "icon-maskable-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "maskable",
          },
          {
            src: "icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
    }),
  ],
  // The e2e run answers /api from a stand-in server; production serves /api as Vercel functions.
  preview: { proxy: { "/api": `http://localhost:${process.env.E2E_API_PORT ?? 4181}` } },
  test: { include: ["tests/**/*.test.ts"] },
});
