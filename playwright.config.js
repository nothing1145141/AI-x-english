const { defineConfig } = require('@playwright/test');

// 冒烟测试针对本地 dev server（源码模块模式）。生产构建用 `npm run start:dist` 单独验证。
module.exports = defineConfig({
  testDir: './tests',
  timeout: 30_000,
  expect: { timeout: 6_000 },
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:8787',
    // 用完整 Chromium（headless shell 在某些网络下下载不下来）
    channel: 'chromium',
    // 每次都是干净上下文；SW 会干扰「改完代码立刻生效」的判断，测试里关掉
    serviceWorkers: 'block',
    trace: 'retain-on-failure'
  },
  webServer: {
    command: 'node server.js',
    url: 'http://127.0.0.1:8787',
    reuseExistingServer: true,
    timeout: 60_000
  }
});
