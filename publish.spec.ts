import { generateKeyPairSync } from "node:crypto";
import { expect, test } from "@playwright/test";
import { catalog, initial, compareBuild, incrementBuild } from "./src/data";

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
  await expect(page.getByText("暂无可下载的应用")).toBeVisible();
  await page.getByRole("link", { name: "管理平台" }).click();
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
  await page.getByText(/发布默认值/).click();
  const toggle = page.getByRole("switch", { name: "Apple 公证" });
  await expect(toggle).not.toBeChecked();
  await expect(page.getByLabel("公证凭据名称")).toHaveCount(0);
  await toggle.click();
  await expect(page.getByLabel("公证凭据名称")).toHaveValue("sparkle-hub");
  await toggle.click();
  await expect(page.getByLabel("公证凭据名称")).toHaveCount(0);
  await click("添加应用");
  await expect(page.getByText("SUPublicEDKey")).toBeVisible();
  const admin = async (path: string, data: object) =>
    page.request.post(origin + "/api/" + path, {
      headers: { Origin: origin },
      data,
    });
  const workspace = async () =>
    (await page.request.get(origin + "/api/workspace")).json();
  const { uid, cert } = (await workspace()).state.apps[0];
  const agent = async (path: string, data: object = {}, token = "") =>
    request.post(origin + "/agent/" + uid + "/" + path, {
      data,
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": Buffer.isBuffer(data)
          ? "application/zip"
          : "application/json",
      },
    });
  await click("下载 Skill");
  const download = page.waitForEvent("download");
  await click("下载 Skill");
  expect((await download).suggestedFilename()).toMatch(
    /^sparkle-release-org-test-example-.*zip$/,
  );
  expect(
    (
      await admin("skill", {
        uid,
        device: "Mac",
        root: ".",
        method: "自定义命令",
      })
    ).status(),
  ).toBe(400);
  const pair = await (await agent("pair", { name: "测试机" })).json();
  const device = (await workspace()).devices[0].id;
  expect(await (await agent("claim", { secret: pair.secret })).json()).toEqual(
    {},
  );
  expect(
    (await admin("approve", { uid, device, code: pair.code })).ok(),
  ).toBeTruthy();
  const { token } = await (
    await agent("claim", { secret: pair.secret })
  ).json();
  expect((await agent("claim", { secret: pair.secret })).ok()).toBeFalsy();
  const upload = async (payload: string) => {
    const { id } = await (
      await agent("prepare", { notes: "a < b" }, token)
    ).json();
    expect(
      (await agent("upload/" + id, Buffer.from(payload), token)).ok(),
    ).toBeTruthy();
    return (await agent("status", { job: id }, token)).json();
  };
  expect((await upload("bad")).error).toContain("验签失败");
  const job = await upload("test archive");
  expect(job.status).toBe("待发布");
  expect(job.notaryStatus).toBe("已跳过");
  expect((await agent("publish", { job: job.id }, token)).status()).toBe(400);
  expect(
    (await agent("publish", { job: job.id, confirm: true }, token)).ok(),
  ).toBeTruthy();
  expect((await upload("repeat")).error).toContain("Build");
  await page.goto(origin);
  await page.getByRole("link", { name: "下载平台" }).click();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Example & Tools" }),
  ).toBeVisible();
  const list = await (await request.get(origin + "/api/downloads")).json();
  expect(list.items).toHaveLength(1);
  const icon = list.items[0].image;
  expect(icon).toMatch(/^data:image\/png;base64,/);
  const checkIcon = async (selector: string) => {
    const image = page.locator(selector + " img").first();
    await expect(image).toHaveAttribute("src", icon);
    await expect
      .poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth))
      .toBeGreaterThan(0);
  };
  await checkIcon(".catalog .product");
  expect(JSON.stringify(list)).not.toContain(uid);
  expect(JSON.stringify(list)).not.toContain(cert.hash);
  await page.getByRole("button", { name: /更新说明/ }).click();
  await expect(page.getByRole("dialog")).toContainText("a < b");
  await page.keyboard.press("Escape");
  const manual = page.waitForEvent("download");
  await page.getByRole("link", { name: /下载 Example/ }).click();
  expect((await manual).suggestedFilename()).toBe("org.test.example.zip");
  await page.getByRole("link", { name: "管理平台" }).click();
  await expect(page.getByText("发布工作区")).toBeVisible();
  const feed = await request.get(xml);
  expect(feed.status()).toBe(200);
  const text = await feed.text();
  expect(text).toContain("<sparkle:version>1.0.1</sparkle:version>");
  expect(text).toContain("Example &amp; Tools");
  expect(text).toContain("a &lt; b");
  const url = base + "/download/1.0.1";
  expect(text).toContain(url);
  const result = await request.get(url, { maxRedirects: 0 });
  expect(result.status()).toBe(200);
  expect(await result.text()).toBe("test archive");
  expect((await request.get(origin + "/api/workspace")).status()).toBe(401);
  expect((await request.get(origin + "/.hub/hub.sqlite")).status()).toBe(404);
  await page.reload();
  await expect(page.locator(".metrics strong").last()).toHaveText("2");
  await checkIcon(".recent .releases");
  await click("应用管理");
  await checkIcon("tbody .identity");
  await page.locator("tbody .identity").first().click();
  await checkIcon('[role="dialog"] .identity');
  await checkIcon('[role="dialog"] .releases');
  await page.keyboard.press("Escape");
  await click("版本管理");
  await checkIcon(".releases");
  await click("总览");
  await page.locator(".recent .releases button").click();
  await checkIcon('[role="dialog"] .identity');
  await expect(page.getByRole("dialog")).toContainText("Apple 公证 · 已跳过");
  await click("撤回版本");
  await click("确认撤回");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await (await request.get(xml)).text()).not.toContain("<item>");
  expect((await request.get(url, { maxRedirects: 0 })).status()).toBe(404);

  expect(
    (await (await request.get(origin + "/api/downloads")).json()).items,
  ).toEqual([]);
  const config = {
    hash: cert.hash,
    profile: "test",
    mode: "全量发布",
    signing: "server",
    channel: "stable",
    name: "Other",
    id: "org.test.other",
  };
  expect(
    (await admin("create", { ...config, hash: "invalid" })).ok(),
  ).toBeFalsy();
  const other = await (await admin("create", config)).json();
  expect(
    (
      await request.post(origin + "/agent/" + other.uid + "/info", {
        data: {},
        headers: { Authorization: "Bearer " + token },
      })
    ).ok(),
  ).toBeFalsy();
  expect((await admin("delete", { uid, confirm: "wrong" })).ok()).toBeFalsy();
  await click("应用管理");
  await page.locator("tbody .identity").filter({ hasText: "Example" }).click();
  await click("删除应用");
  await expect(page.getByRole("button", { name: "永久删除" })).toBeDisabled();
  await page.fill("[name=confirm]", "org.test.example");
  await click("永久删除");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect((await request.get(xml)).status()).toBe(404);
  expect((await agent("info", {}, token)).ok()).toBeFalsy();
  const after = await workspace();
  expect(after.jobs).toEqual([]);
  expect(after.devices).toEqual([]);
  expect(after.counts).toEqual({});
  expect(JSON.stringify(after)).not.toContain("Example & Tools");
  expect(after.state.apps.map((a: { uid: string }) => a.uid)).toEqual([
    other.uid,
  ]);
  expect(
    (await request.get(origin + "/feeds/org.test.other/appcast.xml")).status(),
  ).toBe(200);
});

