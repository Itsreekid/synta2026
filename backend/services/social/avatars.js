// =====================================================
// ADMIN-MANAGED AVATAR CATALOG (owner-created assets; works with an empty catalog)
//
// Images are content-addressed: social-avatars/<slug>/<sha256 of the cleaned bytes>.<ext>.
// Uploading the same file twice writes the same key and changes nothing, so bulk retries are
// idempotent. Every write for one slug is serialized by an advisory lock, and an object is only
// deleted after checking, under that lock, that no catalog row references it (profiles reference
// catalog rows, never keys). Order for every upload: validate + strip metadata → put object →
// commit the row → remove objects that ended up unreferenced (a failure leaves an audited orphan).
// =====================================================
import { SOCIAL_POLICY } from "./policy.js";
import { SocialError, withTransaction } from "./db.js";
import { consumeDurable } from "./rate-limits.js";
import { recordAdminAction } from "../audit-log.js";
import { prepareAvatarImage } from "./avatar-image.js";
import { avatarStorageFromEnv, isAvatarStorageKey } from "./avatar-storage.js";
import { avatarChoicesReady } from "./flags.js";

let storage = null;
async function avatarStorage() {
  storage ??= await avatarStorageFromEnv();
  return storage;
}
/** Tests inject fake/local storage here; null resets to the environment's storage. */
export function configureAvatarStorage(custom) {
  storage = custom;
}

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const CATEGORY = /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/;
const RARITIES = ["common", "rare", "epic", "legendary"];
const EXTENSIONS = { "image/png": "png", "image/webp": "webp", "image/jpeg": "jpg" };

// Usage = Camarades profiles + private personal choices (student_avatar_choices, once migration 202611300001 is applied).
const PROFILE_USAGE = "(SELECT COUNT(*)::int FROM student_profiles p WHERE p.avatar_id = a.id)";
const CHOICE_USAGE = "(SELECT COUNT(*)::int FROM student_avatar_choices c WHERE c.avatar_id = a.id)";
async function usageSql(db) {
  const choices = await avatarChoicesReady(db).catch(() => false);
  return {
    count: choices ? `${PROFILE_USAGE} + ${CHOICE_USAGE}` : PROFILE_USAGE,
    inUse: choices
      ? "(EXISTS (SELECT 1 FROM student_profiles p WHERE p.avatar_id = a.id) OR EXISTS (SELECT 1 FROM student_avatar_choices c WHERE c.avatar_id = a.id))"
      : "EXISTS (SELECT 1 FROM student_profiles p WHERE p.avatar_id = a.id)",
    choices,
  };
}
const adminColumns = usage => `a.id, a.slug, a.name, a.category, a.storage_key IS NOT NULL AS has_image, a.content_type, a.file_size,
  a.width, a.height, a.image_sha256, a.display_order, a.is_active, a.availability, a.rarity, a.created_at, a.updated_at,
  ${usage.count} AS usage_count`;

const view = row => row && ({
  ...row,
  image_url: row.has_image ? `/api/admin/social/avatars/${row.id}/image?v=${row.image_sha256.slice(0, 12)}` : null,
});

async function loadAdminRow(db, avatarId) {
  return view((await db.query(`SELECT ${adminColumns(await usageSql(db))} FROM avatar_catalog a WHERE a.id = $1`, [avatarId])).rows[0]);
}

function lockSlug(client, slug) {
  return client.query("SELECT pg_advisory_xact_lock(hashtext('synta-avatar-slug'), hashtext($1))", [slug]);
}

