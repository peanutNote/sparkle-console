import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import {
  mkdtempSync,
  existsSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createHub } from "../publish.mjs";
import { zipSync, strToU8 } from "fflate";

test("证书失效阻止创建、上传准备及最终发布，删除中断可恢复且只影响目标应用", async () => {
  const folder = mkdtempSync(join(tmpdir(), "hub-lifecycle-"));
  const accounts = new Set();
  let valid = false,
    locked = false;
  const mac = {
    tools: true,
    async certificate(hash) {
      if (!valid) throw Error("证书失效");
      return { hash };
    },
    async createKey(account) {
      accounts.add(account);
      return "public";
    },
    async dropKey(account) {
      if (locked) throw Error("钥匙串锁定");
      accounts.delete(account);
    },
    inspect() {
      return { meta: { b: "1", v: "1.0" } };
    },
    proof() {
      return { size: 4, sha256: "test" };
    },
    processApp(dir) {
      writeFileSync(join(dir, "release.zip"), "test");
      return mac.proof();
    },
  };
  const origin = "http://127.0.0.1:5195";
  const hub = createHub({ folder, origin, mac });
  const config = {
    name: "One",
    id: "org.test.one",
    hash: "test",
    profile: "default",
    mode: "全量发布",
    channel: "stable",
    signing: "server",
  };
  await assert.rejects(hub.admin("create", config), /证书失效/);
  assert.equal(hub.snapshot().state.apps.length, 0);
  valid = true;
  const { uid } = await hub.admin("create", config);
  assert.equal(hub.snapshot().state.apps[0].notarize, false);
  await assert.rejects(
    hub.admin("configure", { ...config, uid, notarize: true, profile: "" }),
    /公证凭据/,
  );
  const other = await hub.admin("create", {
    ...config,
    name: "Two",
    id: "org.test.two",
  });
  const agent = (action, b, token) => {
    const zip = action.startsWith("upload/");
    const req = Readable.from([Buffer.from(zip ? "test" : JSON.stringify(b))]);
    req.method = "POST";
    req.headers = {
      "content-type": zip ? "application/zip" : "application/json",
      "content-length": "4",
      authorization: "Bearer " + token,
    };
    return hub.agent(req, "/agent/" + uid + "/" + action);
  };
  const { secret, code } = await agent("pair", { name: "Mac" });
  const device = hub.snapshot().devices[0].id;
  await hub.admin("approve", { uid, device, code });
  const { token } = await agent("claim", { secret });
  valid = false;
  await assert.rejects(agent("prepare", { notes: "new" }, token), /证书失效/);
  valid = true;
  const { id } = await agent("prepare", { notes: "new" }, token);
  await agent("upload/" + id, {}, token);
  await new Promise((r) => setImmediate(r));
  assert.equal(hub.snapshot().jobs[0].status, "待发布");
  assert.equal((await agent("info", {}, token)).app.notarize, false);
  await hub.admin("configure", { ...config, uid, notarize: true });
  assert.equal((await agent("info", {}, token)).app.notarize, true);
  await assert.rejects(
    agent("publish", { job: id, confirm: true }, token),
    /已开启 Apple 公证/,
  );
  await hub.admin("configure", {
    ...config,
    uid,
    notarize: false,
    profile: "",
  });
  assert.equal((await agent("info", {}, token)).app.profile, "default");
  valid = false;
  await assert.rejects(
    agent("publish", { job: id, confirm: true }, token),
    /证书失效/,
  );
  assert.equal(hub.snapshot().state.items.length, 0);
  await hub.admin("revoke", { uid, device });
  await assert.rejects(agent("info", {}, token), /未授权/);
  const removal = { uid, confirm: config.id };
  const path = join(folder, "artifacts", uid);
  locked = true;
  await assert.rejects(hub.admin("delete", removal), /钥匙串锁定/);
  assert.equal(existsSync(join(path, id, "input.zip")), true);
  assert.equal(
    hub.snapshot().state.apps.find((x) => x.uid === uid).deleting,
    true,
  );
  await assert.rejects(agent("pair", { name: "Mac" }), /清理/);
  locked = false;
  await hub.admin("delete", removal);
  assert.equal(existsSync(path), false);
  assert.equal(existsSync(join(folder, "artifacts", other.uid)), true);
  assert.deepEqual([...accounts], ["sparkle-hub-" + other.uid]);
  assert.equal(hub.snapshot().jobs.length, 0);
});
test("ditto 打包保留框架内部链接，拒绝目录穿越", () => {
  const folder = mkdtempSync(join(tmpdir(), "hub-archive-"));
  const app = join(folder, "Demo.app"),
    contents = join(app, "Contents");
  mkdirSync(join(contents, "Versions", "A"), { recursive: true });
  writeFileSync(join(contents, "Info.plist"), "test");
  writeFileSync(join(contents, "Versions/A/code"), "ok");
  symlinkSync("A", join(contents, "Versions/Current"));
  const archive = join(folder, "input.zip");
  execFileSync("/usr/bin/ditto", [
    "-c",
    "-k",
    "--norsrc",
    "--keepParent",
    app,
    archive,
  ]);
  const unpack = (dest) =>
    execFileSync(
      "/usr/bin/python3",
      ["-I", "release/unpack.py", archive, join(folder, dest), "100000"],
      { stdio: "pipe" },
    );
  unpack("expanded");
  assert.equal(
    readFileSync(
      join(folder, "expanded/Demo.app/Contents/Versions/Current/code"),
      "utf8",
    ),
    "ok",
  );
  writeFileSync(archive, zipSync({ "Demo.app/../outside": strToU8("bad") }));
  assert.throws(() => unpack("invalid"), /无效 ZIP 路径/);
});

