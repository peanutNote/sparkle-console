import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { extname } from "node:path";
import { createApi } from "./server.mjs";
import { networkInterfaces } from "node:os";

const testing = process.env.HUB_TEST_MODE === "1";
const port = testing ? 5195 : 5174;
const host = testing ? "127.0.0.1" : "0.0.0.0";
// 监听地址不能直接写入更新源，优先选择物理网卡的私网 IPv4。
const addresses = Object.entries(networkInterfaces())
  .filter(([name]) => !/^(utun|tun|tap|bridge|docker|veth)/.test(name))
  .flatMap(([, entries]) => entries ?? [])
  .filter((entry) => entry.family === "IPv4" && !entry.internal);
const lan = addresses.find(({ address }) =>
  /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(address),
)?.address;
const origin = `http://${(!testing && lan) || "127.0.0.1"}:${port}`;
if (!existsSync("dist/index.html")) throw Error("请先运行 npm run build");
const api = createApi({
  live: true,
  local: origin + "/feeds",
});
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
};
const server = createServer(async (req, res) => {
  try {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Frame-Options", "DENY");
    await api(req, res, () => {
      const path = req.url.split("?")[0];
      const resource = path === "/" ? "/index.html" : path;
      if (
        !["GET", "HEAD"].includes(req.method) ||
        !(resource === "/index.html" || /^\/assets\/[\w.-]+$/.test(resource)) ||
        !existsSync("dist" + resource)
      )
        return res.writeHead(404).end();
      const bytes = readFileSync("dist" + resource);
      res.writeHead(200, {
        "Content-Type": types[extname(resource)] ?? "application/octet-stream",
        "Cache-Control":
          resource === "/index.html"
            ? "no-cache"
            : "public,max-age=31536000,immutable",
      });
      res.end(bytes);
    });
  } catch {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});
server.on("error", (e) => {
  console.error(
    e.code === "EADDRINUSE"
      ? "5174 已被占用，请运行 npm run status"
      : e.message,
  );
  process.exitCode = 1;
});
server.listen(port, host, () =>
  console.log(`Sparkle Hub 发布服务 ${origin}  按 Ctrl+C 停止`),
);