export function validateMeta(body, { creating }) {
  const meta = {};
  const allowed = ["slug", "name", "category", "displayOrder", "isActive", "availability", "rarity"];
  const unknown = Object.keys(body || {}).filter(key => !allowed.includes(key));
  if (unknown.length) throw new SocialError(400, "INVALID_FIELDS", `Champs inconnus : ${unknown.join(", ")}.`);
  if (creating || "slug" in body) {
    if (!creating) throw new SocialError(400, "SLUG_IMMUTABLE", "L’identifiant d’un avatar ne peut pas changer.");
    if (typeof body.slug !== "string" || !SLUG.test(body.slug)) throw new SocialError(400, "INVALID_SLUG", "Identifiant invalide (a-z, 0-9, tirets, 40 max).");
    meta.slug = body.slug;
  }
  if (creating || "name" in body) {
    const name = typeof body.name === "string" ? body.name.normalize("NFKC").trim() : "";
    if (name.length < 1 || name.length > 60 || /[\u0000-\u001f\u007f‪-‮⁦-⁩]/.test(name)) throw new SocialError(400, "INVALID_NAME", "Nom invalide (1 à 60 caractères).");
    meta.name = name;
  }
  if ("category" in body) {
    if (typeof body.category !== "string" || !CATEGORY.test(body.category)) throw new SocialError(400, "INVALID_CATEGORY", "Catégorie invalide (a-z, 0-9, tirets, 30 max).");
    meta.category = body.category;
  }
  if ("displayOrder" in body) {
    if (!Number.isInteger(body.displayOrder) || Math.abs(body.displayOrder) > 100000) throw new SocialError(400, "INVALID_ORDER", "Ordre invalide.");
    meta.display_order = body.displayOrder;
  }
  if ("isActive" in body) {
    if (typeof body.isActive !== "boolean") throw new SocialError(400, "INVALID_ACTIVE", "Statut invalide.");
    meta.is_active = body.isActive;
  }
  if ("availability" in body) {
    if (!["free", "unlockable"].includes(body.availability)) throw new SocialError(400, "INVALID_AVAILABILITY", "Disponibilité invalide.");
    meta.availability = body.availability;
  }
  if ("rarity" in body) {
    if (body.rarity !== null && !RARITIES.includes(body.rarity)) throw new SocialError(400, "INVALID_RARITY", "Rareté invalide.");
    meta.rarity = body.rarity;
  }
  return meta;
}

// ── Reads ────────────────────────────────────────────────────────────────────

/** Admin list: search (slug/name), category, status filters, page/limit pagination, category counts. */
export async function listAvatarsForAdmin(db, { q = null, category = null, status = "all", page = 1, limit = 24 } = {}) {
  const size = Math.min(Math.max(Number.parseInt(limit, 10) || 24, 1), 100);
  const pageNumber = Math.min(Math.max(Number.parseInt(page, 10) || 1, 1), 10000);
  if (q !== null && (typeof q !== "string" || q.length > 60)) throw new SocialError(400, "INVALID_SEARCH", "Recherche invalide.");
  if (category !== null && !CATEGORY.test(String(category))) throw new SocialError(400, "INVALID_CATEGORY", "Catégorie invalide.");
  if (!["all", "active", "inactive", "no_image", "in_use"].includes(status)) throw new SocialError(400, "INVALID_STATUS", "Statut invalide.");
  const search = q && q.trim() ? `%${q.trim().toLowerCase().replace(/[\\%_]/g, ch => "\\" + ch)}%` : null;
  const usage = await usageSql(db);
  const result = await db.query(
    `SELECT ${adminColumns(usage)}, COUNT(*) OVER() AS total FROM avatar_catalog a
     WHERE ($1::text IS NULL OR lower(a.slug) LIKE $1 OR lower(a.name) LIKE $1)
       AND ($2::text IS NULL OR a.category = $2)
       AND ($3 = 'all' OR ($3 = 'active' AND a.is_active) OR ($3 = 'inactive' AND NOT a.is_active)
            OR ($3 = 'no_image' AND a.storage_key IS NULL)
            OR ($3 = 'in_use' AND ${usage.inUse}))
     ORDER BY a.display_order, a.name, a.id LIMIT $4 OFFSET $5`,
    [search, category, status, size, (pageNumber - 1) * size]
  );
  const categories = (await db.query(
    "SELECT category, COUNT(*)::int AS count FROM avatar_catalog GROUP BY category ORDER BY category")).rows;
  return {
    avatars: result.rows.map(({ total, ...row }) => view(row)),
    total: Number(result.rows[0]?.total || 0), page: pageNumber, limit: size, categories,
  };
}

