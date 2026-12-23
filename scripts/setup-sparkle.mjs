import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { homedir } from "node:os";
import { join } from "node:path";
// 校验值来自 Sparkle 2.11.0 的 Package.swift。
const url =
  "https://github.com/sparkle-project/Sparkle/releases/download/2.11.0/Sparkle-for-Swift-Package-Manager.zip";
const checksum =
  "f5328479d1cc4474e22ee872b4bba05f1db736490aedf9edfa50cf07f98a6c15";
const cache = join(
  homedir(),
  "Library/Caches/org.swift.swiftpm/artifacts",
  url.replace(/[^a-zA-Z0-9]/g, "_"),
);
const bytes = existsSync(cache)
  ? readFileSync(cache)
  : Buffer.from(await (await fetch(url)).arrayBuffer());
if (createHash("sha256").update(bytes).digest("hex") !== checksum)
  throw Error("Sparkle 归档校验失败");
const names = ["bin/sign_update", "bin/generate_keys"];
const files = unzipSync(bytes, { filter: (f) => names.includes(f.name) });
mkdirSync(".hub", { recursive: true, mode: 0o700 });
mkdirSync(".hub/bin", { recursive: true, mode: 0o700 });
for (const name of names) {
  const path = join(".hub", name);
  if (!existsSync(path))
    writeFileSync(path, files[name], { flag: "wx", mode: 0o700 });
  if (!readFileSync(path).equals(files[name]))
    throw Error("已有不同版本，未覆盖 " + path);
}
console.log("Sparkle 2.11.0 工具已就绪");
