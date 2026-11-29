// =====================================================
// AVATAR IMAGE VALIDATION (pure, unit-tested)
// Accepts only still PNG, WebP and JPEG images whose magic bytes AND parsed dimensions are valid.
// SVG (scriptable), GIF/APNG/animated WebP and AVIF are refused.
// =====================================================
import { createHash } from "node:crypto";
import { decodeCourseImage } from "../../utils/courseImages.js";
import { SOCIAL_POLICY } from "./policy.js";
import { SocialError } from "./db.js";

function pngInfo(bytes) {
  if (bytes.length < 33 || bytes.toString("ascii", 12, 16) !== "IHDR") return null;
  let animated = false;
  for (let offset = 8; offset + 8 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    if (type === "acTL") animated = true;
    if (type === "IDAT" || type === "IEND") break;
    offset += 12 + length;
  }
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), animated };
}

function jpegInfo(bytes) {
  for (let offset = 2; offset + 9 < bytes.length;) {
    if (bytes[offset] !== 0xff) return null;
    const marker = bytes[offset + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { offset += 2; continue; }
    const length = bytes.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7), animated: false };
    }
    if (length < 2) return null;
    offset += 2 + length;
  }
  return null;
}

function webpInfo(bytes) {
  if (bytes.length < 30) return null;
  const chunk = bytes.toString("ascii", 12, 16);
  if (chunk === "VP8 ") {
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff, animated: false };
  }
  if (chunk === "VP8L") {
    if (bytes[20] !== 0x2f) return null;
    const bits = bytes.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1, animated: false };
  }
  if (chunk === "VP8X") {
    const flags = bytes[20];
    const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
    const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
    return { width, height, animated: Boolean(flags & 0x02) };
  }
  return null;
}

// ── Lossless metadata stripping (chunk/segment level; pixels are never re-encoded) ──────────
// No image library exists in this project, so only container-level metadata is removed:
// PNG text/time/EXIF chunks, JPEG EXIF/XMP/IPTC/comment segments, WebP EXIF/XMP chunks.
// Colour profiles (PNG iCCP, JPEG APP2, WebP ICCP) are kept so colours stay correct.
const PNG_DROP = new Set(["tEXt", "zTXt", "iTXt", "tIME", "eXIf"]);
function stripPng(bytes) {
  const parts = [bytes.subarray(0, 8)];
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    const end = offset + 12 + length;
    if (end > bytes.length) return null;
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    if (!PNG_DROP.has(type)) parts.push(bytes.subarray(offset, end));
    offset = end;
    if (type === "IEND") break;
  }
  return Buffer.concat(parts);
}

const JPEG_DROP = new Set([0xe1, 0xed, 0xfe]); // APP1 (EXIF/XMP), APP13 (IPTC), COM
function stripJpeg(bytes) {
  const parts = [bytes.subarray(0, 2)];
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    const marker = bytes[offset + 1];
    if (marker === 0xda || marker === 0xd9) { parts.push(bytes.subarray(offset)); return Buffer.concat(parts); } // scan data / end: copy the rest
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { parts.push(bytes.subarray(offset, offset + 2)); offset += 2; continue; }
    const end = offset + 2 + bytes.readUInt16BE(offset + 2);
    if (end > bytes.length) return null;
    if (!JPEG_DROP.has(marker)) parts.push(bytes.subarray(offset, end));
    offset = end;
  }
  if (offset < bytes.length) parts.push(bytes.subarray(offset)); // trailing EOI or padding
  return Buffer.concat(parts);
}

function stripWebp(bytes) {
  if (bytes.toString("ascii", 12, 16) !== "VP8X") return bytes; // simple VP8/VP8L files carry no metadata chunks
  const chunks = [];
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const size = bytes.readUInt32LE(offset + 4);
    const end = offset + 8 + size + (size % 2);
    if (offset + 8 + size > bytes.length) return null;
    const type = bytes.toString("ascii", offset, offset + 4);
    if (type !== "EXIF" && type !== "XMP ") chunks.push(Buffer.from(bytes.subarray(offset, Math.min(end, bytes.length))));
    offset = end;
  }
  const vp8x = chunks.find(chunk => chunk.toString("ascii", 0, 4) === "VP8X");
  if (vp8x) vp8x[8] &= ~(0x08 | 0x04); // clear EXIF and XMP flags
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(body.length + 4, 4);
  header.write("WEBP", 8, "ascii");
  return Buffer.concat([header, body]);
}

/** Returns bytes without container metadata, or throws when the container structure is malformed. */
export function stripImageMetadata(bytes, extension) {
  const stripped = extension === "png" ? stripPng(bytes) : extension === "jpg" ? stripJpeg(bytes) : stripWebp(bytes);
  if (!stripped) throw new SocialError(400, "IMAGE_INVALID", "Image malformée.");
  return stripped;
}

/**
 * base64 (optionally a data: URL) → { bytes, extension, contentType, width, height, sha256, strippedBytes }.
 * Content is verified by magic bytes AND parsed structure, metadata is stripped, then re-validated.
 */
export function prepareAvatarImage(base64) {
  const validated = validateAvatarImage(base64);
  const bytes = stripImageMetadata(validated.bytes, validated.extension);
  // The cleaned file must still be the same valid still image.
  const again = validateAvatarImage(bytes.toString("base64"));
  if (again.width !== validated.width || again.height !== validated.height || again.extension !== validated.extension) {
    throw new SocialError(400, "IMAGE_INVALID", "Image malformée.");
  }
  return { ...again, bytes, sha256: createHash("sha256").update(bytes).digest("hex"), strippedBytes: validated.bytes.length - bytes.length };
}

/** base64 (no data: prefix) → { bytes, extension, contentType, width, height } or SocialError. */
export function validateAvatarImage(base64) {
  const decoded = decodeCourseImage(typeof base64 === "string" ? base64.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, "") : "",
    SOCIAL_POLICY.avatarMaxBytes);
  if (!decoded) throw new SocialError(400, "IMAGE_INVALID", `Image invalide ou trop lourde (${Math.round(SOCIAL_POLICY.avatarMaxBytes / 1024)} Ko maximum).`);
  if (!SOCIAL_POLICY.avatarFormats.includes(decoded.extension)) {
    throw new SocialError(400, "IMAGE_FORMAT", "Formats acceptés : PNG, WebP ou JPEG.");
  }
  const info = decoded.extension === "png" ? pngInfo(decoded.bytes)
    : decoded.extension === "jpg" ? jpegInfo(decoded.bytes) : webpInfo(decoded.bytes);
  if (!info || !info.width || !info.height) throw new SocialError(400, "IMAGE_INVALID", "Image illisible.");
  if (info.animated) throw new SocialError(400, "IMAGE_ANIMATED", "Les images animées ne sont pas acceptées.");
  const { avatarMinPixels: min, avatarMaxPixels: max } = SOCIAL_POLICY;
  if (info.width < min || info.height < min || info.width > max || info.height > max) {
    throw new SocialError(400, "IMAGE_DIMENSIONS", `L’image doit mesurer entre ${min} et ${max} pixels de côté.`);
  }
  if (SOCIAL_POLICY.avatarRequireSquare && info.width !== info.height) {
    throw new SocialError(400, "IMAGE_NOT_SQUARE", "L’image doit être carrée.");
  }
  return { ...decoded, width: info.width, height: info.height };
}
