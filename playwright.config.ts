import { randomUUID } from "node:crypto";
import { defineConfig } from "@playwright/test";
// 测试服务和浏览器使用同一个临时口令，与本地管理员密码隔离。
const password = (process.env.HUB_E2E_PASSWORD ??= randomUUID());
const baseURL = "http://127.0.0.1:5194";
export default defineConfig({
  testIgnore: "scripts/lifecycle.test.mjs",
  webServer: [
    {
      command: "npm run preview -- --port 5194 --strictPort",
      env: { HUB_TEST_MODE: "1", HUB_ADMIN_PASSWORD: password },
      url: baseURL,
    },
    {
      command: "node scripts/test-publish.mjs",
      env: { HUB_TEST_MODE: "1", HUB_ADMIN_PASSWORD: password },
      url: "http://127.0.0.1:5195",
    },
  ],
  use: { baseURL, channel: "chrome" },
  workers: 1,
  timeout: 18000,
  expect: { timeout: 4000 },
  outputDir: "/private/tmp/sparkle-hub-tests",
});