import { generateKeyPairSync, sign, verify } from "node:crypto";
import { parsePem } from "../release/pem.ts";

test("PEM 兼容 OpenSSL PKCS#8，拒绝错误算法、密码和多把私钥", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  const pub = publicKey
    .export({ type: "spki", format: "der" })
    .subarray(-32)
    .toString("base64");
  const material = parsePem(pem.replaceAll("\n", "\r\n"), "", pub);
  const bytes = Buffer.from("test");
  assert.ok(verify(null, bytes, publicKey, sign(null, bytes, material.key)));
  assert.equal(material.publicKey, pub);
  const encrypted = privateKey.export({
    type: "pkcs8",
    format: "pem",
    cipher: "aes-256-cbc",
    passphrase: "test",
  });
  assert.throws(() => parsePem(encrypted, "wrong"), /无法解密/);
  assert.throws(() => parsePem(pem + pem), /PKCS/);
  assert.throws(
    () =>
      parsePem(
        generateKeyPairSync("x25519").privateKey.export({
          format: "pem",
          type: "pkcs8",
        }),
      ),
    /仅支持 Ed25519/,
  );
});

test("导入中断会清理本次资源，可重试，数据库不保存 PEM", async () => {
  const folder = mkdtempSync(join(tmpdir(), "hub-import-"));
  let dropped,
    fail = true;
  const mac = {
    tools: true,
    certificate: () => ({ hash: "test" }),
    createKey(account, material) {
      if (fail) throw Error("导入中断");
      return material.publicKey;
    },
    dropKey(account) {
      dropped = account;
    },
  };
  const hub = createHub({ folder, origin: "http://127.0.0.1:5195", mac });
  const pem = generateKeyPairSync("ed25519").privateKey.export({
    format: "pem",
    type: "pkcs8",
  });
  const cfg = {
    keySource: "pem",
    pem,
    profile: "default",
    signing: "server",
    channel: "stable",
    mode: "全量发布",
    name: "PEM",
    id: "org.test.pem",
  };
  await assert.rejects(hub.admin("create", cfg), /导入中断/);
  assert.match(dropped, /^sparkle-hub-/);
  assert.equal(hub.snapshot().state.apps.length, 0);
  fail = false;
  const { uid } = await hub.admin("create", cfg);
  assert.notEqual("sparkle-hub-" + uid, dropped);
  assert.equal(hub.snapshot().state.apps[0].key, parsePem(pem).publicKey);
  assert.equal(
    readFileSync(join(folder, "hub.sqlite")).includes(pem.split("\n")[1]),
    false,
  );
});

import { validateOrigin } from "../release/agent/origin.mjs";
import { buildSkill } from "../release/skill.ts";
import { unzipSync, strFromU8 } from "fflate";

test("地址校验允许内网 HTTP 与 HTTPS，拒绝公网 HTTP、非规范地址及路径", () => {
  for (const host of [
    "10.0.0.1:5174",
    "172.16.0.1",
    "172.31.255.254",
    "192.168.1.154:5174",
  ]) {
    const url = "http://" + host;
    assert.equal(validateOrigin(url), url);
  }
  assert.equal(
    validateOrigin("https://updates.example.com"),
    "https://updates.example.com",
  );
  assert.equal(
    validateOrigin("http://127.0.0.1:5195", { loopback: true }),
    "http://127.0.0.1:5195",
  );
  for (const host of [
    "172.15.0.1",
    "172.32.0.1",
    "192.169.1.1",
    "192.168.1.154:0",
    "192.168.1.154.evil.example",
    "192.168.1.154:5174/path",
    "192.168.1.154?x",
    "192.168.1.154#x",
    "user@192.168.1.154",
    "0.0.0.0",
    "127.0.0.1:5174",
    "example.com",
    "8.8.8.8",
    "0xc0a80101",
  ]) {
    assert.throws(() => validateOrigin("http://" + host), /根地址/);
  }
});

test("内网 Skill 包含独立可运行的地址校验及原始更新源", () => {
  const origin = "http://192.168.1.154:5174";
  const feed = origin + "/feeds/org.test.lan/appcast.xml";
  const { slug, bytes } = buildSkill(
    { name: "LAN", uid: "12345678", id: "org.test.lan", feed },
    origin,
    { device: "dev", root: "." },
  );
  const files = unzipSync(bytes);
  const config = JSON.parse(
    strFromU8(files[slug + "/config/application.json"]),
  );
  assert.equal(config.origin, origin);
  assert.equal(config.feed, feed);
  assert.ok(files[slug + "/scripts/origin.mjs"]);
  assert.match(strFromU8(files[slug + "/SKILL.md"]), /固定使用企业局域网 HTTP/);
  assert.doesNotMatch(
    strFromU8(files[slug + "/scripts/release.mjs"]),
    /当前 Skill 通过内网 HTTP|上传内容未加密/,
  );
});

