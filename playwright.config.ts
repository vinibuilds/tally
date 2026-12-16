import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  retries: 0,
  globalSetup: "./e2e/support/global-setup.ts",
  use: { baseURL: "http://localhost:4173", serviceWorkers: "allow" },
  webServer: {
    command: "pnpm build && pnpm preview",
    env: { VITE_SUPABASE_URL: "http://localhost:54321", VITE_SUPABASE_ANON_KEY: "e2e-anon-key" },
    url: "http://localhost:4173",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
