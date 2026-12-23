import { test, expect, type Page } from "@playwright/test";
const credentials = {
  username: "admin",
  password: process.env.HUB_E2E_PASSWORD!,
};
async function login(page: Page) {
  await page.goto("/admin");
  await page.getByLabel("用户名").fill(credentials.username);
  await page.getByLabel("密码", { exact: true }).fill(credentials.password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.locator("h1")).toHaveText("工作台总览");
}
test("未登录拦截、错误提示与退出", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Mac 应用下载" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "仅稳定版" }).click();
  await expect(page.locator(".catalog li")).toHaveCount(6);
  await page.screenshot({ path: "/private/tmp/sparkle-catalog.png" });
  await page.getByRole("link", { name: "管理平台" }).click();
  await expect(page.getByLabel("用户名")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: "/private/tmp/sparkle-login.png" });
  expect((await page.request.get("/api/workspace")).status()).toBe(401);
  await page.getByLabel("用户名").fill("admin");
  await page.getByLabel("密码", { exact: true }).fill("wrong");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(
    page.locator("[data-sonner-toast][data-type=error]"),
  ).toBeVisible();
  await login(page);
  await page.reload();
  await expect(page.locator("h1")).toHaveText("工作台总览");
  await page.keyboard.press("Meta+k");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("搜索应用")).toHaveCount(0);
  await page.getByLabel("通知").click();
  await expect(page.locator("[data-slot=popover-content]")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator(".profile").click();
  await page.getByText("退出登录").click();
  await expect(
    page.getByRole("heading", { name: "Mac 应用下载" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "管理平台" }).click();
  await expect(page.getByLabel("用户名")).toBeVisible();
  expect((await page.request.get("/api/workspace")).status()).toBe(401);
});
test("不同尺寸的工作台", async ({ page }) => {
  await login(page);

  for (const width of [1920, 1440, 1280, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 950 });
    await page.goto("/");
    await expect(page.locator("tbody tr")).toHaveCount(8);
    await page.waitForTimeout(400);
    await page.screenshot({ path: "/private/tmp/hub" + width + ".png" });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }
  await page.getByLabel("切换导航").click();
  await page.getByLabel("切换导航").click();
  await page.getByText("版本管理").first().click();
  await expect(page.locator("h1")).toHaveText("版本管理");
});
test("列表筛选、浮层动画、登录失效", async ({ page, context }) => {
  await login(page);
  await expect(
    page.locator("[data-sonner-toast][data-type=success]"),
  ).toBeVisible();
  await page.getByRole("button", { name: "应用管理" }).click();
  await page.getByLabel("搜索应用").fill("Orbit");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByLabel("Orbit 操作").click();
  await expect(page.getByRole("menu")).toHaveCSS("animation-name", "enter");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "平台设置" }).click();
  await context.clearCookies();
  await page.getByRole("button", { name: "保存设置" }).click();
  await expect(page.getByLabel("用户名")).toBeVisible();
});
test("本地应用发布与撤回", async ({ page }) => {
  await login(page);
  const click = (s: string) =>
    page.getByRole("button", { name: s, exact: true }).last().click();
  await click("添加应用");
  await page.fill("[name=name]", "Demo");
  await page.fill("[name=id]", "com.local.demo");
  await click("添加应用");
  await page.locator("tbody .identity").first().click();
  await click("发布新版本");
  for (const [k, v] of Object.entries({
    version: "1.0",
    size: "4000",
    url: "https://example.com/app.zip",
    sig: "demo",
    notes: "A & B",
  }))
    await page.fill("[name=" + k + "]", v);
  await page.getByRole("combobox", { name: "发布渠道" }).click();
  await page.getByRole("option", { name: "Beta 版" }).click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: "/private/tmp/sparkle-publish.png" });
  await expect(page.getByRole("button", { name: "预览发布" })).toBeInViewport();
  await click("预览发布");
  await expect(page.locator("pre")).toContainText("A &amp; B");
  await click("确认发布");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await page
    .locator("tbody")
    .getByText("Demo", { exact: true })
    .first()
    .click();
  await page.locator(".modal .releases button").click();
  await click("撤回版本");
  await expect(
    page.locator("[data-sonner-toast][data-type=warning]"),
  ).toBeVisible();
  await click("确认撤回");
  await expect(page.locator("tbody tr").first()).toContainText("未发布");
  await page.getByLabel("Demo 操作").click();
  await page.getByRole("menuitem", { name: "Appcast 预览" }).click();
  await expect(page.locator("pre")).not.toContainText("<item>");
});
test("旧修订不可覆盖现有工作区", async ({ page }) => {
  const previous = await page.request.post("/api/login", {
    headers: { Origin: "http://127.0.0.1:5194" },
    data: credentials,
  });
  expect(previous.ok()).toBeTruthy();
  const response = await page.request.get("/api/workspace");
  const record = await response.json();
  if (!record.revision) {
    const { initial } = await import("./src/data");
    const saved = await page.request.post("/api/workspace", {
      headers: { Origin: "http://127.0.0.1:5194" },
      data: { revision: 0, state: initial },
    });
    expect(saved.ok()).toBeTruthy();
  }
  const stale = await page.request.post("/api/workspace", {
    headers: { Origin: "http://127.0.0.1:5194" },
    data: { revision: 0, state: record.state },
  });
  expect(stale.status()).toBe(409);
});

