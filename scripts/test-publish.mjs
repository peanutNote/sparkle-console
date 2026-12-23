import {
  mkdtempSync,
  readFileSync,
  copyFileSync,
  writeFileSync,
} from "node:fs";
import { generateKeyPairSync, sign } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { start } from "../serve.mjs";
import { proof } from "../release/mac.ts";
// 仅回环测试进程注入临时身份，生产入口始终使用系统钥匙串。
if (process.env.HUB_TEST_MODE !== "1" || !process.env.HUB_ADMIN_PASSWORD)
  throw Error("缺少隔离环境");
const keys = new Map();
const cert = {
  hash: "A".repeat(40),
  team: "EXAMPLE123",
  name: "Developer ID Application: Example (EXAMPLE123)",
  expires: Date.now() + 365 * 86400000,
};
const mac = {
  tools: true,
  identities: async () => [cert],
  certificate: async (hash) => {
    if (hash !== cert.hash) throw Error("证书不可用");
    return cert;
  },
  createKey(account, material) {
    if (material) {
      keys.set(account, material.key);
      return material.publicKey;
    }
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    keys.set(account, privateKey);
    return publicKey
      .export({ type: "spki", format: "der" })
      .subarray(-32)
      .toString("base64");
  },
  dropKey(account) {
    keys.delete(account);
  },
  proof,
  inspect(dir) {
    // 使用有效 PNG 验证从发布产物到浏览器的图标显示。
    writeFileSync(
      join(dir, "icon.png"),
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    );
    return {
      path: join(dir, "input.zip"),
      meta: {
        v: "1.0.1",
        b: "1.0.1",
        min: "12.0",
        arch: "arm64",
        sparkle: "2.8",
      },
    };
  },
  processApp(dir, path, a, stage) {
    stage("打包中", { notaryStatus: a.notarize ? "已公证并装订" : "已跳过" });
    stage("验签中");
    const file = join(dir, "release.zip");
    copyFileSync(path, file);
    const bytes = readFileSync(file);
    const sig =
      bytes.toString() === "bad"
        ? "demo"
        : sign(null, bytes, keys.get(a.account)).toString("base64");
    return { sig, ...proof(file, a.key, sig) };
  },
};
start({
  folder: mkdtempSync(join(tmpdir(), "sparkle-test-")),
  origin: "http://127.0.0.1:5195",
  mac,
});
