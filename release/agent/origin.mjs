import { isIPv4 } from "node:net";

// 部署脚本、服务与下载的 Skill 共用相同规则。只接受规范根地址，不解析 DNS 别名。
export function validateOrigin(value, { loopback = false } = {}) {
  const url = typeof value === "string" ? URL.parse(value) : null;
  if (url && url.origin === value && url.port !== "0") {
    if (url.protocol === "https:") return value;
    if (url.protocol === "http:" && isIPv4(url.hostname)) {
      if (loopback && url.hostname === "127.0.0.1" && url.port) return value;
      const [first, second] = url.hostname.split(".").map(Number);
      if (
        first === 10 ||
        (first === 172 && second >= 16 && second <= 31) ||
        (first === 192 && second === 168)
      )
        return value;
    }
  }
  throw Error(
    "请输入 HTTPS 根地址或内网 IPv4 的 HTTP 根地址（如 http://192.168.1.154:5174），不能包含路径、查询参数或凭据",
  );
}
