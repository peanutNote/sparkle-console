import { validateOrigin } from "../release/agent/origin.mjs";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  cpSync,
  mkdirSync,
  renameSync,
  symlinkSync,
  realpathSync,
  constants,
} from "node:fs";
import { userInfo } from "node:os";
import { join, dirname, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { createServer } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { passwordDigest } from "../server.mjs";

const user = userInfo();
const base = join(user.homedir, "Library/Application Support/SparkleHub");
const label = "com.peanutnote.sparkle-hub";
const agentDir = join(user.homedir, "Library/LaunchAgents");
const daemonDir = "/Library/LaunchDaemons";
const plistName = label + ".plist";
const configFile = join(base, "config.json");
const data = join(base, ".hub");
const current = join(base, "current"),
  previous = join(base, "previous");
const log = join(base, "service.log");
const read = (p) => readFileSync(p, "utf8");
const fail = (m) => {
  throw Error(m);
};
const run = (command, args, opts = {}) =>
  execFileSync(command, args, { stdio: "inherit", ...opts });
const capture = (command, args, opts = {}) =>
  execFileSync(command, args, {
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    ...opts,
  }).trim();
const probe = (cmd, args) =>
  spawnSync(cmd, args, { stdio: "ignore" }).status === 0;
const revision = () =>
  probe("git", ["rev-parse", "--verify", "HEAD"])
    ? capture("git", ["rev-parse", "--short", "HEAD"])
    : "local";
function atomic(path, content) {
  const temp = path + "." + randomUUID();
  writeFileSync(temp, content, { mode: 0o600, flag: "wx" });
  renameSync(temp, path);
}
function point(path, target) {
  const temp = path + "." + randomUUID();
  symlinkSync(target, temp);
  renameSync(temp, path);
}
function check() {
  if (process.platform !== "darwin" || user.uid === 0)
    fail("必须在 macOS 以普通用户部署");
  for (const name of ["notarytool", "stapler", "lipo"]) {
    if (!probe("/usr/bin/xcrun", ["--find", name]))
      fail("找不到 " + name + "，请安装并选择完整的 Xcode。");
  }
  if (!probe("/usr/bin/python3", ["-I", "-c", "import zipfile"]))
    fail("缺少系统 Python 3，请安装 Xcode 命令行工具。");
  console.log(
    "工具检查通过 · Node " +
      process.version +
      " · npm " +
      capture("npm", ["--version"]) +
      " · " +
      user.username,
  );
}
function configure(existing, agent, password) {
  if (existing && agent !== existing.agent) fail("启动模式与原部署不符");
  if (
    !password ||
    Array.from(password).length < 6 ||
    Buffer.byteLength(password) > 1024
  )
    fail("请设置至少 6 个字符且不超过 1024 字节的管理员密码");
  const origin =
    existing?.origin ?? process.env.HUB_PUBLIC_URL?.replace(/\/$/, "");
  validateOrigin(origin);
  if (origin.startsWith("http:"))
    console.warn(
      "内网 HTTP 不加密密码、设备令牌和安装包，仅限可信网络。直接访问时请确认端口为 5174。",
    );
  const profile =
    existing?.profile ?? (process.env.HUB_NOTARY_PROFILE || "sparkle-hub");
  return {
    origin,
    agent,
    profile,
    digest: passwordDigest(password).toString("hex"),
  };
}
export function job(root, agent, owner = user) {
  const logPath = join(root, "service.log");
  return {
    Label: label,
    ...(agent ? {} : { UserName: owner.username }),
    WorkingDirectory: root,
    ProgramArguments: [
      join(root, "current/node"),
      join(root, "current/scripts/managed.mjs"),
      root,
    ],
    EnvironmentVariables: {
      HOME: owner.homedir,
      PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
    },
    RunAtLoad: true,
    KeepAlive: true,
    ThrottleInterval: 10,
    ProcessType: "Background",
    StandardOutPath: logPath,
    StandardErrorPath: logPath,
  };
}
export function render(job) {
  return (
    capture("/usr/bin/plutil", ["-convert", "xml1", "-o", "-", "--", "-"], {
      input: JSON.stringify(job),
    }) + "\n"
  );
}
export function build(root) {
  const name =
    new Date().toISOString().replace(/[:.]/g, "-") + "-" + revision();
  const dir = join(root, "releases", name);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  console.log("准备版本 " + name);
  for (const item of [
    "package.json",
    "package-lock.json",
    "index.html",
    "tsconfig.json",
    "vite.config.ts",
    "serve.mjs",
    "server.mjs",
    "publish.mjs",
    "src",
    "release",
    "scripts",
  ]) {
    cpSync(resolve(item), join(dir, item), {
      recursive: true,
      filter: (src) => !src.endsWith("/__pycache__"),
    });
  }
  symlinkSync(
    process.argv0.startsWith("/")
      ? process.argv0
      : capture("/usr/bin/which", ["node"]),
    join(dir, "node"),
  );
  const opts = { cwd: dir, env: { ...process.env, NODE_ENV: "production" } };
  run("npm", ["ci", "--include=dev", "--no-audit", "--no-fund"], opts);
  run("npm", ["run", "setup:sparkle"], opts);
  run("npm", ["run", "build"], opts);
  run(
    process.execPath,
    ["--input-type=module", "-e", 'await import("./serve.mjs")'],
    opts,
  );
  for (const name of ["generate_keys", "sign_update"])
    run(join(dir, ".hub/bin", name), ["--help"], { ...opts, stdio: "ignore" });
  return dir;
}
function ensureIdle() {
  const path = join(data, "hub.sqlite");
  if (!existsSync(path)) return;
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const active = db
      .prepare(
        "SELECT 1 FROM jobs WHERE json_extract(doc,'$.status') NOT IN ('等待上传','待发布','失败','已发布','已撤回') LIMIT 1",
      )
      .get();
    if (active) fail("当前有任务正在处理，完成后再执行。");
  } finally {
    db.close();
  }
}
function backup() {
  const db = join(data, "hub.sqlite");
  if (!existsSync(db)) return;
  const path = join(
    base,
    "backups",
    new Date().toISOString().replace(/[:.]/g, "-"),
  );
  mkdirSync(path, { recursive: true, mode: 0o700 });
  for (const suffix of ["", "-wal", "-journal"])
    if (existsSync(db + suffix))
      copyFileSync(
        db + suffix,
        join(path, "hub.sqlite" + suffix),
        constants.COPYFILE_EXCL,
      );
  console.log("已停服备份数据库至 " + path);
}
function free() {
  return new Promise((ok, err) => {
    const server = createServer();
    server.once("error", () =>
      err(Error("5174 端口已被占用，请先确认并停止原服务")),
    );
    server.listen(5174, "0.0.0.0", () => server.close(ok));
  });
}
function service(agent) {
  const domain = agent ? "gui/" + user.uid : "system";
  const target = domain + "/" + label;
  const plist = join(agent ? agentDir : daemonDir, plistName);
  const other = join(agent ? daemonDir : agentDir, plistName);
  if (existsSync(other)) fail("另一种启动模式已经安装，请勿同时运行两个服务。");
  const spec = job(base, agent);
  if (existsSync(plist)) {
    const old = JSON.parse(
      capture("/usr/bin/plutil", ["-convert", "json", "-o", "-", plist]),
    );
    if (
      old.Label !== label ||
      old.UserName !== spec.UserName ||
      JSON.stringify(old.ProgramArguments) !==
        JSON.stringify(spec.ProgramArguments)
    )
      fail("已存在其他用户或不同安装目录的同名服务，未进行操作。");
  }
  const privileged = (file, args) =>
    agent ? run(file, args) : run("/usr/bin/sudo", [file, ...args]);
  const ctl = (...args) => privileged("/bin/launchctl", args);
  const loaded = () => probe("/bin/launchctl", ["print", target]);
  const pid = () => {
    if (!loaded()) return "";
    return capture("/bin/launchctl", ["print", target]).match(
      /^\s*pid = (\d+)/m,
    )?.[1];
  };
  const ownsPort = () => {
    const id = pid();
    return (
      !!id &&
      probe("/usr/sbin/lsof", [
        "-nP",
        "-a",
        "-p",
        id,
        "-iTCP:5174",
        "-sTCP:LISTEN",
      ])
    );
  };
  async function stop() {
    if (!loaded()) {
      await free();
      return;
    }
    if (!existsSync(plist)) fail("有同名任务但缺少安装文件，无法确认归属。");
    if (ownsPort()) ensureIdle();
    ctl("bootout", target);
    for (let i = 0; i < 60; i++) {
      if (!loaded()) {
        try {
          await free();
          return;
        } catch {}
      }
      await wait(250);
    }
    fail("原服务仍未停止或端口被占用，请检查 " + log);
  }
  function install() {
    const source = join(base, plistName);
    atomic(source, render(spec));
    run("/usr/bin/plutil", ["-lint", source]);
    if (agent) mkdirSync(agentDir, { recursive: true });
    privileged(
      "/usr/bin/install",
      agent
        ? ["-m", "600", source, plist]
        : ["-o", "root", "-g", "wheel", "-m", "644", source, plist],
    );
  }
  async function healthy() {
    try {
      const r = await fetch("http://127.0.0.1:5174/api/session", {
        signal: AbortSignal.timeout(1500),
        redirect: "error",
      });
      const page = await fetch("http://127.0.0.1:5174/", {
        signal: AbortSignal.timeout(1500),
      });
      return (
        r.status === 401 &&
        page.ok &&
        (await page.text()).includes("Sparkle Hub") &&
        ownsPort()
      );
    } catch {
      return false;
    }
  }
  async function start() {
    if (!loaded()) {
      await free();
      ctl("enable", target);
      ctl("bootstrap", domain, plist);
    }
    for (let i = 0; i < 40; i++) {
      if (await healthy()) {
        console.log("服务已就绪 · " + target + " · PID " + pid());
        return;
      }
      await wait(500);
    }
    fail("服务健康检查失败，请查看 " + log);
  }
  return { start, stop, install, loaded, healthy, plist, target };
}
async function main() {
  process.umask(0o077);
  const action = process.argv[2];
  const password = process.env.HUB_ADMIN_PASSWORD;
  delete process.env.HUB_ADMIN_PASSWORD;
  if (action === "check") {
    check();
    for (const agent of [true, false]) render(job(base, agent));
    console.log("两种 launchd 配置均已通过 plutil 转换检查");
    return;
  }
  if (process.platform !== "darwin" || user.uid === 0)
    fail("请使用 ./deploy.sh 以普通用户执行");
  const config = existsSync(configFile) ? JSON.parse(read(configFile)) : null;
  if (!config && action !== "install") fail("请先执行 ./deploy.sh");
  const agent = process.argv[3] === "--agent" || (config?.agent ?? false);
  if (config && config.agent !== agent)
    fail("已安装系统级服务，不能直接切换启动模式。");
  const svc = service(agent);
  if (action === "status") {
    console.log(
      svc.target,
      svc.loaded() ? "已加载" : "未加载",
      (await svc.healthy()) ? "健康" : "未就绪",
    );
    console.log(
      "当前版本",
      existsSync(current) ? realpathSync(current) : "无",
      "\n服务地址",
      config.origin,
      "\n日志",
      log,
    );
    return;
  }
  if (!agent) run("/usr/bin/sudo", ["-v"]);
  else if (!probe("/bin/launchctl", ["print", "gui/" + user.uid]))
    fail("请先以部署账户登录 macOS 桌面。");
  if (action === "stop") return svc.stop();
  if (action === "start") return svc.start();
  if (action === "restart") {
    await svc.stop();
    return svc.start();
  }
  if (action === "password") {
    const next = configure(config, agent, password);
    await svc.stop();
    atomic(configFile, JSON.stringify(next, null, 2));
    return svc.start();
  }
  if (!["install", "rollback"].includes(action)) fail("不支持的操作");
  check();
  const settings = config ?? configure(null, agent, password);
  if (!svc.loaded()) await free();
  if (
    !config &&
    existsSync(".hub/hub.sqlite") &&
    !existsSync(join(data, "hub.sqlite"))
  )
    fail("发现源码目录已有数据库。请按部署文档先迁移 .hub，避免误建空站。");
  if (action === "rollback" && !existsSync(previous))
    fail("暂无可回退的版本。");
  const old = existsSync(current) ? realpathSync(current) : null;
  const next = action === "rollback" ? realpathSync(previous) : build(base);
  if (
    dirname(next) !== join(base, "releases") ||
    !existsSync(join(next, "node"))
  )
    fail("版本目录或 Node 路径无效");
  console.log(
    "启动方式",
    agent ? "登录后自启" : "开机自启",
    "· 服务用户",
    user.username,
  );
  if (!config) atomic(configFile, JSON.stringify(settings, null, 2));
  if (!existsSync(svc.plist)) svc.install();
  await svc.stop();
  try {
    backup();
    point(current, next);
    await svc.start();
  } catch (e) {
    if (old && old !== next) {
      console.error("切换失败，尝试恢复上个版本");
      await svc.stop();
      point(current, old);
      await svc.start();
    }
    throw e;
  }
  if (old && old !== next) point(previous, old);
  console.log("部署完成 · " + settings.origin + "/admin");
}
if (import.meta.main)
  main().catch((e) => {
    console.error("部署失败：" + e.message);
    process.exitCode = 1;
  });
