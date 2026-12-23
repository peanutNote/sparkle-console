import { catalog, initial } from "./src/data.ts";
import { randomBytes, scrypt, scryptSync, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { resolve } from "node:path";

const salt = "sparkle-hub:local-default:v1";
export const passwordDigest = (password) => scryptSync(password, salt, 64);
const defaultDigest = process.env.HUB_ADMIN_PASSWORD
  ? passwordDigest(process.env.HUB_ADMIN_PASSWORD)
  : Buffer.from(
      "992c3bf6e178b8c972a5d80ea7866242172c375f8fcc26493f43f655da9015fdd343fe2cc2739cc8b6094c3c01063da0d0e9aa033c11f470d91e6feb4aca1064",
      "hex",
    );
const derive = promisify(scrypt);
const lifetime = 8 * 3600;
export function createApi({
  live = false,
  adminDigest,
  hub,
  folder = resolve(".hub"),
} = {}) {
  const expected = adminDigest ?? defaultDigest;
  const file = resolve(folder, "state.json");
  const cookieName = live ? "sparkle_publish" : "hub_session";
  const testing = process.env.HUB_TEST_MODE === "1";
  const sessions = new Map();
  let attempts = [];
  let record = {
    revision: 0,
    state: null,
  };
  if (!testing && !live) {
    try {
      record = JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  function valid(state) {
    return (
      state &&
      Array.isArray(state.apps) &&
      state.apps.every(
        (a) =>
          a &&
          typeof a.name === "string" &&
          typeof a.id === "string" &&
          Number.isInteger(a.icon),
      ) &&
      Array.isArray(state.items) &&
      state.items.every(
        (r) =>
          r &&
          state.apps.some((a) => a.id === r.id) &&
          ["v", "url", "sig", "min", "notes", "mode"].every(
            (k) => typeof r[k] === "string",
          ) &&
          (Number.isInteger(r.b) || typeof r.b === "string"),
      ) &&
      Array.isArray(state.logs) &&
      state.logs.every((l) => typeof l === "string") &&
      typeof state.host === "string" &&
      state.host.startsWith("https://")
    );
  }
  function persist(next) {
    if (!testing && !live) {
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      writeFileSync(file + ".tmp", JSON.stringify(next), { mode: 0o600 });
      renameSync(file + ".tmp", file);
    }
    record = next;
  }
  return async function api(req, res, next) {
    const path = req.url.split("?")[0];
    if (live && path.startsWith("/feeds/")) return hub.download(req, res, path);

    const send = (code, value = {}) => {
      res.writeHead(code, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(value));
    };
    if (live && path.startsWith("/agent/")) {
      try {
        return send(200, await hub.agent(req, path));
      } catch (e) {
        return send(400, { error: e.message });
      }
    }
    if (!path.startsWith("/api/")) return next();
    if (
      req.method === "GET" &&
      ["/api/downloads", "/api/downloads/stable"].includes(path)
    ) {
      const stable = path.endsWith("/stable");
      // 演示站只展示内置示例，避免公开管理员填写的预览数据。
      return send(200, {
        live,
        items: live
          ? hub.downloads(stable)
          : catalog(initial.apps, initial.items, stable),
      });
    }
    if (
      live &&
      !adminDigest &&
      !process.env.HUB_ADMIN_PASSWORD &&
      (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
        req.socket.remoteAddress,
      ) ||
        !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host))
    )
      return send(path === "/api/session" ? 401 : 400, {
        error: "远程管理需在服务端设置 HUB_ADMIN_PASSWORD",
      });
    const token = req.headers.cookie
      ?.split(/; */)
      .find((c) => c.startsWith(cookieName + "="))
      ?.slice(cookieName.length + 1);
    const secure =
      req.socket.encrypted || req.headers.origin?.startsWith("https://");
    const cookie = (value, age) =>
      res.setHeader(
        "Set-Cookie",
        `${cookieName}=${value}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${age}${secure ? "; Secure" : ""}`,
      );
    const now = Date.now();
    for (const [key, end] of sessions) if (end <= now) sessions.delete(key);
    if (req.headers["sec-fetch-site"] === "cross-site") return send(403);
    if (req.method === "GET" && path === "/api/session")
      return send(sessions.has(token) ? 200 : 401, {
        expires: sessions.get(token),
      });
    if (path !== "/api/login" && !sessions.has(token)) return send(401);
    if (req.method === "GET" && path === "/api/workspace")
      return send(200, live ? hub.snapshot() : record);
    if (
      req.method !== "POST" ||
      req.headers["content-type"] !== "application/json" ||
      !["http://" + req.headers.host, "https://" + req.headers.host].includes(
        req.headers.origin,
      )
    )
      return send(403);
    const isCreate = live && path === "/api/create";
    const loopback =
      ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
        req.socket.remoteAddress,
      ) && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host);
    const trusted =
      loopback ||
      req.socket.encrypted ||
      (req.headers.origin?.startsWith("https://") &&
        req.headers.origin === process.env.HUB_PUBLIC_URL?.replace(/\/$/, ""));
    let body;
    try {
      let raw = "";
      req.setEncoding("utf8");
      for await (const part of req) {
        raw += part;
        if (
          raw.length >
          (path === "/api/workspace" ? 2000000 : isCreate ? 24576 : 4096)
        )
          return send(413);
      }
      body = JSON.parse(raw);
      if (!body || typeof body !== "object") return send(400);
    } catch {
      return send(400);
    }
    if (
      isCreate &&
      !trusted &&
      (body.keySource === "pem" || "pem" in body || "passphrase" in body)
    )
      return send(400, {
        error: "远程导入请使用 HUB_PUBLIC_URL 配置的 HTTPS 地址",
      });
    if (path === "/api/login") {
      attempts = attempts.filter((t) => t > now - 60000);
      if (attempts.length >= 10) return send(429);
      attempts.push(now);
      const hash = await derive(String(body.password ?? ""), salt, 64);
      if (!timingSafeEqual(expected, hash) || body.username !== "admin")
        return send(401);
      attempts = [];
      sessions.delete(token);
      const key = randomBytes(32).toString("hex");
      const expires = Date.now() + lifetime * 1000;
      sessions.set(key, expires);
      cookie(key, lifetime);
      return send(200, { expires });
    }
    if (!sessions.has(token)) return send(401);
    if (path === "/api/logout") {
      sessions.delete(token);
      cookie("", 0);
      return send(200);
    }
    if (live) {
      try {
        return send(200, await hub.admin(path.slice(5), body));
      } catch (e) {
        return send(400, { error: e.message });
      }
    }
    if (path !== "/api/workspace") return send(404);
    if (body.revision !== record.revision) return send(409);
    if (!valid(body.state)) return send(400);
    const state = body.state;
    try {
      persist({ ...record, revision: record.revision + 1, state });
      return send(200, { revision: record.revision, state });
    } catch {
      return send(500);
    }
  };
}
