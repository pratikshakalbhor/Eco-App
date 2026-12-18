import { defineConfig, devices } from '@playwright/test';

const BACKEND_PORT = process.env.E2E_BACKEND_PORT || '18080';
const FRONTEND_PORT = process.env.E2E_FRONTEND_PORT || '15173';
const FRONTEND_ORIGIN = `http://localhost:${FRONTEND_PORT}`;
const BACKEND_ORIGIN = `http://localhost:${BACKEND_PORT}`;

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: FRONTEND_ORIGIN,
    headless: true,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      command: 'node e2e/start-backend.mjs',
      url: `${BACKEND_ORIGIN}/api/trees/stats`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        ...process.env,
        E2E_BACKEND_PORT: BACKEND_PORT,
        E2E_FRONTEND_ORIGIN: FRONTEND_ORIGIN,
      },
    },
    {
      command: `npx vite --port ${FRONTEND_PORT} --strictPort`,
      url: `${FRONTEND_ORIGIN}/login`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        ...process.env,
        VITE_API_URL: BACKEND_ORIGIN,
        VITE_SIWE_DOMAIN: 'localhost',
        VITE_CHAIN_ID: '11155111',
        VITE_ECO_TOKEN: '0x0000000000000000000000000000000000000001',
        VITE_ECO_CHAIN_TREE: '0x0000000000000000000000000000000000000002',
        VITE_REPLANTATION_REGISTRY: '0x0000000000000000000000000000000000000003',
      },
    },
  ],
});
