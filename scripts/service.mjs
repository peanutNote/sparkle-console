import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
const root = realpathSync(process.cwd());
const target = process.argv[2] ?? "status";
const ports = { demo: 5173, app: 5174, preview: 4173 };
function run(file, args) {
  try {
    return execFileSync(file, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch (error) {
    if (error.status === 1) return "";
    throw error;
  }
}
function listener(kind) {
  const port = ports[kind];
  const raw = run("lsof", ["-nP", "-t", "-iTCP:" + port, "-sTCP:LISTEN"]);
  if (!raw) return null;
  if (!/^\d+$/.test(raw)) return false;
  const cwd = run("lsof", ["-a", "-p", raw, "-d", "cwd", "-Fn"])
    .split("\n")
    .find((l) => l.startsWith("n"))
    ?.slice(1);
  const cmd = run("ps", ["-p", raw, "-o", "command="]);
  const match =
    kind === "app"
      ? /\bnode\s+(?:\S+\/)?serve\.mjs$/.test(cmd)
      : cmd.includes("/node_modules/.bin/vite") &&
        cmd.includes(" preview") === (kind === "preview");
  return cwd === root && match ? Number(raw) : false;
}
for (const [kind, port] of Object.entries(ports)) {
  if (target !== "status" && target !== kind) continue;
  const pid = listener(kind);
  const label = kind + " http://127.0.0.1:" + port;
  if (!pid) {
    console.log(
      label,
      pid === null ? "未运行" : "不属于本项目或无法确认，未操作",
    );
    continue;
  }
  if (target === "status") {
    console.log(label, "运行中 PID", pid);
    continue;
  }
  if (listener(kind) !== pid) throw Error("监听进程已改变，未操作");
  process.kill(pid, "SIGTERM");
  for (let i = 0; i < 30 && listener(kind) === pid; i++) await wait(100);
  if (listener(kind) === pid) throw Error("服务仍然运行，请检查启动终端");
  console.log(label, "已停止");
}
