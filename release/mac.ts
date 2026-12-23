import type { parsePem } from "./pem.ts";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  createHash,
  createPublicKey,
  verify,
  X509Certificate,
} from "node:crypto";
import { join, resolve, basename } from "node:path";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  copyFileSync,
  lstatSync,
  readdirSync,
  chmodSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
const exec = promisify(execFile);
const bin = resolve(process.env.SPARKLE_BIN || ".hub/bin");
export const tools = ["generate_keys", "sign_update"].every((n) =>
  existsSync(join(bin, n)),
);
const sec = "/usr/bin/security",
  cs = "/usr/bin/codesign";
async function run(file: string, args: string[], timeout = 120000) {
  try {
    const { stdout } = await exec(file, args, {
      timeout,
      maxBuffer: 8 * 1024 * 1024,
      env: {
        PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
        HOME: process.env.HOME,
        LANG: "en_US.UTF-8",
      },
    });
    return stdout.trim();
  } catch (e: any) {
    throw Error(
      basename(file) +
        " " +
        (e.killed
          ? "超时"
          : String(e.stderr || e.code)
              .trim()
              .slice(-380)),
    );
  }
}
export async function identities() {
  if (process.platform !== "darwin") throw Error("签名服务需要 macOS");
  const list = await run(sec, ["find-identity", "-v", "-p", "codesigning"]);
  const matches = [
    ...list.matchAll(
      /([A-F0-9]{40}) "(Developer ID Application: [^"]+ \(([A-Z0-9]{10})\))"/gi,
    ),
  ];
  if (!matches.length) return [];
  const pem = await run(sec, [
    "find-certificate",
    "-a",
    "-p",
    "-c",
    "Developer ID Application",
  ]);
  const certs = (
    pem.match(/-----BEGIN CERTIFICATE-----[^]*?-----END CERTIFICATE-----/g) ??
    []
  ).map((text) => new X509Certificate(text));
  return matches.flatMap(([, hash, name, team]) => {
    const cert = certs.find((c) => c.fingerprint.replaceAll(":", "") === hash);
    if (
      !cert ||
      !cert.issuer.includes("Developer ID Certification Authority") ||
      !cert.subject.includes("OU=" + team) ||
      Date.parse(cert.validTo) <= Date.now()
    )
      return [];
    return [
      {
        hash,
        name,
        team,
        expires: Date.parse(cert.validTo),
        pem: cert.toString(),
      },
    ];
  });
}
export async function certificate(hash: string, dir: string, probe = false) {
  const cert = (await identities()).find((c) => c.hash === hash);
  if (!cert)
    throw Error(
      "绑定的 Developer ID Application 不可用，请检查证书有效期、私钥与钥匙串",
    );
  const path = join(dir, "identity.pem");
  writeFileSync(path, cert.pem);
  await run(sec, [
    "verify-cert",
    "-c",
    path,
    "-p",
    "codeSign",
    "-R",
    "ocsp",
    "-R",
    "require",
  ]);
  if (probe) {
    const file = join(dir, "identity-probe");
    copyFileSync("/usr/bin/true", file);
    chmodSync(file, 0o700);
    await run(cs, ["--force", "--sign", hash, "--timestamp=none", file]);
    await run(cs, [
      "--verify",
      "-R=anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists",
      file,
    ]);
  }
  return { hash, name: cert.name, team: cert.team, expires: cert.expires };
}
// 通过匿名管道传递 Sparkle 所需的 Base64 种子，禁止将密钥写入文件、进程参数或报错。
async function importKey(
  tool: string,
  account: string,
  material: ReturnType<typeof parsePem>,
) {
  const d = material.key.export({ format: "jwk" }).d;
  if (!d) throw Error("无法读取 Ed25519 私钥");
  const seed = Buffer.from(d, "base64url");
  try {
    if (seed.length !== 32) throw Error("无效的 Ed25519 私钥");
    await new Promise<void>((ok, fail) => {
      const reject = () =>
        fail(
          Error("导入 Sparkle 私钥失败，请确认发布机钥匙串已解锁且允许访问"),
        );
      const child = execFile(
        tool,
        ["--account", account, "-f", "/dev/stdin"],
        {
          timeout: 120000,
          env: { HOME: process.env.HOME, PATH: "/usr/bin:/bin" },
        },
        (error) => (error ? reject() : ok()),
      );
      child.stdin!.on("error", () => {}).end(seed.toString("base64"));
    });
  } finally {
    seed.fill(0);
  }
}
export async function createKey(
  account: string,
  material?: ReturnType<typeof parsePem>,
) {
  const tool = join(bin, "generate_keys");
  if (material) await importKey(tool, account, material);
  else await run(tool, ["--account", account]);
  const key = await run(tool, ["--account", account, "-p"]);
  if (Buffer.from(key, "base64").length !== 32)
    throw Error("无法读取 Sparkle 公钥");
  if (material && key !== material.publicKey)
    throw Error("钥匙串公钥回读不一致，已停止创建应用");
  return key;
}
export async function dropKey(account: string) {
  if (!/^sparkle-hub-[0-9a-f-]{36}$/.test(account))
    throw Error("无效的密钥引用");
  try {
    await exec(
      sec,
      [
        "delete-generic-password",
        "-s",
        "https://sparkle-project.org",
        "-a",
        account,
      ],
      { timeout: 30000 },
    );
  } catch (e: any) {
    if (e.code !== 44) throw Error("钥匙串清理失败，请解锁后重试");
  }
}
const plist = async (file: string) =>
  JSON.parse(
    await run("/usr/bin/plutil", ["-convert", "json", "-o", "-", file]),
  );
