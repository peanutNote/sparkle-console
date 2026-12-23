import { isDeepStrictEqual as equal } from "node:util";
import { compareBuild, modes } from "./src/data.ts";

const idPattern = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
const numeric = /^\d+(?:\.\d+)*$/;
function httpsUrl(value) {
  try {
    const u = new URL(value);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.hash &&
      !/\s/.test(value)
    );
  } catch {
    return false;
  }
}
function validateRelease(r, old) {
  if (!old.apps.some((a) => a.id === r.id)) throw Error("找不到目标应用");
  if (
    !numeric.test(r.b) ||
    r.b.length > 64 ||
    compareBuild(r.b, 0) <= 0 ||
    old.items.some((i) => i.id === r.id && compareBuild(i.b, r.b) >= 0)
  )
    throw Error("Build 必须大于该应用所有历史 Build");
  if (
    !/^\d+(?:\.\d+)*(?:-[\w.]+)?$/.test(r.v) ||
    !numeric.test(r.min) ||
    !modes.includes(r.mode) ||
    typeof r.beta !== "boolean" ||
    r.off ||
    !r.notes.trim()
  )
    throw Error("请检查版本、系统、渠道和更新说明");
  if (!Number.isSafeInteger(r.size) || r.size < 1 || !httpsUrl(r.url))
    throw Error("请填写有效的 HTTPS 安装包地址和文件字节数");
  const signature = Buffer.from(r.sig, "base64");
  if (signature.length !== 64 || signature.toString("base64") !== r.sig)
    throw Error("请填写 sign_update 输出的 Base64 EdDSA 签名（64 字节）");
}
// 发布端只允许单次新增应用、新增版本、撤回或修改基础地址。历史记录不可被整表替换。
export function transition(old, next, local) {
  const { apps, items, host } = next;
  const now = Date.now();
  let action;
  if (
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(
      [apps[0]?.name, items[0]?.notes].join(""),
    )
  )
    throw Error("名称或说明含非法 XML 字符");
  if (host !== old.host && equal(apps, old.apps) && equal(items, old.items)) {
    if (host !== local && (!httpsUrl(host) || host.includes("?")))
      throw Error("请使用 HTTPS 基础地址");
    action = "更新发布地址 " + host;
  } else if (
    host === old.host &&
    equal(items, old.items) &&
    equal(apps.slice(1), old.apps) &&
    apps.length === old.apps.length + 1
  ) {
    const a = apps[0];
    if (
      !a.name.trim() ||
      a.name.length > 40 ||
      a.name === "全部应用" ||
      !idPattern.test(a.id) ||
      a.icon !== old.apps.length ||
      old.apps.some(
        (b) =>
          b.name.toLowerCase() === a.name.toLowerCase() ||
          b.id.toLowerCase() === a.id.toLowerCase(),
      )
    )
      throw Error("应用名称或 Bundle ID 无效或重复");
    action = "新增应用 " + a.id;
  } else if (
    host === old.host &&
    equal(apps, old.apps) &&
    items.length === old.items.length + 1 &&
    equal(items.slice(1), old.items)
  ) {
    validateRelease(items[0], old);
    items[0].date = now;
    action = "发布 " + items[0].id + " " + items[0].v + " (" + items[0].b + ")";
  } else if (
    host === old.host &&
    equal(apps, old.apps) &&
    items.length === old.items.length
  ) {
    const changes = items.filter((r, i) => !equal(r, old.items[i]));
    const r = changes[0],
      before = old.items[items.indexOf(r)];
    if (
      changes.length !== 1 ||
      before.off ||
      !equal(r, { ...before, off: true })
    )
      throw Error("只能撤回一个有效版本");
    action = "撤回 " + r.id + " " + r.v + " (" + r.b + ")";
  } else throw Error("请每次只提交一项变更");
  return {
    apps,
    items,
    host,
    logs: [
      new Date(now).toLocaleString("zh-CN") + " · admin · " + action,
      ...old.logs,
    ],
  };
}