/** Student list: selectable avatars only (active, free, with an image). May be empty. base: image route prefix. */
export async function listSelectableAvatars(db, base = "/api/social/avatars") {
  const rows = (await db.query(
    `SELECT id, name, category, image_sha256 FROM avatar_catalog
     WHERE is_active AND availability = 'free' AND storage_key IS NOT NULL ORDER BY display_order, name, id`)).rows;
  return rows.map(row => ({
    id: row.id, name: row.name, category: row.category,
    url: `${base}/${row.id}/image?v=${row.image_sha256.slice(0, 12)}`,
  }));
}

/** { url } to redirect to, or { bytes, contentType } to stream (local storage), or null. */
export async function avatarImage(db, avatarId) {
  const row = (await db.query("SELECT storage_key, content_type FROM avatar_catalog WHERE id = $1 AND storage_key IS NOT NULL", [avatarId])).rows[0];
  if (!row) return null;
  const store = await avatarStorage();
  const url = await store.signedUrl(row.storage_key, SOCIAL_POLICY.avatarSignedUrlSeconds);
  if (url) return { url };
  const bytes = await store.read(row.storage_key);
  return bytes ? { bytes, contentType: row.content_type } : null;
}

// ── Writes ───────────────────────────────────────────────────────────────────

export function createAvatar(pool, adminId, body) {
  const meta = validateMeta(body, { creating: true });
  if (meta.is_active) throw new SocialError(400, "IMAGE_REQUIRED", "Ajoute une image avant d’activer l’avatar.");
  return withTransaction(pool, async client => {
    await lockSlug(client, meta.slug);
    const exists = await client.query("SELECT 1 FROM avatar_catalog WHERE slug = $1", [meta.slug]);
    if (exists.rowCount) throw new SocialError(409, "SLUG_TAKEN", "Cet identifiant existe déjà.");
    const row = (await client.query(
      `INSERT INTO avatar_catalog (slug, name, category, display_order, availability, rarity, created_by, updated_by)
       VALUES ($1, $2, COALESCE($3, 'general'), COALESCE($4, 0), COALESCE($5, 'free'), $6, $7, $7) RETURNING id`,
      [meta.slug, meta.name, meta.category ?? null, meta.display_order ?? null, meta.availability ?? null, meta.rarity ?? null, adminId]
    )).rows[0];
    await recordAdminAction(client, { adminId, action: "social.avatar.create", subjectType: "avatar", subjectId: row.id, metadata: { slug: meta.slug } });
    return loadAdminRow(client, row.id);
  });
}

export function updateAvatar(pool, adminId, avatarId, body) {
  const meta = validateMeta(body, { creating: false });
  if (!Object.keys(meta).length) throw new SocialError(400, "INVALID_FIELDS", "Aucune modification.");
  return withTransaction(pool, async client => {
    const current = (await client.query("SELECT id, storage_key, is_active FROM avatar_catalog WHERE id = $1 FOR UPDATE", [avatarId])).rows[0];
    if (!current) throw new SocialError(404, "NOT_FOUND", "Avatar introuvable.");
    if (meta.is_active && !current.storage_key) throw new SocialError(400, "IMAGE_REQUIRED", "Ajoute une image avant d’activer l’avatar.");
    const columns = Object.keys(meta);
    await client.query(
      `UPDATE avatar_catalog SET ${columns.map((column, index) => `${column} = $${index + 2}`).join(", ")},
         updated_by = $${columns.length + 2}, updated_at = NOW() WHERE id = $1`,
      [avatarId, ...columns.map(column => meta[column]), adminId]
    );
    const toggled = "is_active" in meta && meta.is_active !== current.is_active;
    await recordAdminAction(client, {
      adminId, action: toggled ? (meta.is_active ? "social.avatar.activate" : "social.avatar.deactivate") : "social.avatar.update",
      subjectType: "avatar", subjectId: avatarId, metadata: { fields: columns },
    });
    return loadAdminRow(client, avatarId);
  });
}