test("下载页按 Build 选最新版本，稳定版排除 Beta，撤回后回退", () => {
  const a = initial.apps[0],
    r = initial.items[0];
  const older = { ...r, b: "1.9" },
    beta = { ...r, b: "1.10", beta: true },
    off = { ...r, b: "2", off: true };
  expect(catalog([a], [off, older, beta], false)[0].b).toBe("1.10");
  expect(catalog([a], [beta, older, off], true)[0].b).toBe("1.9");
  expect(catalog([{ ...a, deleting: true }], [older], false)).toEqual([]);
});

test("导入加密 PEM，拦截旧公钥不匹配且不会暴露密钥和密码", async ({ page }) => {
  const origin = "http://127.0.0.1:5195";
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const passphrase = "only-for-test-2458";
  const pem = privateKey.export({
    format: "pem",
    type: "pkcs8",
    cipher: "aes-256-cbc",
    passphrase,
  });
  const expected = publicKey
    .export({ format: "der", type: "spki" })
    .subarray(-32)
    .toString("base64");
  await page.goto(origin + "/admin");
  await page.getByLabel("用户名").fill("admin");
  await page
    .getByLabel("密码", { exact: true })
    .fill(process.env.HUB_E2E_PASSWORD!);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByRole("button", { name: "应用管理" }).click();
  await page.getByRole("button", { name: "添加应用" }).first().click();
  const dialog = page.getByRole("dialog");
  await page.fill("[name=name]", "Imported");
  await page.fill("[name=id]", "org.test.imported");
  await dialog.getByRole("combobox", { name: "Sparkle 更新签名密钥" }).click();
  await page.getByRole("option", { name: "导入已有私钥" }).click();
  const save = dialog.getByRole("button", { name: "添加应用" });
  await expect(save).toBeDisabled();
  const file = dialog.locator("input[type=file]");
  await file.setInputFiles({
    name: "invalid.pem",
    mimeType: "text/plain",
    buffer: Buffer.from("invalid"),
  });
  await expect(dialog.getByText(/请选择 PKCS/)).toBeVisible();
  await file.setInputFiles({
    name: "key.pem",
    mimeType: "text/plain",
    buffer: Buffer.from(pem),
  });
  await dialog.getByLabel("PEM 私钥密码").fill(passphrase);
  await dialog.locator("[name=expectedKey]").fill("wrong");
  await save.click();
  await expect(dialog.getByRole("alert")).toContainText("不匹配");
  await dialog.locator("[name=expectedKey]").fill(expected);
  await save.click();
  await expect(dialog.getByText(expected)).toBeVisible();
  const response = await page.request.get(origin + "/api/workspace");
  const state = await response.json();
  expect(state.state.apps[0].keySource).toBe("pem");
  expect(JSON.stringify(state)).not.toContain(passphrase);
  expect(JSON.stringify(state)).not.toContain("PRIVATE KEY");
});
