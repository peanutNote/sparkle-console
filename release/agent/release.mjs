import { validateOrigin } from "./origin.mjs";
import { execFileSync } from "node:child_process";
import {
  readFileSync,
  realpathSync,
  statSync,
  createReadStream,
  mkdtempSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
const config = JSON.parse(
  readFileSync(new URL("../config/application.json", import.meta.url)),
);
const { origin, uid, id, feed, key } = config;
const [op, arg, notesPath, ...opts] = process.argv.slice(2);
const keychain = (verb, input) =>
  execFileSync(
    "/usr/bin/swift",
    [fileURLToPath(new URL("keychain.swift", import.meta.url)), verb, uid],
    { input, encoding: "utf8" },
  ).trim();
validateOrigin(origin, { loopback: true });
if (origin.startsWith("http:") && !origin.startsWith("http://127.0.0.1:"))
  console.warn(
    "当前 Skill 通过内网 HTTP 连接，设备令牌和上传内容未加密，请仅在可信网络使用。",
  );
async function call(action, params = {}, token, archive) {
  const headers = {
    "Content-Type": archive ? "application/zip" : "application/json",
  };
  if (token) headers.Authorization = "Bearer " + token;
  if (archive) headers["Content-Length"] = String(statSync(archive).size);
  const r = await fetch(origin + "/agent/" + uid + "/" + action, {
    method: "POST",
    headers,
    redirect: "error",
    duplex: "half",
    body: archive ? createReadStream(archive) : JSON.stringify(params),
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "请求失败 " + r.status);
  return data;
}
async function main() {
  if (op === "forget") {
    keychain("forget");
    return;
  }
  if (op === "pair") {
    const pairing = await call("pair", { name: config.device });
    console.log(
      "请在平台的设备授权中核对并批准",
      id,
      config.device,
      pairing.code,
    );
    for (let i = 0; i < 120; i++) {
      await sleep(5000);
      const result = await call("claim", { secret: pairing.secret });
      if (result.token) {
        keychain("save", result.token);
        console.log("设备已授权");
        return;
      }
    }
    throw Error("配对超时，请重新申请");
  }
  const token = keychain("read");
  if (op === "upload") {
    if (!arg || !notesPath)
      throw Error(
        "用法：upload 应用.app 更新说明.md [--beta|--stable] [--phased|--critical|--full]",
      );
    const app = realpathSync(arg);
    if (!app.endsWith(".app") || !statSync(app).isDirectory())
      throw Error("需要一个 .app 目录");
    const info = JSON.parse(
      execFileSync(
        "/usr/bin/plutil",
        ["-convert", "json", "-o", "-", join(app, "Contents/Info.plist")],
        { encoding: "utf8" },
      ),
    );
    if (
      info.CFBundleIdentifier !== id ||
      info.SUFeedURL !== feed ||
      info.SUPublicEDKey !== key
    )
      throw Error(
        "Bundle ID、SUFeedURL 或 SUPublicEDKey 与应用配置不匹配，请核对后重新构建",
      );
    const notes = readFileSync(notesPath, "utf8").trim();
    if (!notes) throw Error("更新说明不能为空");
    const git = opts.find((v) => v.startsWith("--commit="))?.slice(9);
    const archive = join(
      mkdtempSync(join(tmpdir(), "sparkle-release-")),
      "upload.zip",
    );
    execFileSync("/usr/bin/ditto", [
      "-c",
      "-k",
      "--norsrc",
      "--keepParent",
      app,
      archive,
    ]);
    const job = await call(
      "prepare",
      {
        notes,
        git,
        channel: opts.includes("--beta")
          ? "beta"
          : opts.includes("--stable")
            ? "stable"
            : undefined,
        mode: opts.includes("--phased")
          ? "分阶段发布"
          : opts.includes("--critical")
            ? "关键更新"
            : opts.includes("--full")
              ? "全量发布"
              : undefined,
      },
      token,
    );
    console.log("任务", job.id);
    return call("upload/" + job.id, {}, token, archive);
  }
  if (op === "info") return call("info", {}, token);
  if (op === "status" || op === "publish") {
    if (!arg) throw Error("缺少任务 ID");
    if (op === "publish" && notesPath !== "--confirm")
      throw Error("请核对任务并取得发布确认后传入 --confirm");
    const result = await call(
      op,
      { job: arg, confirm: op === "publish" },
      token,
    );
    if (op === "publish") {
      try {
        const response = await fetch(feed, {
          redirect: "error",
          cache: "no-store",
          signal: AbortSignal.timeout(15000),
        });
        const xml = await response.text();
        if (
          !response.ok ||
          !xml.includes('sparkle:edSignature="' + result.release.sig + '"')
        )
          throw Error();
        result.verified = true;
      } catch {
        result.warning =
          "发布已写入，但客户端地址回读未通过。请检查反向代理与缓存，不要重复提交。";
      }
    }
    return result;
  }
  throw Error("可用命令：pair / info / upload / status / publish / forget");
}
main()
  .then((value) => {
    if (value) console.log(JSON.stringify(value, null, 2));
  })
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
