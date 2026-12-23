import { validateOrigin } from "./release/agent/origin.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { extname } from "node:path";
import { createApi } from "./server.mjs";
import { createHub } from "./publish.mjs";
if (import.meta.main) start();
export function start(options = {}) {
  const testing = process.env.HUB_TEST_MODE === "1";
  const port = testing ? 5195 : 5174;
  const host = testing ? "127.0.0.1" : "0.0.0.0";
  const origin =
    options.origin ||
    process.env.HUB_PUBLIC_URL?.replace(/\/$/, "") ||
    "http://127.0.0.1:" + port;
  const local = origin === "http://127.0.0.1:" + port;
  validateOrigin(origin, { loopback: local });
  if (!local && !options.adminDigest && !process.env.HUB_ADMIN_PASSWORD)
    throw Error("远程发布必须配置独立的管理员密码 HUB_ADMIN_PASSWORD");
  if (!existsSync("dist/index.html")) throw Error("请先运行 npm run build");
  const api = createApi({
    live: true,
    adminDigest: options.adminDigest,
    hub: createHub({ ...options, origin }),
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
        const resource = ["/", "/admin", "/downloads"].includes(path)
          ? "/index.html"
          : path;
        if (
          !["GET", "HEAD"].includes(req.method) ||
          !(
            resource === "/index.html" || /^\/assets\/[\w.-]+$/.test(resource)
          ) ||
          !existsSync("dist" + resource)
        )
          return res.writeHead(404).end();
        const bytes = readFileSync("dist" + resource);
        res.writeHead(200, {
          "Content-Type":
            types[extname(resource)] ?? "application/octet-stream",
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
}