/** Deletes an object only when no catalog row references it, under the slug lock. Never throws. */
async function removeIfUnreferenced(pool, adminId, key, avatarId) {
  if (!isAvatarStorageKey(key)) return;
  const slug = key.split("/")[1];
  try {
    await withTransaction(pool, async client => {
      await lockSlug(client, slug);
      const referenced = await client.query("SELECT 1 FROM avatar_catalog WHERE storage_key = $1", [key]);
      if (referenced.rowCount) return;
      await (await avatarStorage()).remove(key);
    });
  } catch (error) {
    console.error("[avatars] Unreferenced object not removed (orphan):", key, error.code || error.name);
    await recordAdminAction(pool, { adminId, action: "social.avatar.orphaned_object", subjectType: "avatar",
      subjectId: avatarId || null, metadata: { storageKey: key } }).catch(() => {});
  }
}

/**
 * The single image write path (single upload, replacement and bulk upsert).
 *   target: { avatarId } existing row, or { slug, meta } create-or-reuse by stable slug.
 *   replace: allow replacing a different existing image.
 * Returns { status: "created" | "image_attached" | "replaced" | "unchanged", avatar }.
 */
async function writeImage(pool, adminId, { avatarId = null, slug = null, meta = null, replace = false }, data) {
  const image = prepareAvatarImage(data);
  if (avatarId) {
    slug = (await pool.query("SELECT slug FROM avatar_catalog WHERE id = $1", [avatarId])).rows[0]?.slug;
    if (!slug) throw new SocialError(404, "NOT_FOUND", "Avatar introuvable.");
  }
  const key = `social-avatars/${slug}/${image.sha256}.${EXTENSIONS[image.contentType]}`;
  const existing = (await pool.query("SELECT id, image_sha256 FROM avatar_catalog WHERE slug = $1", [slug])).rows[0];
  if (existing?.image_sha256 === image.sha256) {
    return { status: "unchanged", avatar: await loadAdminRow(pool, existing.id) }; // idempotent retry: no upload
  }
  await (await avatarStorage()).upload(key, image.bytes, image.contentType);
  let outcome;
  try {
    outcome = await withTransaction(pool, async client => {
      await lockSlug(client, slug);
      const row = (await client.query(
        "SELECT id, storage_key, image_sha256 FROM avatar_catalog WHERE slug = $1 FOR UPDATE", [slug])).rows[0];
      if (avatarId && row?.id !== avatarId) throw new SocialError(404, "NOT_FOUND", "Avatar introuvable.");
      if (row?.image_sha256 === image.sha256) return { status: "unchanged", id: row.id, previousKey: null };
      if (row?.storage_key && !replace) {
        throw new SocialError(409, "AVATAR_EXISTS", "Un avatar avec cet identifiant a déjà une autre image.", { avatarId: row.id });
      }
      await consumeDurable(client, `social.avatar-upload:${adminId}`, SOCIAL_POLICY.durableLimits.avatarUpload);
      const imageValues = [key, image.sha256, image.contentType, image.bytes.length, image.width, image.height, adminId];
      let id = row?.id;
      if (!row) {
        id = (await client.query(
          `INSERT INTO avatar_catalog (slug, name, category, display_order, availability, rarity, is_active,
             storage_key, image_sha256, content_type, file_size, width, height, created_by, updated_by)
           VALUES ($1, $2, COALESCE($3, 'general'), COALESCE($4, 0), COALESCE($5, 'free'), $6, COALESCE($7, false),
             $8, $9, $10, $11, $12, $13, $14, $14) RETURNING id`,
          [slug, meta.name, meta.category ?? null, meta.display_order ?? null, meta.availability ?? null, meta.rarity ?? null,
            meta.is_active ?? null, ...imageValues])).rows[0].id;
      } else {
        await client.query(
          `UPDATE avatar_catalog SET storage_key = $2, image_sha256 = $3, content_type = $4, file_size = $5, width = $6, height = $7,
             updated_by = $8, updated_at = NOW() WHERE id = $1`, [row.id, ...imageValues]);
      }
      const status = !row ? "created" : row.storage_key ? "replaced" : "image_attached";
      await recordAdminAction(client, {
        adminId, action: { created: "social.avatar.create_with_image", replaced: "social.avatar.image_replace", image_attached: "social.avatar.image_upload" }[status],
        subjectType: "avatar", subjectId: id,
        metadata: { slug, contentType: image.contentType, bytes: image.bytes.length, width: image.width, height: image.height, strippedBytes: image.strippedBytes },
      });
      return { status, id, previousKey: status === "replaced" ? row.storage_key : null };
    });
  } catch (error) {
    await removeIfUnreferenced(pool, adminId, key, avatarId);
    throw error;
  }
  if (outcome.previousKey && outcome.previousKey !== key) await removeIfUnreferenced(pool, adminId, outcome.previousKey, outcome.id);
  return { status: outcome.status, avatar: await loadAdminRow(pool, outcome.id) };
}