export async function inspect(dir: string, app: any, max: number) {
  const dest = join(dir, "expanded");
  const name = await run(
    "/usr/bin/python3",
    [
      "-I",
      fileURLToPath(new URL("unpack.py", import.meta.url)),
      join(dir, "input.zip"),
      dest,
      String(max * 4),
    ],
    600000,
  );
  if (basename(name) !== name || !name.endsWith(".app"))
    throw Error("无效应用路径");
  const path = join(dest, name);
  const contents = join(path, "Contents");
  const info = await plist(join(contents, "Info.plist"));
  if (info.CFBundleIdentifier !== app.id)
    throw Error("Bundle ID 与授权应用不符");
  if (info.SUFeedURL !== app.feed)
    throw Error("SUFeedURL 不匹配，请使用 Skill 中的地址重新构建");
  if (info.SUPublicEDKey !== app.key)
    throw Error("SUPublicEDKey 与当前应用公钥不匹配");
  if (info.SURequireSignedFeed)
    throw Error("暂不支持要求 Appcast 整体签名的客户端");
  const executable = info.CFBundleExecutable;
  if (
    !executable ||
    basename(executable) !== executable ||
    !lstatSync(join(contents, "MacOS", executable)).isFile()
  )
    throw Error("主程序不正确");
  const arch = await run("/usr/bin/lipo", [
    "-archs",
    join(contents, "MacOS", executable),
  ]);
  if (
    !arch
      .split(" ")
      .every((x) => ["arm64", "x86_64", "arm64e", "x86_64h"].includes(x))
  )
    throw Error("不支持的 CPU 架构");
  const sparkle = (
    await plist(
      join(contents, "Frameworks/Sparkle.framework/Resources/Info.plist"),
    )
  ).CFBundleShortVersionString;
  if (!String(sparkle).startsWith("2.")) throw Error("需要集成 Sparkle 2");
  const meta = {
    v: info.CFBundleShortVersionString,
    b: info.CFBundleVersion,
    min: info.LSMinimumSystemVersion,
    arch,
    sparkle,
    title: String(info.CFBundleDisplayName || info.CFBundleName || name).slice(
      0,
      150,
    ),
  };
  if (
    ![meta.b, meta.v, meta.min].every(
      (x) => typeof x === "string" && /^\d+(\.\d+)*$/.test(x) && x.length <= 64,
    )
  )
    throw Error("缺少有效版本、Build 或最低系统版本，需要数字或点分数字");
  if (info.CFBundleIconFile) {
    const icon =
      basename(info.CFBundleIconFile).replace(/\.icns$/i, "") + ".icns";
    const input = join(contents, "Resources", icon);
    if (existsSync(input))
      await run("/usr/bin/sips", [
        "-s",
        "format",
        "png",
        "-Z",
        "128",
        input,
        "--out",
        join(dir, "icon.png"),
      ]).catch(() => {});
  }
  return { path, meta };
}
async function checkCode(path: string, hash: string) {
  await run(cs, [
    "--verify",
    "--deep",
    "--strict",
    "--verbose=2",
    '-R=anchor apple generic and certificate leaf = H"' +
      hash +
      '" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists',
    path,
  ]);
}
async function signApp(path: string, hash: string) {
  const targets: string[] = [];
  async function walk(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const file = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (/\.(appex|plugin|systemextension|kext)$/i.test(file))
          throw Error(
            "包含扩展或插件，请先用绑定的 Developer ID Application 签名后再上传",
          );
        await walk(file);
        if (/\.(app|framework|xpc)$/i.test(file)) targets.push(file);
      } else if (entry.name === "embedded.provisionprofile")
        throw Error(
          "包含描述文件，请先用绑定的 Developer ID Application 签名后再上传",
        );
      else if (file.endsWith(".dylib")) targets.push(file);
    }
  }
  await walk(path);
  targets.push(path);
  for (const file of targets) {
    const ent = await run(cs, ["-d", "--entitlements", ":-", file]).catch(
      (e: Error) => {
        if (/not signed at all/.test(e.message)) return "";
        throw e;
      },
    );
    if (ent.includes("<key>"))
      throw Error(
        "检测到独立 Entitlements，请先用绑定的 Developer ID Application 签名以保留权限",
      );
  }
  for (const file of targets)
    await run(cs, [
      "--force",
      "--options",
      "runtime",
      "--timestamp",
      "--sign",
      hash,
      file,
    ]);
}
async function pack(path: string, file: string) {
  await run(
    "/usr/bin/ditto",
    ["-c", "-k", "--sequesterRsrc", "--keepParent", path, file],
    600000,
  );
}
export function proof(file: string, key: string, sig: string) {
  const publicKey = createPublicKey({
    format: "der",
    type: "spki",
    key: Buffer.concat([
      Buffer.from("302a300506032b6570032100", "hex"),
      Buffer.from(key, "base64"),
    ]),
  });
  const bytes = readFileSync(file);
  if (!verify(null, bytes, publicKey, Buffer.from(sig, "base64")))
    throw Error("安装包与应用公钥验签失败");
  return {
    size: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}
// 只有明确识别出的普通构建产物才允许覆盖签名，未知签名或损坏的发行包不能自动重签。
async function canSignBuild(path: string) {
  try {
    const { stderr } = await exec(cs, ["-dvv", path], {
      timeout: 30000,
      env: { PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8" },
    });
    return /^(?:Signature=adhoc$|Authority=Apple Development: |Authority=Mac Developer: )/m.test(
      stderr,
    );
  } catch (error: any) {
    if (
      error.code === 1 &&
      /: code object is not signed at all\s*$/.test(error.stderr)
    )
      return true;
    throw error;
  }
}

async function notarize(
  dir: string,
  path: string,
  profile: string,
  stage: (s: string, detail?: object) => void,
) {
  const input = join(dir, "notary.zip");
  await pack(path, input);
  const result = JSON.parse(
    await run(
      "/usr/bin/xcrun",
      [
        "notarytool",
        "submit",
        input,
        "--keychain-profile",
        profile,
        "--wait",
        "--output-format",
        "json",
        "--no-progress",
      ],
      3600000,
    ),
  );
  stage("公证中", { notaryId: result.id });
  if (result.status !== "Accepted")
    throw Error("公证未通过 " + result.id + " · " + result.status);
  stage("装订中");
  await run("/usr/bin/xcrun", ["stapler", "staple", path]);
  await run("/usr/bin/xcrun", ["stapler", "validate", path]);
}

export async function prepareDistribution(
  dir: string,
  path: string,
  app: any,
  stage: (s: string, detail?: object) => void,
  ops = { checkCode, canSignBuild, signApp, notarize, run },
) {
  const hash = app.cert.hash;
  let preserved = true;
  try {
    await ops.checkCode(path, hash);
  } catch (error) {
    if (app.signing !== "server" || !(await ops.canSignBuild(path)))
      throw Error(
        "无法验证绑定的 Developer ID Application 签名，请检查证书是否匹配及应用是否完整。 " +
          String(error),
      );
    preserved = false;
    stage("签名中");
    await ops.signApp(path, hash);
    await ops.checkCode(path, hash);
  }
  if (!app.notarize) {
    stage("打包中", { signatureReused: preserved, notaryStatus: "已跳过" });
    return;
  }
  const stapled =
    preserved &&
    (await ops.run("/usr/bin/xcrun", ["stapler", "validate", path]).then(
      () => true,
      () => false,
    ));
  if (!stapled) {
    stage("公证中", { notaryStatus: "处理中" });
    await ops.notarize(dir, path, app.profile, stage);
  }
  stage("验签中", {
    signatureReused: preserved,
    ticketReused: stapled,
    notaryStatus: stapled ? "已复用票据" : "已公证并装订",
  });
  await ops.checkCode(path, hash);
  await ops.run("/usr/sbin/spctl", ["--assess", "--type", "execute", path]);
  stage("打包中");
}

export async function processApp(
  dir: string,
  path: string,
  app: any,
  stage: (s: string, detail?: object) => void,
) {
  await certificate(app.cert.hash, dir, true);
  await prepareDistribution(dir, path, app, stage);
  const file = join(dir, "release.zip");
  await pack(path, file);
  stage("验签中");
  const sig = await run(join(bin, "sign_update"), [
    "--account",
    app.account,
    "-p",
    file,
  ]);
  return { sig, ...proof(file, app.key, sig) };
}
