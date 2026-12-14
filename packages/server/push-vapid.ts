import { createECDH } from "node:crypto";
import { openSync, closeSync, fstatSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, relative, sep } from "node:path";

export type PushVapidDetails = Readonly<{ subject: string; publicKey: string; privateKey: string }>;

/** Operator-owned VAPID identity; never generate a replacement during startup. */
export function readPushVapidConfig(
  env: Record<string, string | undefined>,
  repositoryRoot = process.cwd(),
): PushVapidDetails | null {
  if (!env.YACHT_PUSH_VAPID_FILE) return null;
  try {
    const file = env.YACHT_PUSH_VAPID_FILE;
    if (!isAbsolute(file)) throw new Error();
    const canonical = realpathSync(file);
    const within = relative(realpathSync(repositoryRoot), canonical);
    if (!within || (!within.startsWith(`..${sep}`) && !isAbsolute(within))) throw new Error();
    const fd = openSync(canonical, "r");
    let config: PushVapidDetails;
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.size > 2048 || (stat.mode & 0o077) !== 0) throw new Error();
      config = JSON.parse(readFileSync(fd, "utf8"));
    } finally {
      closeSync(fd);
    }
    if (!config || Object.keys(config).sort().join(",") !== "privateKey,publicKey,subject")
      throw new Error();
    const subject = new URL(config.subject);
    if (
      !["mailto:", "https:"].includes(subject.protocol) ||
      subject.username ||
      subject.password ||
      config.subject.length > 512
    )
      throw new Error();
    const privateBytes = Buffer.from(config.privateKey, "base64url");
    const publicBytes = Buffer.from(config.publicKey, "base64url");
    try {
      if (
        privateBytes.length !== 32 ||
        privateBytes.toString("base64url") !== config.privateKey ||
        publicBytes.length !== 65 ||
        publicBytes.toString("base64url") !== config.publicKey
      )
        throw new Error();
      const ecdh = createECDH("prime256v1");
      ecdh.setPrivateKey(privateBytes);
      if (!ecdh.getPublicKey().equals(publicBytes)) throw new Error();
      return Object.freeze({
        subject: config.subject,
        publicKey: config.publicKey,
        privateKey: config.privateKey,
      });
    } finally {
      privateBytes.fill(0);
    }
  } catch {
    throw new Error(
      "Push VAPID identity must be a valid private mounted file outside the application directory.",
    );
  }
}