/** Upload or replace the image of an existing catalog entry. */
export function uploadAvatarImage(pool, adminId, avatarId, data, { replace = true } = {}) {
  return writeImage(pool, adminId, { avatarId, replace }, data);
}

/**
 * Bulk item: create-or-reuse by stable slug, idempotent. Retrying the same file returns "unchanged";
 * a different file for an existing slug is refused (409) unless replace is true. New entries are
 * inactive unless isActive is true.
 */
export function upsertAvatarBySlug(pool, adminId, slug, body) {
  const { data, replace = false, ...rest } = body || {};
  const meta = validateMeta({ ...rest, slug }, { creating: true });
  if (typeof replace !== "boolean") throw new SocialError(400, "INVALID_FIELDS", "Requête invalide.");
  return writeImage(pool, adminId, { slug: meta.slug, meta, replace }, data);
}

/** Deletion only when no profile references the avatar (otherwise deactivate it). */
export async function deleteAvatar(pool, adminId, avatarId) {
  const removed = await withTransaction(pool, async client => {
    const current = (await client.query("SELECT id, slug, storage_key FROM avatar_catalog WHERE id = $1", [avatarId])).rows[0];
    if (!current) throw new SocialError(404, "NOT_FOUND", "Avatar introuvable.");
    await lockSlug(client, current.slug);
    await client.query("SELECT 1 FROM avatar_catalog WHERE id = $1 FOR UPDATE", [avatarId]);
    // Profiles selecting this avatar take a share lock on the row through the FK; count under the row lock.
    // Personal choices take the same share lock (assertSelectableAvatar), so they are counted under the row lock too.
    const usage = await usageSql(client);
    const used = (await client.query(`SELECT ${usage.count} AS count FROM avatar_catalog a WHERE a.id = $1`, [avatarId])).rows[0].count;
    if (used > 0) throw new SocialError(409, "AVATAR_IN_USE", `Avatar utilisé par ${used} élève(s) : désactive-le plutôt.`, { usage: used });
    await client.query("DELETE FROM avatar_catalog WHERE id = $1", [avatarId]);
    await recordAdminAction(client, { adminId, action: "social.avatar.delete", subjectType: "avatar", subjectId: avatarId, metadata: { slug: current.slug } });
    return current.storage_key;
  });
  if (removed) await removeIfUnreferenced(pool, adminId, removed, avatarId);
}