import { prepareDistribution } from "../release/mac.ts";

test("发布机只补缺失的签名和公证，拒绝替换不匹配的发行签名", async () => {
  async function processBuild(
    kind,
    ticket,
    signing = "server",
    notarize = true,
  ) {
    const calls = [];
    let valid = kind === "bound";
    const ops = {
      async checkCode(path, hash) {
        assert.equal(hash, "bound");
        if (!valid) throw Error("签名不匹配");
      },
      async canSignBuild() {
        return kind === "build";
      },
      async signApp() {
        calls.push("sign");
        valid = true;
      },
      async notarize() {
        calls.push("notary");
      },
      async run(command, args) {
        if (command === "/usr/sbin/spctl") calls.push("assess");
        else {
          assert.ok(notarize);
          assert.deepEqual(args, ["stapler", "validate", "App.app"]);
          if (!ticket) throw Error("无票据");
        }
      },
    };
    await prepareDistribution(
      ".",
      "App.app",
      { cert: { hash: "bound" }, signing, notarize },
      (phase, detail) => {
        if (phase === "打包中" && !notarize)
          assert.equal(detail.notaryStatus, "已跳过");
      },
      ops,
    );
    return calls;
  }
  assert.deepEqual(await processBuild("build", false, "server", false), [
    "sign",
  ]);
  assert.deepEqual(await processBuild("bound", true, "client", false), []);
  await assert.rejects(
    processBuild("other", false, "server", false),
    /无法验证绑定/,
  );
  assert.deepEqual(await processBuild("build", false), [
    "sign",
    "notary",
    "assess",
  ]);
  assert.deepEqual(await processBuild("bound", false), ["notary", "assess"]);
  assert.deepEqual(await processBuild("bound", true), ["assess"]);
  assert.deepEqual(await processBuild("bound", true, "client"), ["assess"]);
  await assert.rejects(processBuild("other", true), /无法验证绑定/);
  await assert.rejects(processBuild("build", false, "client"), /无法验证绑定/);
});

import { DatabaseSync } from "node:sqlite";

test("旧应用已有公证凭据名也默认关闭，无需改写原记录", () => {
  const folder = mkdtempSync(join(tmpdir(), "hub-old-profile-"));
  const hub = createHub({
    folder,
    origin: "http://127.0.0.1:5195",
    mac: { tools: true },
  });
  const db = new DatabaseSync(join(folder, "hub.sqlite"));
  const old = {
    uid: "legacy",
    id: "org.test.legacy",
    profile: "old-team",
    signing: "server",
    icon: 0,
  };
  try {
    db.prepare("INSERT INTO apps VALUES(?,?,?)").run(
      old.uid,
      old.id,
      JSON.stringify(old),
    );
    const [app] = hub.snapshot().state.apps;
    assert.equal(app.notarize, false);
    assert.equal(app.profile, old.profile);
    assert.equal(
      db.prepare("SELECT doc FROM apps").get().doc,
      JSON.stringify(old),
    );
  } finally {
    db.close();
  }
});

test("新版缺图时后台和下载页复用同一应用的历史图标，稳定版不取 Beta 图标", () => {
  const folder = mkdtempSync(join(tmpdir(), "hub-icons-"));
  const hub = createHub({
    folder,
    origin: "http://127.0.0.1:5195",
    mac: { tools: true },
  });
  const db = new DatabaseSync(join(folder, "hub.sqlite"));
  const app = {
    uid: "example",
    id: "org.test.icons",
    name: "Example",
    icon: 0,
  };
  try {
    db.prepare("INSERT INTO apps VALUES(?,?,?)").run(
      app.uid,
      app.id,
      JSON.stringify(app),
    );
    const add = (b, image, beta = false) => {
      const job = {
        uid: app.uid,
        id: String(b),
        status: "已发布",
        release: { id: app.id, b, date: b, beta },
      };
      db.prepare("INSERT INTO jobs VALUES(?,?,?)").run(
        job.id,
        app.uid,
        JSON.stringify(job),
      );
      const dir = join(folder, "artifacts", app.uid, job.id);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "release.zip"), "test");
      if (image) writeFileSync(join(dir, "icon.png"), image);
    };
    add(1, "old");
    add(2);
    const previous =
      "data:image/png;base64," + Buffer.from("old").toString("base64");
    assert.equal(hub.snapshot().state.apps[0].image, previous);
    assert.equal(hub.downloads(false)[0].image, previous);
    add(3, "beta", true);
    assert.equal(hub.downloads(true)[0].image, previous);
    assert.equal(
      hub.downloads(false)[0].image,
      "data:image/png;base64," + Buffer.from("beta").toString("base64"),
    );
  } finally {
    db.close();
  }
});
