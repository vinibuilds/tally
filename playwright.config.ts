import { defineConfig } from "@playwright/test";

// Another checkout may be running its own end-to-end suite on this machine; E2E_PORT and E2E_API_PORT move this one.
const port = process.env.E2E_PORT ?? "4173";

export default defineConfig({
  testDir: "e2e",
  retries: 0,
  globalSetup: "./e2e/support/global-setup.ts",
  use: { baseURL: `http://localhost:${port}`, serviceWorkers: "allow" },
  webServer: {
    command: `pnpm build && pnpm exec vite preview --port ${port} --strictPort`,
    env: { VITE_SUPABASE_URL: "http://localhost:54321", VITE_SUPABASE_ANON_KEY: "e2e-anon-key" },
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
