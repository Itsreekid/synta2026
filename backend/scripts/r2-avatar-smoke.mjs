// =====================================================
// Isolated R2 avatar smoke test — STAGING BUCKET ONLY (never production data).
// Exercises the real avatar storage adapter (services/social/avatar-storage.js → utils/r2Utils.js):
// upload of a generated PNG under social-avatars/qa-smoke/<sha256>.png, signed GET of the exact bytes,
// expiry-bounded URL, deletion, and a 404 after deletion.
//
// Run inside the STAGING application container (Coolify → staging app → Terminal) or locally with staging values:
//   R2_SMOKE_CONFIRM=staging node scripts/r2-avatar-smoke.mjs
// Refuses to run unless R2_BUCKET contains "staging" (or "test") and R2_SMOKE_CONFIRM=staging.
// =====================================================
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";

const bucket = process.env.R2_BUCKET || "";
if (process.env.R2_SMOKE_CONFIRM !== "staging" || !/(staging|test)/i.test(bucket)) {
  console.error("Refused: set R2_SMOKE_CONFIRM=staging and use an isolated bucket whose name contains « staging » or « test ».");
  process.exit(2);
}
const { createR2AvatarStorage } = await import("../services/social/avatar-storage.js");
const r2 = await import("../utils/r2Utils.js");
const storage = createR2AvatarStorage(r2);

// 160×160 PNG (real, decodable) generated in memory.
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = b => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const h = Buffer.alloc(4); h.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const t = Buffer.alloc(4); t.writeUInt32BE(crc(body)); return Buffer.concat([h, body, t]); };
const size = 160; const rows = [];
for (let y = 0; y < size; y++) { const row = Buffer.alloc(1 + size * 4); for (let x = 0; x < size; x++) row.set([246, 133, 31, 255], 1 + x * 4); rows.push(row); }
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
const sha = createHash("sha256").update(png).digest("hex");
const key = `social-avatars/qa-smoke/${sha}.png`;

const step = (name, ok, detail = "") => { console.log(`${ok ? "OK  " : "FAIL"} ${name}${detail ? " — " + detail : ""}`); if (!ok) process.exitCode = 1; };
try {
  await storage.upload(key, png, "image/png");
  step("upload to isolated bucket", true, key);
  const url = await storage.signedUrl(key, 120);
  step("signed URL generated", typeof url === "string" && /X-Amz-Expires=120/.test(url));
  const res = await fetch(url);
  const body = Buffer.from(await res.arrayBuffer());
  step("signed GET returns the exact bytes", res.status === 200 && body.equals(png), `status ${res.status}, ${body.length} bytes`);
  const unsigned = await fetch(url.split("?")[0]);
  step("bucket is private (unsigned GET refused)", unsigned.status === 400 || unsigned.status === 401 || unsigned.status === 403, `status ${unsigned.status}`);
} catch (error) {
  step("R2 round trip", false, error.name + ": " + error.message);
} finally {
  try {
    await storage.remove(key);
    const after = await fetch(await storage.signedUrl(key, 60));
    step("cleanup (object deleted)", after.status === 404, `status ${after.status}`);
  } catch (error) {
    step("cleanup", false, error.message);
  }
}
