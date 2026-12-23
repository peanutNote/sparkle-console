import { parsePem } from "./release/pem.ts";
import { DatabaseSync } from "node:sqlite";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { resolve, join } from "node:path";
import {
  mkdirSync,
  rmSync,
  createWriteStream,
  createReadStream,
  existsSync,
  readFileSync,
  statSync,
} from "node:fs";
import { pipeline } from "node:stream/promises";
import { catalog, feed, compareBuild, modes, day } from "./src/data.ts";
import * as native from "./release/mac.ts";
import { buildSkill } from "./release/skill.ts";
import { check } from "./release/shared.ts";

const hash = (s) => createHash("sha256").update(s).digest("hex");
const secret = () => randomBytes(32).toString("hex");
const max = 512 * 1024 * 1024;
const clean = (s, n) =>
  typeof s === "string" &&
  s.trim() &&
  s.length <= n &&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/.test(s);
const ready = "待发布";
export function createHub({ origin, folder = resolve(".hub"), mac = native }) {
  const root = join(folder, "artifacts");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(folder, "hub.sqlite"));
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS apps(uid TEXT PRIMARY KEY,id TEXT UNIQUE COLLATE NOCASE,doc TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,uid TEXT REFERENCES apps ON DELETE CASCADE,doc TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY,uid TEXT REFERENCES apps ON DELETE CASCADE,name TEXT,code TEXT,deadline INTEGER,secret TEXT,token TEXT,status TEXT);
 CREATE TABLE IF NOT EXISTS logs(uid TEXT REFERENCES apps ON DELETE CASCADE,line TEXT);
 CREATE TABLE IF NOT EXISTS counts(uid TEXT REFERENCES apps ON DELETE CASCADE,date TEXT,channel TEXT,n INTEGER,PRIMARY KEY(uid,date,channel));`);
  const sql = (s) => db.prepare(s);
  const docs = (s, ...args) =>
    sql(s)
      .all(...args)
      .map((r) => JSON.parse(r.doc));
  // 旧应用仅有凭据名称，不据此推断已启用公证。
  const apps = () =>
    docs("SELECT doc FROM apps ORDER BY rowid DESC").map((app) => ({
      ...app,
      notarize: app.notarize === true,
    }));
  const jobs = (uid) =>
    uid
      ? docs("SELECT doc FROM jobs WHERE uid=? ORDER BY rowid DESC", uid)
      : docs("SELECT doc FROM jobs ORDER BY rowid DESC");
  const save = (a) =>
    sql("UPDATE apps SET doc=? WHERE uid=?").run(JSON.stringify(a), a.uid);
  const put = (j) =>
    sql(
      "INSERT INTO jobs VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET doc=excluded.doc",
    ).run(j.id, j.uid, JSON.stringify(j));
  const log = (a, msg) =>
    sql("INSERT INTO logs VALUES(?,?)").run(
      a.uid,
      new Date().toLocaleString() + " · " + a.name + " · " + msg,
    );
  const dir = (a, j) => join(root, a.uid, j?.id || "");
  const busy = new Set();
  const get = (uid, remove = false) => {
    const a = apps().find((x) => x.uid === uid);
    check(a && (!a.deleting || remove), "应用不存在或正在清理");
    return a;
  };
  const job = (a, id) => {
    const j = jobs(a.uid).find((x) => x.id === id);
    check(j, "任务不存在");
    return j;
  };
  const releases = (list) =>
    list
      .flatMap((j) => (j.release ? [j.release] : []))
      .sort((a, b) => b.date - a.date);
  const host = origin + "/feeds";
  const profile = process.env.HUB_NOTARY_PROFILE || "sparkle-hub";
  function expire() {
    sql("DELETE FROM devices WHERE token IS NULL AND deadline<=?").run(
      Date.now(),
    );
  }
  // 任务按新到旧排列，仅在同一应用已发布的版本中查找图标。
  function appImage(uid, tasks) {
    for (const task of tasks) {
      if (task.uid !== uid || !task.release) continue;
      const file = join(dir({ uid }, task), "icon.png");
      if (existsSync(file) && statSync(file).size)
        return "data:image/png;base64," + readFileSync(file).toString("base64");
    }
  }
  function snapshot() {
    expire();
    const list = apps(),
      tasks = jobs(),
      counts = {};
    for (const j of tasks)
      if (j.status === "等待上传" && Date.now() - j.created >= 3600000) {
        j.status = "失败";
        j.error = "等待上传超时，请重新创建任务";
        put(j);
      }
    for (const row of sql("SELECT * FROM counts WHERE date>=?").all(
      new Date(Date.now() - 29 * day).toISOString().slice(0, 10),
    )) {
      const a = list.find((x) => x.uid === row.uid);
      for (const i of [-1, a.icon]) {
        const k = [row.date, i, row.channel].join("/");
        counts[k] = (counts[k] || 0) + row.n;
      }
    }
    for (const a of list) {
      a.busy = busy.has(a.uid);
      if (!a.deleting) a.image = appImage(a.uid, tasks);
    }
    return {
      live: true,
      local: host,
      revision: 0,
      counts,
      state: {
        host,
        apps: list,
        items: releases(tasks),
        logs: sql("SELECT line FROM logs ORDER BY rowid DESC")
          .all()
          .map((x) => x.line),
      },
      jobs: tasks,
      devices: sql(
        "SELECT id,uid,name,code,status,deadline FROM devices",
      ).all(),
      tools: mac.tools,
      profile,
    };
  }
  async function locked(a, run) {
    check(!busy.has(a.uid), "应用正在处理任务，请稍后重试");
    busy.add(a.uid);
    try {
      return await run();
    } finally {
      busy.delete(a.uid);
    }
  }
  async function verify(a, probe = false) {
    check(
      a.feed === host + "/" + a.id + "/appcast.xml",
      "服务地址变更，请恢复原 HUB_PUBLIC_URL",
    );
    try {
      const c = await mac.certificate(a.cert.hash, dir(a), probe);
      if (a.warning) {
        delete a.warning;
        save(a);
      }
      return c;
    } catch (e) {
      a.warning = e.message;
      save(a);
      throw e;
    }
  }
  async function audit() {
    for (const { uid } of apps()) {
      const a = apps().find((x) => x.uid === uid);
      if (a && !a.deleting && !busy.has(uid))
        await locked(a, () => verify(a)).catch(() => {});
    }
  }
  for (const j of jobs())
    if (!["等待上传", ready, "失败", "已发布", "已撤回"].includes(j.status)) {
      j.status = "失败";
      if (j.notaryStatus === "处理中") j.notaryStatus = "已中断";
      j.error = "服务重启，请重新上传";
      put(j);
    }
  void audit();
  setInterval(audit, day).unref();
  function options(b, previous) {
    check(
      ["server", "client"].includes(b.signing) &&
        ["stable", "beta"].includes(b.channel) &&
        modes.includes(b.mode),
      "请选择签名方式、渠道和策略",
    );
    const notarize =
      b.notarize === undefined ? (previous?.notarize ?? false) : b.notarize;
    check(typeof notarize === "boolean", "公证设置无效");
    const name = notarize ? b.profile : (previous?.profile ?? profile);
    if (notarize) {
      check(
        typeof name === "string" &&
          /^[\p{L}\d_. ][\p{L}\d_. -]{0,79}$/u.test(name) &&
          name.trim(),
        "请输入有效的公证凭据名称",
      );
    }
    return {
      notarize,
      profile: name,
      signing: b.signing,
      channel: b.channel,
      mode: b.mode,
    };
  }
  async function removeResources(a) {
    check(
      a.account === "sparkle-hub-" + a.uid && /^[a-f0-9-]{36}$/.test(a.uid),
      "应用目录或密钥标识异常",
    );
    await mac.dropKey(a.account);
    rmSync(dir(a), { recursive: true, force: true });
    sql("DELETE FROM apps WHERE uid=?").run(a.uid);
  }
  async function admin(path, b) {
    if (path === "certificates")
      return {
        certs: (await mac.identities()).map(
          ({ hash, name, team, expires }) => ({ hash, name, team, expires }),
        ),
      };
    if (path === "create") {
      check(
        clean(b.name, 80) &&
          !/[\r\n]/.test(b.name) &&
          /^[a-z\d-]+(?:\.[a-z\d-]+)+$/i.test(b.id) &&
          b.id.length <= 180,
        "请检查应用名称与 Bundle ID",
      );
      check(mac.tools, "请在发布机安装 Sparkle 工具并配置 SPARKLE_BIN");
      const keySource = b.keySource ?? "generate";
      check(
        keySource === "generate" || keySource === "pem",
        "请选择 Sparkle 密钥来源",
      );
      check(
        keySource === "pem" ||
          !("pem" in b || "passphrase" in b || "expectedKey" in b),
        "导入私钥时请选择导入模式",
      );
      const material =
        keySource === "pem"
          ? parsePem(b.pem, b.passphrase, b.expectedKey)
          : undefined;
      const uid = randomUUID();
      const a = {
        uid,
        keySource,
        name: b.name.trim(),
        id: b.id,
        icon: Math.max(-1, ...apps().map((x) => x.icon)) + 1,
        account: "sparkle-hub-" + uid,
        feed: host + "/" + b.id + "/appcast.xml",
        ...options(b),
      };
      check(
        !sql("SELECT uid FROM apps WHERE id=?").get(a.id) &&
          a.name !== "全部应用" &&
          !apps().some((x) => x.name.toLowerCase() === a.name.toLowerCase()),
        "应用名称或 Bundle ID 已存在",
      );
      mkdirSync(dir(a), { mode: 0o700 });
      try {
        a.cert = await mac.certificate(b.hash, dir(a), true);
        check(
          !sql("SELECT uid FROM apps WHERE id=?").get(a.id) &&
            a.name !== "全部应用" &&
            !apps().some((x) => x.name.toLowerCase() === a.name.toLowerCase()),
          "应用名称或 Bundle ID 已存在",
        );
        a.icon = Math.max(-1, ...apps().map((x) => x.icon)) + 1;
        a.deleting = true;
        sql("INSERT INTO apps VALUES(?,?,?)").run(uid, a.id, JSON.stringify(a));
      } catch (e) {
        rmSync(dir(a), { recursive: true, force: true });
        throw e;
      }
      return locked(a, async () => {
        try {
          a.key = await mac.createKey(a.account, material);
          a.deleting = false;
          save(a);
        } catch (e) {
          // 新账户名仅属于本次创建。清理中断时保留停用记录，管理员可重试。
          try {
            await removeResources(a);
          } catch {
            throw Error(
              "密钥配置失败，清理未完成。请解锁发布机钥匙串后在应用管理中重试删除。",
            );
          }
          throw e;
        }
        log(a, material ? "创建应用 · 导入已有 Sparkle 私钥" : "创建应用");
        return { uid };
      });
    }
    const a = get(b.uid, path === "delete");
    if (path === "delete")
      return locked(a, async () => {
        check(b.confirm === a.id, "请完整输入 Bundle ID");
        // 先持久化停用标记。外部资源清理失败时保留可重试记录。
        a.deleting = true;
        save(a);
        await removeResources(a);
        return {};
      });
    if (path === "configure")
      return locked(a, async () => {
        const o = options(b, a);
        const cert = await mac.certificate(b.hash, dir(a), true);
        Object.assign(a, o, { cert, warning: undefined });
        save(a);
        log(a, "更新发布配置");
        return {};
      });
    if (path === "skill") {
      check(
        a.feed === host + "/" + a.id + "/appcast.xml",
        "请先恢复应用原有的 HUB_PUBLIC_URL",
      );
      const { slug, bytes } = buildSkill(a, origin, b);
      return {
        filename: slug + ".zip",
        data: Buffer.from(bytes).toString("base64"),
      };
    }
    if (path === "approve" || path === "revoke") {
      expire();
      const r =
        path === "approve"
          ? sql(
              "UPDATE devices SET status='待领取' WHERE uid=? AND id=? AND code=? AND status='待批准'",
            ).run(a.uid, b.device, b.code)
          : sql("DELETE FROM devices WHERE uid=? AND id=?").run(
              a.uid,
              b.device,
            );
      check(r.changes, "设备已失效");
      log(a, path === "approve" ? "批准设备" : "撤销设备");
      return {};
    }
    if (path === "publish") return publish(a, job(a, b.job), b.confirm);
    if (path === "withdraw") {
      const j = jobs(a.uid).find(
        (x) => x.release?.b === b.build && x.release && !x.release.off,
      );
      check(j, "版本已撤回或不存在");
      j.release.off = true;
      j.status = "已撤回";
      put(j);
      log(a, "撤回 " + b.build);
      return {};
    }
    throw Error("不支持此操作");
  }
  function increasing(a, j) {
    check(
      releases(jobs(a.uid)).every((r) => compareBuild(j.meta.b, r.b) > 0),
      "Build 必须高于所有历史版本，包括已撤回版本",
    );
  }
  async function publish(a, j, confirm, device) {
    return locked(a, async () => {
      check(confirm === true && j.status === ready, "请先确认待发布任务");
      check(
        a.cert.hash === j.hash && a.signing === j.signing,
        "签名配置已变更，请重新上传",
      );
      // 旧版待发布任务必经公证，可沿用；开启公证后不得发布跳过公证的包。
      check(
        !a.notarize || j.notarize !== false,
        "已开启 Apple 公证，请重新上传",
      );
      increasing(a, j);
      const file = join(dir(a, j), "release.zip");
      const proof = mac.proof(file, a.key, j.proof.sig);
      check(
        proof.sha256 === j.proof.sha256 && proof.size === j.proof.size,
        "安装包摘要不匹配",
      );
      await verify(a, true);
      if (device) authorized(a, device);
      j.release = {
        ...j.meta,
        ...j.proof,
        notaryStatus: j.notaryStatus,
        id: a.id,
        notes: j.notes,
        mode: j.mode,
        beta: j.channel === "beta",
        date: Date.now(),
        url: host + "/" + a.id + "/download/" + j.meta.b,
      };
      j.status = "已发布";
      put(j);
      log(a, "发布 " + j.meta.v + " (" + j.meta.b + ")");
      return { feed: a.feed, release: job(a, j.id).release };
    });
  }
  function authorized(a, token) {
    const d = sql("SELECT id FROM devices WHERE uid=? AND token=?").get(
      a.uid,
      hash(token),
    );
    check(d, "设备未授权或已撤销");
    return d.id;
  }
  let queue = Promise.resolve();
  async function upload(a, j, req, token) {
    const size = Number(req.headers["content-length"]);
    check(
      req.headers["content-type"] === "application/zip" &&
        size > 0 &&
        size <= max,
      "上传 ZIP 不能超过 512 MiB",
    );
    check(
      j.status === "等待上传" && Date.now() - j.created < 3600000,
      "请重新创建上传任务",
    );
    check(!busy.has(a.uid), "应用正在处理任务");
    busy.add(a.uid);
    const stage = (status, fields) => {
      Object.assign(j, fields, { status });
      j.events.push(stamp(status));
      put(j);
    };
    const fail = (e) => {
      if (j.notaryStatus === "处理中") j.notaryStatus = "公证或装订失败";
      stage("失败", { error: e.message });
      busy.delete(a.uid);
    };
    try {
      stage("上传中");
      const folder = dir(a, j);
      mkdirSync(folder, { mode: 0o700 });
      await pipeline(
        req,
        createWriteStream(join(folder, "input.zip"), { flags: "wx" }),
      );
      stage("排队中");
      queue = queue.then(async () => {
        try {
          authorized(a, token);
          stage("校验中", {
            hash: a.cert.hash,
            signing: a.signing,
            notarize: a.notarize,
          });
          const { path, meta } = await mac.inspect(folder, a, max);
          j.meta = meta;
          increasing(a, j);
          authorized(a, token);
          const proof = await mac.processApp(folder, path, a, stage);
          authorized(a, token);
          stage(ready, { proof });
        } catch (e) {
          fail(e);
        } finally {
          busy.delete(a.uid);
        }
      });
      return { id: j.id };
    } catch (e) {
      fail(e);
      throw e;
    }
  }
  const stamp = (s) => new Date().toLocaleString() + " · " + s;
  async function agent(req, path) {
    const [, prefix, uid, action, id] = path.split("/");
    check(
      prefix === "agent" && req.method === "POST" && !req.headers.origin,
      "仅支持 Agent 请求",
    );
    let b = {};
    if (action !== "upload") {
      check(req.headers["content-type"] === "application/json", "需要 JSON");
      let raw = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        raw += chunk;
        check(raw.length <= 65536, "更新说明过长");
      }
      b = JSON.parse(raw);
    }
    const a = get(uid);
    expire();
    if (action === "pair") {
      check(clean(b.name, 60) && !/[\r\n]/.test(b.name), "设备名称无效");
      check(
        sql("SELECT count(*) n FROM devices WHERE uid=? AND token IS NULL").get(
          uid,
        ).n < 10,
        "待配对设备过多",
      );
      const key = secret(),
        code = randomBytes(5).toString("hex").toUpperCase();
      sql("INSERT INTO devices VALUES(?,?,?,?,?,?,NULL,'待批准')").run(
        randomUUID(),
        uid,
        b.name,
        code,
        Date.now() + 600000,
        hash(key),
      );
      return { code, secret: key };
    }
    if (action === "claim") {
      const d = sql("SELECT * FROM devices WHERE uid=? AND secret=?").get(
        uid,
        hash(b.secret),
      );
      check(d, "授权已失效");
      if (d.status !== "待领取") return {};
      const token = secret();
      sql(
        "UPDATE devices SET token=?,secret=NULL,code=NULL,status='已授权' WHERE id=?",
      ).run(hash(token), d.id);
      return { token };
    }
    const token =
      req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1] || "";
    const device = authorized(a, token);
    if (action === "info")
      return {
        app: a,
        versions: jobs(uid)
          .filter((j) => j.release)
          .sort((a, b) => b.release.date - a.release.date)
          .map((j) => ({ build: j.meta.b, git: j.git, off: j.release.off })),
      };
    if (action === "prepare")
      return locked(a, async () => {
        const channel = b.channel ?? a.channel,
          mode = b.mode ?? a.mode;
        check(
          clean(b.notes, 32000) && (!b.git || /^[a-f\d]{40,64}$/i.test(b.git)),
          "请检查更新说明与提交哈希",
        );
        options({ ...a, channel, mode });
        await verify(a);
        authorized(a, token);
        const id = randomUUID();
        put({
          id,
          uid,
          device,
          created: Date.now(),
          events: [stamp("等待上传")],
          status: "等待上传",
          notes: b.notes,
          git: b.git,
          channel,
          mode,
        });
        return { id };
      });
    const j = job(a, action === "upload" ? id : b.job);
    check(j.device === device, "无权操作此任务");
    if (action === "upload") return upload(a, j, req, token);
    if (action === "status") return j;
    if (action === "publish") return publish(a, j, b.confirm, token);
    throw Error("无效请求");
  }
  function download(req, res, path) {
    const m = path.match(
      /^\/feeds\/([a-zA-Z\d.-]+)\/(?:appcast\.xml|download\/([\d.]+))$/,
    );
    const a = m && apps().find((x) => x.id === m[1] && !x.deleting);
    if (!a || !["GET", "HEAD"].includes(req.method))
      return res.writeHead(404).end();
    const list = jobs(a.uid);
    res.setHeader("Cache-Control", "no-store");
    if (!m[2])
      return res
        .writeHead(200, { "Content-Type": "application/xml;charset=utf-8" })
        .end(feed(a, releases(list)));
    const j = list.find((x) => x.release?.b === m[2] && !x.release.off);
    if (!j) return res.writeHead(404).end();
    const file = join(dir(a, j), "release.zip"),
      size = statSync(file).size;
    const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    const start = Number(range?.[1] || 0),
      end = Math.min(Number(range?.[2] || size - 1), size - 1);
    if (start > end)
      return res.writeHead(416, { "Content-Range": "bytes */" + size }).end();
    if (range)
      res.setHeader("Content-Range", "bytes " + start + "-" + end + "/" + size);
    res.writeHead(range ? 206 : 200, {
      "Content-Type": "application/zip",
      "Accept-Ranges": "bytes",
      "Content-Length": end - start + 1,
      "Content-Disposition": 'attachment; filename="' + a.id + '.zip"',
    });
    if (req.method === "HEAD") return res.end();
    if (!start)
      sql(
        "INSERT INTO counts VALUES(?,?,?,1) ON CONFLICT(uid,date,channel) DO UPDATE SET n=n+1",
      ).run(a.uid, new Date().toISOString().slice(0, 10), j.channel);
    createReadStream(file, { start, end })
      .on("error", () => res.destroy())
      .pipe(res);
  }
  function downloads(stable) {
    const published = jobs().filter(
      (j) => j.release && !j.release.off && (!stable || !j.release.beta),
    );
    const byVersion = new Map(
      published.map((j) => [j.release.id + "/" + j.release.b, j]),
    );
    return catalog(apps(), releases(published), stable).flatMap((item) => {
      const task = byVersion.get(item.id + "/" + item.b);
      const folder = dir({ uid: task.uid }, task);
      if (!existsSync(join(folder, "release.zip"))) return [];
      const image = appImage(task.uid, published);
      return [{ ...item, image }];
    });
  }
  return { snapshot, admin, agent, download, downloads };
}