test("内网 HTTP 的更新源列表与预览弹窗都可复制，失败时选中全文", async ({
  page,
}) => {
  // 通过本地预览模拟非安全来源，拦截复制事件避免写入机器的剪贴板。
  const origin = "http://192.168.1.154:5174";
  const { initial } = await import("./src/data");
  await page.route(origin + "/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/session")
      return route.fulfill({ json: { expires: Date.now() + 600000 } });
    if (path === "/api/workspace")
      return route.fulfill({
        json: { state: { ...initial, host: origin + "/feeds" }, revision: 0 },
      });
    const response = await page.request.get("http://127.0.0.1:5194" + path);
    return route.fulfill({ response });
  });
  await page.addInitScript(() => {
    document.addEventListener("copy", (event) => {
      event.preventDefault();
      const field = document.activeElement;
      if (field instanceof HTMLTextAreaElement)
        document.body.dataset.copied = field.value.slice(
          field.selectionStart,
          field.selectionEnd,
        );
    });
  });
  await page.goto(origin + "/admin");
  expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
  await page.getByRole("button", { name: "Appcast 源" }).click();
  const url = origin + "/feeds/" + initial.apps[0].id + "/appcast.xml";
  const copy = page.getByRole("button", { name: "复制地址" }).first();
  await copy.click();
  await expect(page.locator("body")).toHaveAttribute("data-copied", url);
  await expect(copy).toBeFocused();
  await page.getByText(url, { exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Appcast 预览" });
  const xml = await dialog.locator("pre").innerText();
  await dialog.getByText("复制 XML").click();
  await expect(page.locator("body")).toHaveAttribute("data-copied", xml);
  await dialog.getByText("复制地址").click();
  await expect(page.locator("body")).toHaveAttribute("data-copied", url);
  await page.evaluate(() => {
    document.execCommand = () => false;
  });
  await dialog.getByText("复制 XML").click();
  const field = page.getByLabel("待复制内容");
  await expect(field).toBeFocused();
  expect(
    await field.evaluate((f: HTMLTextAreaElement) =>
      f.value.slice(f.selectionStart, f.selectionEnd),
    ),
  ).toBe(xml);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
});

test("安全上下文使用剪贴板接口，权限被拒时允许手动复制并恢复焦点", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        async writeText(text: string) {
          if (document.body.dataset.deny)
            throw new DOMException("拒绝复制", "NotAllowedError");
          document.body.dataset.copied = text;
        },
      },
    });
    document.execCommand = () => {
      document.body.dataset.fallback = "true";
      return false;
    };
  });
  await login(page);
  await page.getByRole("button", { name: "Appcast 源" }).click();
  const row = page.locator("tbody tr").first();
  const trigger = row.getByRole("button", { name: "复制地址" });
  const url = await row.locator("button.link").innerText();
  await trigger.click();
  await expect(page.locator("body")).toHaveAttribute("data-copied", url);
  await page.evaluate(() => {
    document.body.dataset.deny = "yes";
  });
  await trigger.click();
  const field = page.getByLabel("待复制内容");
  await expect(field).toHaveValue(url);
  await expect(field).toBeFocused();
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-fallback",
    "true",
  );
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
});

test("侧栏使用说明支持键盘切换章节并返回原页面", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 720 });
  await login(page);
  const trigger = page.getByRole("button", { name: "使用说明" });
  await expect(page.locator("aside .guide-trigger + a")).toHaveText(
    "Sparkle 文档",
  );
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "使用说明" });
  const panel = dialog.getByRole("tabpanel");
  await expect(panel).toContainText("SUPublicEDKey");
  await dialog.getByRole("tab", { name: "接入应用" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(panel).toContainText("设备授权");
  await expect(panel).toContainText("确认发布");
  await page.screenshot({
    path: "/private/tmp/sparkle-release-guide.png",
    animations: "disabled",
  });
  await dialog.getByRole("tab", { name: "后续更新" }).click();
  await expect(panel).toContainText("CFBundleVersion");
  await dialog.getByRole("tab", { name: "常见问题" }).click();
  await expect(panel).toContainText("撤回版本");
  expect(
    await panel.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBeTruthy();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(page.locator("h1")).toHaveText("工作台总览");
});
