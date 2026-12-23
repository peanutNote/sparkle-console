import { expect, test } from "@playwright/test";
import { compareBuild, incrementBuild } from "./src/data";

test("点分版本按数字比较", () => {
  expect(compareBuild("1.10", "1.9")).toBeGreaterThan(0);
  expect(compareBuild("1.0", 1)).toBe(0);
  expect(incrementBuild("1.9")).toBe("1.10");
});

test("空工作区发布、读取更新源、计数与撤回", async ({ page, request }) => {
  const origin = "http://127.0.0.1:5195";
  const base = origin + "/feeds/org.test.example";
  const xml = base + "/appcast.xml";
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).last().click();
  await page.goto(origin);
  await page.getByLabel("用户名").fill("admin");
  await page
    .getByLabel("密码", { exact: true })
    .fill(process.env.HUB_E2E_PASSWORD!);
  await click("登录");
  await expect(page.getByText("发布工作区")).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await click("添加应用");
  await page.fill("[name=name]", "Example & Tools");
  await page.fill("[name=id]", "org.test.example");
  await click("添加应用");
  await page.locator("tbody .identity").first().click();
  await click("发布新版本");
  for (const [key, value] of Object.entries({
    version: "1.0.1",
    build: "1.0.1",
    size: "4096",
    url: "https://example.org/app.zip",
    sig: "demo",
    notes: "a < b",
  }))
    await page.fill("[name=" + key + "]", value);
  await click("预览发布");
  await click("确认发布");
  await expect(page.locator(".modal [role=alert]")).toContainText("EdDSA");
  await click("返回修改");
  await page.fill("[name=sig]", Buffer.alloc(64, 1).toString("base64"));
  await click("预览发布");
  await click("确认发布");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const feed = await request.get(xml);
  expect(feed.status()).toBe(200);
  const text = await feed.text();
  expect(text).toContain("<sparkle:version>1.0.1</sparkle:version>");
  expect(text).toContain("Example &amp; Tools");
  expect(text).toContain("a &lt; b");
  const url = base + "/download/1.0.1";
  expect(text).toContain(url);
  const result = await request.get(url, { maxRedirects: 0 });
  expect(result.status()).toBe(302);
  expect(result.headers().location).toBe("https://example.org/app.zip");
  expect((await request.get(origin + "/api/workspace")).status()).toBe(401);
  expect((await request.get(origin + "/.hub/published.json")).status()).toBe(
    404,
  );
  await page.reload();
  await expect(page.locator(".metrics strong").last()).toHaveText("1");
  await page.locator(".recent .releases button").click();
  await click("撤回版本");
  await click("确认撤回");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await (await request.get(xml)).text()).not.toContain("<item>");
  expect((await request.get(url, { maxRedirects: 0 })).status()).toBe(404);
});
