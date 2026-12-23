import { transition } from "./publish.mjs";
import { feed } from "./src/data.ts";
import { randomBytes, scrypt, scryptSync, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { resolve } from "node:path";

const salt = "sparkle-hub:local-default:v1";
const expected = process.env.HUB_ADMIN_PASSWORD
  ? scryptSync(process.env.HUB_ADMIN_PASSWORD, salt, 64)
  : Buffer.from(
      "992c3bf6e178b8c972a5d80ea7866242172c375f8fcc26493f43f655da9015fdd343fe2cc2739cc8b6094c3c01063da0d0e9aa033c11f470d91e6feb4aca1064",
      "hex",
    );
const derive = promisify(scrypt);
const lifetime = 8 * 3600;
export function createApi({
  live = false,
  local = "",
  folder = resolve(".hub"),
} = {}) {
  const file = resolve(folder, live ? "published.json" : "state.json");
  const cookieName = live ? "sparkle_publish" : "hub_session";
  const testing = process.env.HUB_TEST_MODE === "1";
  const sessions = new Map();
  let attempts = [];
  let record = {
    revision: 0,
    state: live ? { apps: [], items: [], logs: [], host: local } : null,
  };
  if (!testing) {
    try {
      record = JSON.parse(readFileSync(file, "utf8"));
      // 历史 HTTP 地址由服务自动生成，切换网络后随启动时的网卡更新。
      if (live && record.state?.host?.startsWith("http://")) {
        record.state.host = local;
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  function valid(state) {
    return (
      state &&
      Array.isArray(state.apps) &&
      (live || state.apps.length > 0) &&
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
      (state.host.startsWith("https://") || (live && state.host === local))
    );
  }
  function persist(next) {
    if (!testing) {
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      writeFileSync(file + ".tmp", JSON.stringify(next), { mode: 0o600 });
      renameSync(file + ".tmp", file);
    }
    record = next;
  }
  function publicRoute(path, req, res) {
    const match = path.match(
      /^\/feeds\/([A-Za-z0-9.-]+)\/(?:appcast\.xml|download\/([0-9.]+))$/,
    );
    const app = match && record.state.apps.find((a) => a.id === match[1]);
    if (!app || !["GET", "HEAD"].includes(req.method))
      return res.writeHead(404).end();
    res.setHeader("Cache-Control", "no-store");
    if (!match[2]) {
      res.writeHead(200, { "Content-Type": "application/xml; charset=utf-8" });
      return res.end(feed(app, record.state.items, record.state.host));
    }
    const r = record.state.items.find(
      (i) => i.id === app.id && String(i.b) === match[2] && !i.off,
    );
    if (!r) return res.writeHead(404).end();
    if (req.method === "GET") {
      const today = new Date().toISOString().slice(0, 10);
      const cutoff = new Date(Date.now() - 29 * 86400000)
        .toISOString()
        .slice(0, 10);
      const counts = Object.fromEntries(
        Object.entries(record.counts ?? {}).filter(
          ([key]) => key.slice(0, 10) >= cutoff,
        ),
      );
      for (const icon of [-1, app.icon]) {
        const key = today + "/" + icon + "/" + (r.beta ? "beta" : "stable");
        counts[key] = (counts[key] ?? 0) + 1;
      }
      try {
        persist({ ...record, counts });
      } catch {
        console.error("无法写入下载计数");
      }
    }
    return res.writeHead(302, { Location: new URL(r.url).href }).end();
  }
  return async function api(req, res, next) {
    const path = req.url.split("?")[0];
    if (live && path.startsWith("/feeds/")) return publicRoute(path, req, res);
    if (!path.startsWith("/api/")) return next();
    const send = (code, value = {}) => {
      res.writeHead(code, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(value));
    };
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
      return send(
        200,
        live
          ? { ...record, live: true, local, counts: record.counts ?? {} }
          : record,
      );
    if (
      req.method !== "POST" ||
      req.headers["content-type"] !== "application/json" ||
      !["http://" + req.headers.host, "https://" + req.headers.host].includes(
        req.headers.origin,
      )
    )
      return send(403);
    let body;
    try {
      let raw = "";
      req.setEncoding("utf8");
      for await (const part of req) {
        raw += part;
        if (raw.length > (path === "/api/workspace" ? 2000000 : 4096))
          return send(413);
      }
      body = JSON.parse(raw);
      if (!body || typeof body !== "object") return send(400);
    } catch {
      return send(400);
    }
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
    if (path !== "/api/workspace") return send(404);
    if (body.revision !== record.revision) return send(409);
    if (!valid(body.state)) return send(400);
    let state = body.state;
    if (live) {
      try {
        state = transition(record.state, state, local);
      } catch (error) {
        return send(400, { error: error.message });
      }
    }
    try {
      persist({ ...record, revision: record.revision + 1, state });
      return send(200, { revision: record.revision, state });
    } catch {
      return send(500);
    }
  };
}
