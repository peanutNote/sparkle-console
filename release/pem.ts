import { createPrivateKey, createPublicKey } from "node:crypto";
import { check } from "./shared.ts";

export function parsePem(
  pem: unknown,
  passphrase: unknown = "",
  expected: unknown = "",
) {
  check(
    typeof pem === "string" &&
      Buffer.byteLength(pem) <= 8192 &&
      /^-----BEGIN (ENCRYPTED PRIVATE KEY|PRIVATE KEY)-----\r?\n[A-Za-z0-9+/=\r\n]+\r?\n-----END \1-----$/.test(
        pem.trim(),
      ),
    "请选择单个 PKCS#8 格式的 Ed25519 PEM 私钥",
  );
  check(
    typeof passphrase === "string" && Buffer.byteLength(passphrase) <= 1024,
    "私钥密码格式不正确",
  );
  const encrypted = pem.trim().startsWith("-----BEGIN ENCRYPTED");
  check(!encrypted || passphrase, "请填写 PEM 私钥密码");
  let key;
  try {
    key = createPrivateKey({
      key: pem.trim(),
      format: "pem",
      passphrase: encrypted ? passphrase : undefined,
    });
  } catch {
    throw Error(
      encrypted
        ? "无法解密 PEM，请检查私钥密码和文件格式"
        : "无法解析 PEM 私钥，请检查文件内容",
    );
  }
  check(
    key.asymmetricKeyType === "ed25519",
    "仅支持 Ed25519 私钥，请勿使用 Developer ID 或其他算法的密钥",
  );
  const pub = createPublicKey(key).export({ format: "jwk" }).x;
  check(pub, "无法解析 Ed25519 公钥");
  const publicKey = Buffer.from(pub, "base64url").toString("base64");
  check(
    typeof expected === "string" &&
      (!expected.trim() || expected.trim() === publicKey),
    "私钥与填写的 SUPublicEDKey 不匹配，请核对原应用",
  );
  return { key, publicKey };
}
