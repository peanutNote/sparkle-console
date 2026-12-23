// 配置与数据独立于代码版本，启动时不依赖交互式 shell。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

process.umask(0o077);
const root = process.argv[2];
const config = JSON.parse(readFileSync(join(root, "config.json"), "utf8"));
if (
  !/^[a-f0-9]{128}$/.test(config.digest) ||
  !config.origin?.startsWith("https://") ||
  new URL(config.origin).origin !== config.origin
)
  throw Error("部署配置无效，请检查 config.json");
process.chdir(fileURLToPath(new URL("../", import.meta.url)));
delete process.env.HUB_ADMIN_PASSWORD;
process.env.HUB_PUBLIC_URL = config.origin;
process.env.HUB_NOTARY_PROFILE = config.profile;
process.env.SPARKLE_BIN = join(process.cwd(), ".hub/bin");
const { start } = await import("../serve.mjs");
start({
  folder: join(root, ".hub"),
  adminDigest: Buffer.from(config.digest, "hex"),
});
