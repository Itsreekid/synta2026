// =====================================================
// AVATAR OBJECT STORAGE ADAPTERS
//   r2 (default)  existing Cloudflare R2 helpers (utils/r2Utils.js); private objects, signed-URL reads
//   local         files under SOCIAL_AVATAR_LOCAL_DIR for isolated local/integration testing only;
//                 refused when NODE_ENV=production
// Interface: { kind, upload(key, bytes, contentType), remove(key), signedUrl(key, seconds) → url|null,
//              read(key) → Buffer|null }. A null signedUrl means "stream read(key) through the API".
// =====================================================
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const KEY = /^social-avatars\/[a-z0-9-]+\/[0-9a-f]{64}\.(png|webp|jpg)$/;

export function isAvatarStorageKey(key) {
  return typeof key === "string" && KEY.test(key);
}

function assertKey(key) {
  if (!isAvatarStorageKey(key)) throw new Error("Invalid avatar storage key");
}

export function createR2AvatarStorage(r2) {
  return {
    kind: "r2",
    upload: (key, bytes, contentType) => { assertKey(key); return r2.uploadToR2(key, bytes, contentType); },
    remove: key => { assertKey(key); return r2.deleteFromR2(key); },
    signedUrl: (key, seconds) => { assertKey(key); return r2.generateSignedUrl(key, seconds); },
    read: async () => null,
  };
}

export function createLocalAvatarStorage(directory) {
  const root = path.resolve(directory);
  const fileFor = key => {
    assertKey(key);
    const file = path.resolve(root, ...key.split("/"));
    if (!file.startsWith(root + path.sep)) throw new Error("Invalid avatar storage path");
    return file;
  };
  return {
    kind: "local",
    async upload(key, bytes) {
      const file = fileFor(key);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, bytes);
    },
    async remove(key) {
      await unlink(fileFor(key)).catch(error => { if (error.code !== "ENOENT") throw error; });
    },
    signedUrl: async () => null,
    async read(key) {
      return readFile(fileFor(key)).catch(error => { if (error.code === "ENOENT") return null; throw error; });
    },
  };
}

/** Storage chosen from the environment. Local storage is a test facility and never runs in production. */
export async function avatarStorageFromEnv(env = process.env) {
  if (env.SOCIAL_AVATAR_STORAGE === "local") {
    if (env.NODE_ENV === "production") throw new Error("SOCIAL_AVATAR_STORAGE=local is not allowed in production");
    if (!env.SOCIAL_AVATAR_LOCAL_DIR) throw new Error("SOCIAL_AVATAR_LOCAL_DIR is required with SOCIAL_AVATAR_STORAGE=local");
    return createLocalAvatarStorage(env.SOCIAL_AVATAR_LOCAL_DIR);
  }
  return createR2AvatarStorage(await import("../../utils/r2Utils.js"));
}
