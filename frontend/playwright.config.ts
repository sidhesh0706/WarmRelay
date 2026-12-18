import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:5174',
    channel: process.env.WARMRELAY_BROWSER_CHANNEL || undefined,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  },
  webServer: {
    command: 'npm run dev -- --port 5174',
    url: 'http://localhost:5174',
    reuseExistingServer: false,
    env: {
      VITE_API_BASE_URL: 'https://warmrelay.execute-api.invalid',
      VITE_AWS_REGION: 'ap-south-1',
      VITE_COGNITO_USER_POOL_ID: 'ap-south-1_test',
      VITE_COGNITO_USER_POOL_CLIENT_ID: 'warmrelaytestclient',
    },
  },
})
