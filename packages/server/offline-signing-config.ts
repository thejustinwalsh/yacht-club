import { openSync, closeSync, fstatSync, readSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { createOfflineSnapshotCrypto } from "./offline-snapshot-crypto.ts";

/** One persistent, private operator file; never generate keys during server startup. */
export async function readOfflineSigningConfig(path: string, applicationRoot = process.cwd()) {
  let bytes: Buffer | undefined;
  let binding: Buffer | undefined;
  try {
    if (!isAbsolute(path)) throw new Error();
    const real = realpathSync(path);
    const location = relative(realpathSync(resolve(applicationRoot)), real);
    if (!location || (!location.startsWith(`..${sep}`) && !isAbsolute(location))) throw new Error();
    const fd = openSync(real, "r");
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.size > 4096 || (stat.mode & 0o077) !== 0) throw new Error();
      bytes = Buffer.alloc(4097);
      const count = readSync(fd, bytes, 0, bytes.length, 0);
      if (count > 4096) throw new Error();
      const data = JSON.parse(bytes.subarray(0, count).toString("utf8"));
      if (
        !data ||
        Object.keys(data).sort().join(",") !== "bindingKey,keyId,privateKey" ||
        typeof data.keyId !== "string" ||
        !/^[A-Za-z0-9_-]{1,64}$/.test(data.keyId) ||
        typeof data.bindingKey !== "string"
      )
        throw new Error();
      binding = Buffer.from(data.bindingKey, "base64");
      if (binding.length !== 32 || binding.toString("base64") !== data.bindingKey)
        throw new Error();
      const jwk = data.privateKey as JsonWebKey;
      if (
        !jwk ||
        jwk.kty !== "EC" ||
        jwk.crv !== "P-256" ||
        typeof jwk.d !== "string" ||
        typeof jwk.x !== "string" ||
        typeof jwk.y !== "string"
      )
        throw new Error();
      const signingKey = await crypto.subtle.importKey(
        "jwk",
        jwk,
        { name: "ECDSA", namedCurve: "P-256" },
        false,
        ["sign"],
      );
      const publicKey: JsonWebKey = {
        kty: "EC",
        crv: "P-256",
        x: jwk.x,
        y: jwk.y,
        key_ops: ["verify"],
        ext: true,
      };
      // Also validate the public coordinates before returning enrollment metadata.
      await crypto.subtle.importKey(
        "jwk",
        publicKey,
        { name: "ECDSA", namedCurve: "P-256" },
        true,
        ["verify"],
      );
      return {
        keyId: data.keyId as string,
        publicKey,
        ...createOfflineSnapshotCrypto({ bindingKey: binding, signingKey, keyId: data.keyId }),
      };
    } finally {
      closeSync(fd);
    }
  } catch {
    throw new Error(
      "Offline signing requires a valid private mounted key file outside the application directory.",
    );
  } finally {
    bytes?.fill(0);
    binding?.fill(0);
  }
}
