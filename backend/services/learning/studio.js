// =====================================================
// LEARNING STUDIO — programmes, competencies and the activity bank (admin side)
// Content edits go to learning_activities.draft; « Publier » validates the draft and writes a NEW immutable row in
// learning_activity_versions. Associations (audience, competencies, programmes, courses, access) are not versioned:
// they apply immediately and every change is written to admin_audit_log. Attempts pin the version they were graded
// against, so editing never rewrites a student's history.
// =====================================================
import { levelLabel, parseLevels } from "../course-catalog.js";
import { recordAdminAction } from "../audit-log.js";
import { ACTIVITY_TYPES, activityType, contentHash, validateActivityBody } from "./types/index.js";
import { LearningError, LOCALE, PROGRAMMING_LANGUAGE, SLUG, UUID, badRequest, conflict, inTransaction, integerIn, notFound } from "./common.js";

const STATUSES = ["draft", "published", "archived"];
const uuidList = (value, path, errors, max = 50) => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > max) { errors.push({ path, message: `doit être une liste (au plus ${max}).` }); return []; }
  const ids = [...new Set(value.map(item => String(item).trim().toLowerCase()))];
  ids.forEach((id, index) => { if (!UUID.test(id)) errors.push({ path: `${path}[${index}]`, message: "identifiant invalide." }); });
  return ids.filter(id => UUID.test(id));
};
const optionalText = (value, path, errors, max) => {
  if (value === undefined || value === null || String(value).trim() === "") return null;
  const text = String(value).replace(/\r\n?/g, "\n").trim();
  if (text.length > max) errors.push({ path, message: `dépasse ${max} caractères.` });
  return text;
};
const requiredText = (value, path, errors, max) => {
  const text = optionalText(value, path, errors, max);
  if (!text) errors.push({ path, message: "est obligatoire." });
  else if (text.includes("\n")) errors.push({ path, message: "doit tenir sur une ligne." });
  return text;
};
const audit = (client, adminId, action, subjectType, subjectId, metadata = {}) =>
  recordAdminAction(client, { adminId, action, subjectType, subjectId, metadata });

function levelsOf(raw, path, errors) {
  try { return parseLevels(raw ?? []); } catch (error) { errors.push({ path, message: error.message }); return []; }
}

// ── Reference data ─────────────────────────────────────────────────────────────────────────────────────────────

export async function studioMeta(db) {
  const [subjects, programmes, competencies, courses] = await Promise.all([
    db.query("SELECT id, kind, label FROM course_categories ORDER BY kind, sort_order, label"),
    listProgrammes(db),
    db.query(`SELECT id, slug, label, status, subject_category_id FROM learning_competencies ORDER BY sort_order, label`),
    db.query("SELECT id, title, is_published FROM courses ORDER BY title LIMIT 500"),
  ]);
  return {
    types: ACTIVITY_TYPES.map(type => ({ type, label: activityType(type).label })),
    subjects: subjects.rows, programmes, competencies: competencies.rows, courses: courses.rows,
  };
}

// ── Programmes ────────────────────────────────────────────────────────────────────────────────────────────────

export async function listProgrammes(db) {
  const { rows } = await db.query(
    `SELECT p.id, p.slug, p.title, p.description, p.kind, p.subject_category_id, p.content_locale, p.status, p.sort_order, p.updated_at,
            COALESCE((SELECT json_agg(json_build_object('id', l.id, 'code', l.code, 'label', l.label) ORDER BY l.sort_order, l.code)
                      FROM learning_programme_levels l WHERE l.programme_id = p.id), '[]') AS levels,
            COALESCE((SELECT json_agg(json_build_object('class', a.class, 'branch', a.branch) ORDER BY a.class, a.branch NULLS FIRST)
                      FROM learning_programme_audiences a WHERE a.programme_id = p.id), '[]') AS audiences,
            COALESCE((SELECT json_agg(pc.competency_id ORDER BY pc.sort_order) FROM learning_programme_competencies pc
                      WHERE pc.programme_id = p.id), '[]') AS competency_ids,
            (SELECT COUNT(*)::int FROM learning_activity_programmes ap WHERE ap.programme_id = p.id) AS activity_count,
            (SELECT COUNT(*)::int FROM learning_programme_memberships m WHERE m.programme_id = p.id AND m.status = 'active') AS member_count
     FROM learning_programmes p ORDER BY p.status = 'archived', p.sort_order, p.title`
  );
  return rows.map(row => ({ ...row, audiences: row.audiences.map(level => ({ ...level, label: levelLabel(level) })) }));
}

function parseProgramme(body) {
  const errors = [];
  const slug = String(body?.slug ?? "").trim().toLowerCase();
  if (!SLUG.test(slug) || slug.length < 2 || slug.length > 60) errors.push({ path: "slug", message: "2 à 60 caractères a-z, 0-9 et tirets (ex. bac-informatique)." });
  const kind = body?.kind;
  if (!["academic", "independent"].includes(kind)) errors.push({ path: "kind", message: "doit être academic ou independent." });
  const status = body?.status ?? "draft";
  if (!STATUSES.includes(status)) errors.push({ path: "status", message: "statut inconnu." });
  const contentLocale = String(body?.contentLocale ?? "fr").trim();
  if (!LOCALE.test(contentLocale)) errors.push({ path: "contentLocale", message: "code de langue invalide (ex. fr, ar, en)." });
  const subjectId = body?.subjectId ? String(body.subjectId).toLowerCase() : null;
  if (subjectId && !UUID.test(subjectId)) errors.push({ path: "subjectId", message: "identifiant invalide." });
  const audiences = levelsOf(body?.audiences, "audiences", errors);
  if (kind === "academic" && !audiences.length) errors.push({ path: "audiences", message: "un programme scolaire cible au moins une classe." });
  if (kind === "independent" && audiences.length) errors.push({ path: "audiences", message: "un programme indépendant est ouvert à tous : pas de classe." });
  const seenCodes = new Set();
  const levels = (Array.isArray(body?.levels) ? body.levels : []).slice(0, 30).map((level, index) => {
    const code = String(level?.code ?? "").trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{0,29}$/.test(code)) errors.push({ path: `levels[${index}].code`, message: "1 à 30 caractères a-z, 0-9 et tirets (ex. b1)." });
    else if (seenCodes.has(code)) errors.push({ path: `levels[${index}].code`, message: "code en double." });
    seenCodes.add(code);
    return { code, label: requiredText(level?.label, `levels[${index}].label`, errors, 60) };
  });
  const programme = {
    slug, kind, status, contentLocale, subjectId, audiences, levels,
    title: requiredText(body?.title, "title", errors, 120),
    description: optionalText(body?.description, "description", errors, 2000),
    sortOrder: integerIn(body?.sortOrder, { min: -100000, max: 100000, fallback: 0, path: "sortOrder", errors }),
    competencyIds: uuidList(body?.competencyIds, "competencyIds", errors, 300),
  };
  if (errors.length) throw badRequest("Programme invalide.", errors);
  return programme;
}

/**
 * Matière rule (server side, not only in the dropdown): a school programme uses an academic matière (kind 'subject');
 * an independent programme may use a matière or a formation category. Matières are organisation, never access.
 */
async function checkProgrammeSubject(db, input) {
  if (!input.subjectId) return;
  const { rows: [category] } = await db.query("SELECT kind FROM course_categories WHERE id = $1", [input.subjectId]);
  if (!category) throw badRequest("Programme invalide.", [{ path: "subjectId", message: "matière introuvable." }]);
  if (input.kind === "academic" && category.kind !== "subject") {
    throw badRequest("Programme invalide.", [{ path: "subjectId", message: "un programme scolaire utilise une matière, pas une catégorie de formation." }]);
  }
}

/**
 * Non-blocking: the classes of a school programme that its matière is not configured for (admin « Matières » page).
 * A matière with no level rows is available for every level, as for courses.
 */
export async function programmeWarnings(db, programmeId) {
  const { rows } = await db.query(
    `SELECT a.class, a.branch, c.label AS subject
     FROM learning_programmes p
     JOIN course_categories c ON c.id = p.subject_category_id AND c.kind = 'subject'
     JOIN learning_programme_audiences a ON a.programme_id = p.id
     WHERE p.id = $1 AND p.kind = 'academic'
       AND EXISTS (SELECT 1 FROM course_subject_levels s WHERE s.category_id = c.id)
       AND NOT EXISTS (SELECT 1 FROM course_subject_levels s WHERE s.category_id = c.id AND s.class = a.class
                         AND (s.branch IS NULL OR s.branch = a.branch))
     ORDER BY a.class, a.branch NULLS FIRST`, [programmeId]);
  if (!rows.length) return [];
  return [`La matière « ${rows[0].subject} » n'est pas configurée pour : ${rows.map(levelLabel).join(", ")}. `
    + "Le programme est enregistré ; vérifie la page Matières ou les classes du programme."];
}

export async function saveProgramme(db, adminId, id, body) {
  const input = parseProgramme(body);
  await checkProgrammeSubject(db, input);
  return inTransaction(db, async client => {
    let programmeId = id;
    if (id) {
      const { rows: [current] } = await client.query("SELECT kind FROM learning_programmes WHERE id = $1 FOR UPDATE", [id]);
      if (!current) throw notFound("Programme introuvable.");
      if (current.kind !== input.kind) throw conflict("Le type d'un programme (scolaire / indépendant) ne peut pas changer.");
      await client.query(
        `UPDATE learning_programmes SET slug = $2, title = $3, description = $4, subject_category_id = $5, content_locale = $6,
           status = $7, sort_order = $8, updated_at = NOW(),
           published_at = CASE WHEN $7 = 'published' THEN COALESCE(published_at, NOW()) ELSE published_at END,
           archived_at = CASE WHEN $7 = 'archived' THEN COALESCE(archived_at, NOW()) ELSE NULL END
         WHERE id = $1`,
        [id, input.slug, input.title, input.description, input.subjectId, input.contentLocale, input.status, input.sortOrder]);
    } else {
      ({ rows: [{ id: programmeId }] } = await client.query(
        `INSERT INTO learning_programmes (slug, title, description, kind, subject_category_id, content_locale, status, sort_order, created_by,
           published_at, archived_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CASE WHEN $7 = 'published' THEN NOW() END, CASE WHEN $7 = 'archived' THEN NOW() END)
         RETURNING id`,
        [input.slug, input.title, input.description, input.kind, input.subjectId, input.contentLocale, input.status, input.sortOrder, adminId]));
    }
    await client.query("DELETE FROM learning_programme_audiences WHERE programme_id = $1", [programmeId]);
    for (const level of input.audiences) {
      await client.query("INSERT INTO learning_programme_audiences (programme_id, class, branch) VALUES ($1, $2, $3)", [programmeId, level.class, level.branch]);
    }
    // Levels are matched by code: labels and order update in place; a removed level must be unused (FK RESTRICT).
    const codes = input.levels.map(level => level.code);
    await client.query("DELETE FROM learning_programme_levels WHERE programme_id = $1 AND NOT (code = ANY($2::text[]))", [programmeId, codes]);
    for (const [index, level] of input.levels.entries()) {
      await client.query(
        `INSERT INTO learning_programme_levels (programme_id, code, label, sort_order) VALUES ($1, $2, $3, $4)
         ON CONFLICT (programme_id, code) DO UPDATE SET label = EXCLUDED.label, sort_order = EXCLUDED.sort_order`,
        [programmeId, level.code, level.label, index * 10]);
    }
    await client.query("DELETE FROM learning_programme_competencies WHERE programme_id = $1", [programmeId]);
    for (const [index, competencyId] of input.competencyIds.entries()) {
      await client.query("INSERT INTO learning_programme_competencies (programme_id, competency_id, sort_order) VALUES ($1, $2, $3)",
        [programmeId, competencyId, index * 10]);
    }
    await audit(client, adminId, id ? "learning.programme.update" : "learning.programme.create", "learning_programme", programmeId,
      { slug: input.slug, status: input.status, kind: input.kind, levels: codes.length, audiences: input.audiences.length });
    return programmeId;
  });
}

// ── Competencies ──────────────────────────────────────────────────────────────────────────────────────────────

export async function listCompetencies(db, { q = null, subjectId = null, programmeId = null, status = null } = {}) {
  const { rows } = await db.query(
    `SELECT c.id, c.slug, c.label, c.description, c.subject_category_id, c.parent_id, c.status, c.sort_order, c.updated_at,
            COALESCE((SELECT json_agg(pc.programme_id) FROM learning_programme_competencies pc WHERE pc.competency_id = c.id), '[]') AS programme_ids,
            (SELECT COUNT(*)::int FROM learning_activity_competencies ac WHERE ac.competency_id = c.id) AS activity_count
     FROM learning_competencies c
     WHERE ($1::text IS NULL OR c.label ILIKE '%' || $1 || '%' OR c.slug ILIKE '%' || $1 || '%')
       AND ($2::uuid IS NULL OR c.subject_category_id = $2)
       AND ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM learning_programme_competencies pc WHERE pc.competency_id = c.id AND pc.programme_id = $3))
       AND ($4::text IS NULL OR c.status = $4)
     ORDER BY c.status, c.sort_order, c.label LIMIT 1000`,
    [q ? String(q).slice(0, 80) : null, UUID.test(subjectId ?? "") ? subjectId : null, UUID.test(programmeId ?? "") ? programmeId : null,
      ["active", "archived"].includes(status) ? status : null]);
  return rows;
}

export function parseCompetency(body, basePath = "") {
  const errors = [];
  const path = name => basePath + name;
  const slug = String(body?.slug ?? "").trim().toLowerCase();
  if (!SLUG.test(slug) || slug.length < 2 || slug.length > 60) errors.push({ path: path("slug"), message: "2 à 60 caractères a-z, 0-9 et tirets (ex. boucles-for)." });
  const status = body?.status ?? "active";
  if (!["active", "archived"].includes(status)) errors.push({ path: path("status"), message: "doit être active ou archived." });
  const subjectId = body?.subjectId ? String(body.subjectId).toLowerCase() : null;
  if (subjectId && !UUID.test(subjectId)) errors.push({ path: path("subjectId"), message: "identifiant invalide." });
  const parentId = body?.parentId ? String(body.parentId).toLowerCase() : null;
  if (parentId && !UUID.test(parentId)) errors.push({ path: path("parentId"), message: "identifiant invalide." });
  return {
    errors,
    value: {
      slug, status, subjectId, parentId,
      label: requiredText(body?.label, path("label"), errors, 80),
      description: optionalText(body?.description, path("description"), errors, 500),
      sortOrder: integerIn(body?.sortOrder, { min: -100000, max: 100000, fallback: 0, path: path("sortOrder"), errors }),
      programmeIds: uuidList(body?.programmeIds, path("programmeIds"), errors),
    },
  };
}

/** Insert or update by id (admin form) or by slug (import). Returns the competency id. */
export async function writeCompetency(client, adminId, id, value, { bySlug = false } = {}) {
  let competencyId = id;
  if (bySlug) {
    ({ rows: [{ id: competencyId }] } = await client.query(
      `INSERT INTO learning_competencies (id, slug, label, description, subject_category_id, parent_id, status, sort_order, created_by)
       VALUES (COALESCE($9::uuid, gen_random_uuid()), $1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (slug) DO UPDATE SET label = EXCLUDED.label, description = EXCLUDED.description,
         subject_category_id = EXCLUDED.subject_category_id, updated_at = NOW()
       RETURNING id`,
      [value.slug, value.label, value.description, value.subjectId, value.parentId, value.status, value.sortOrder, adminId, value.id ?? null]));
  } else if (id) {
    if (value.parentId === id) throw badRequest("Une compétence ne peut pas être son propre parent.");
    const { rowCount } = await client.query(
      `UPDATE learning_competencies SET slug = $2, label = $3, description = $4, subject_category_id = $5, parent_id = $6, status = $7,
         sort_order = $8, updated_at = NOW() WHERE id = $1`,
      [id, value.slug, value.label, value.description, value.subjectId, value.parentId, value.status, value.sortOrder]);
    if (!rowCount) throw notFound("Compétence introuvable.");
  } else {
    ({ rows: [{ id: competencyId }] } = await client.query(
      `INSERT INTO learning_competencies (slug, label, description, subject_category_id, parent_id, status, sort_order, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [value.slug, value.label, value.description, value.subjectId, value.parentId, value.status, value.sortOrder, adminId]));
  }
  if (value.parentId) {
    // One level of grouping only: the parent must itself be a top-level competency.
    const { rows: [parent] } = await client.query("SELECT parent_id FROM learning_competencies WHERE id = $1", [value.parentId]);
    if (!parent) throw badRequest("Compétence parente introuvable.");
    if (parent.parent_id) throw badRequest("La compétence parente doit être une compétence principale (un seul niveau de regroupement).");
  }
  if (!bySlug || value.programmeIds.length) {
    if (!bySlug) await client.query("DELETE FROM learning_programme_competencies WHERE competency_id = $1", [competencyId]);
    for (const programmeId of value.programmeIds) {
      await client.query(`INSERT INTO learning_programme_competencies (programme_id, competency_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [programmeId, competencyId]);
    }
  }
  return competencyId;
}

export async function saveCompetency(db, adminId, id, body) {
  const { errors, value } = parseCompetency(body);
  if (errors.length) throw badRequest("Compétence invalide.", errors);
  return inTransaction(db, async client => {
    const competencyId = await writeCompetency(client, adminId, id, value);
    await audit(client, adminId, id ? "learning.competency.update" : "learning.competency.create", "learning_competency", competencyId,
      { slug: value.slug, status: value.status, programmes: value.programmeIds.length });
    return competencyId;
  });
}

// ── Activities: input parsing ─────────────────────────────────────────────────────────────────────────────────

/**
 * Normalizes admin/import input. Returns { errors, meta, body } where body = validated { content, solution, evaluation }.
 * `basePath` prefixes error paths (imports use « activities[3]. »).
 */
export function parseActivityInput(input, { basePath = "", partial = false } = {}) {
  const errors = [];
  const path = name => basePath + name;
  const meta = {};
  const has = key => !partial || Object.hasOwn(input ?? {}, key);

  if (has("externalId")) {
    const value = input?.externalId;
    meta.externalId = value === undefined || value === null || value === "" ? null : String(value).trim();
    if (meta.externalId && !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/.test(meta.externalId)) {
      errors.push({ path: path("externalId"), message: "1 à 100 caractères A-Z, a-z, 0-9, . _ : - (ex. bac-info-boucles-001)." });
    }
  }
  if (has("type")) {
    meta.type = input?.type;
    if (!ACTIVITY_TYPES.includes(meta.type)) errors.push({ path: path("type"), message: `type inconnu (${ACTIVITY_TYPES.join(", ")}).` });
  }
  if (has("title")) meta.title = requiredText(input?.title, path("title"), errors, 150);
  if (has("subjectId")) {
    meta.subjectId = input?.subjectId ? String(input.subjectId).toLowerCase() : null;
    if (meta.subjectId && !UUID.test(meta.subjectId)) errors.push({ path: path("subjectId"), message: "identifiant invalide." });
  }
  if (has("contentLocale")) {
    meta.contentLocale = String(input?.contentLocale ?? "fr").trim();
    if (!LOCALE.test(meta.contentLocale)) errors.push({ path: path("contentLocale"), message: "code de langue invalide (ex. fr, ar, en)." });
  }
  if (has("programmingLanguage")) {
    const value = input?.programmingLanguage;
    meta.programmingLanguage = value === undefined || value === null || value === "" ? null : String(value).trim().toLowerCase();
    if (meta.programmingLanguage && !PROGRAMMING_LANGUAGE.test(meta.programmingLanguage)) {
      errors.push({ path: path("programmingLanguage"), message: "langage invalide (ex. python, sql, javascript)." });
    }
  }
  if (has("difficulty")) meta.difficulty = integerIn(input?.difficulty, { min: 1, max: 5, fallback: 2, path: path("difficulty"), errors });
  if (has("estimatedSeconds")) meta.estimatedSeconds = integerIn(input?.estimatedSeconds, { min: 10, max: 7200, fallback: 60, path: path("estimatedSeconds"), errors });
  if (has("audience")) {
    const audience = input?.audience ?? { type: "general" };
    meta.audienceType = audience?.type;
    if (!["general", "academic"].includes(meta.audienceType)) errors.push({ path: path("audience.type"), message: "doit être general ou academic." });
    meta.levels = levelsOf(audience?.levels, path("audience.levels"), errors);
    if (meta.audienceType === "academic" && !meta.levels.length) errors.push({ path: path("audience.levels"), message: "au moins une classe pour une activité scolaire." });
    if (meta.audienceType === "general" && meta.levels.length) errors.push({ path: path("audience.levels"), message: "une activité générale n'a pas de classe." });
  }
  if (has("access")) {
    meta.access = input?.access ?? "free";
    if (!["free", "premium"].includes(meta.access)) errors.push({ path: path("access"), message: "doit être free ou premium." });
  }
  if (has("courseIds")) meta.courseIds = uuidList(input?.courseIds, path("courseIds"), errors, 20);
  if (has("competencyIds")) meta.competencyIds = uuidList(input?.competencyIds, path("competencyIds"), errors, 20);
  if (has("programmes")) {
    const list = input?.programmes ?? [];
    if (!Array.isArray(list) || list.length > 20) errors.push({ path: path("programmes"), message: "doit être une liste (au plus 20)." });
    const seen = new Set();
    meta.programmes = (Array.isArray(list) ? list : []).map((link, index) => {
      const programmeId = String(link?.programmeId ?? "").toLowerCase();
      const levelId = link?.levelId ? String(link.levelId).toLowerCase() : null;
      if (!UUID.test(programmeId)) errors.push({ path: path(`programmes[${index}].programmeId`), message: "identifiant invalide." });
      else if (seen.has(programmeId)) errors.push({ path: path(`programmes[${index}].programmeId`), message: "programme en double." });
      seen.add(programmeId);
      if (levelId && !UUID.test(levelId)) errors.push({ path: path(`programmes[${index}].levelId`), message: "identifiant invalide." });
      const sortOrder = integerIn(link?.sortOrder, { min: -100000, max: 100000, fallback: 0, path: path(`programmes[${index}].sortOrder`), errors });
      return { programmeId, levelId, sortOrder };
    });
  }
  let body = null;
  if (has("content") || has("solution") || has("evaluation")) {
    if (!meta.type && partial) errors.push({ path: path("type"), message: "est obligatoire pour modifier le contenu." });
    else if (ACTIVITY_TYPES.includes(meta.type)) {
      const checked = validateActivityBody(meta.type, { content: input?.content, solution: input?.solution, evaluation: input?.evaluation });
      if (checked.ok) body = { content: checked.content, solution: checked.solution, evaluation: checked.evaluation };
      else errors.push(...checked.errors.map(error => ({ path: path(error.path), message: error.message })));
    }
  }
  return { errors, meta, body };
}

/** Checks that referenced rows exist, with path-precise errors (before the FKs would answer with a generic 23503). */
export async function checkReferences(db, meta, basePath = "") {
  const errors = [];
  const missing = async (sql, ids) => {
    if (!ids.length) return new Set();
    const { rows } = await db.query(sql, [ids]);
    const found = new Set(rows.map(row => row.id));
    return new Set(ids.filter(id => !found.has(id)));
  };
  if (meta.subjectId) {
    const absent = await missing("SELECT id FROM course_categories WHERE id = ANY($1::uuid[])", [meta.subjectId]);
    if (absent.size) errors.push({ path: basePath + "subjectId", message: "matière introuvable." });
  }
  for (const [key, sql, label] of [
    ["competencyIds", "SELECT id FROM learning_competencies WHERE id = ANY($1::uuid[])", "compétence introuvable."],
    ["courseIds", "SELECT id FROM courses WHERE id = ANY($1::uuid[])", "cours introuvable."],
  ]) {
    const ids = meta[key] ?? [];
    const absent = await missing(sql, ids);
    ids.forEach((id, index) => { if (absent.has(id)) errors.push({ path: `${basePath}${key}[${index}]`, message: label }); });
  }
  const links = meta.programmes ?? [];
  if (links.length) {
    const { rows } = await db.query(
      `SELECT p.id, COALESCE(json_agg(l.id) FILTER (WHERE l.id IS NOT NULL), '[]') AS level_ids
       FROM learning_programmes p LEFT JOIN learning_programme_levels l ON l.programme_id = p.id
       WHERE p.id = ANY($1::uuid[]) GROUP BY p.id`, [links.map(link => link.programmeId)]);
    const byId = new Map(rows.map(row => [row.id, new Set(row.level_ids)]));
    links.forEach((link, index) => {
      if (!byId.has(link.programmeId)) errors.push({ path: `${basePath}programmes[${index}].programmeId`, message: "programme introuvable." });
      else if (link.levelId && !byId.get(link.programmeId).has(link.levelId)) {
        errors.push({ path: `${basePath}programmes[${index}].levelId`, message: "ce niveau n'appartient pas à ce programme." });
      }
    });
  }
  return errors;
}

// ── Activities: writes ────────────────────────────────────────────────────────────────────────────────────────

async function replaceAssociations(client, activityId, meta) {
  if (meta.levels !== undefined) {
    await client.query("DELETE FROM learning_activity_audiences WHERE activity_id = $1", [activityId]);
    for (const level of meta.levels) {
      await client.query("INSERT INTO learning_activity_audiences (activity_id, class, branch) VALUES ($1, $2, $3)", [activityId, level.class, level.branch]);
    }
  }
  if (meta.competencyIds !== undefined) {
    await client.query("DELETE FROM learning_activity_competencies WHERE activity_id = $1", [activityId]);
    for (const competencyId of meta.competencyIds) {
      await client.query("INSERT INTO learning_activity_competencies (activity_id, competency_id) VALUES ($1, $2)", [activityId, competencyId]);
    }
  }
  if (meta.programmes !== undefined) {
    await client.query("DELETE FROM learning_activity_programmes WHERE activity_id = $1", [activityId]);
    for (const link of meta.programmes) {
      await client.query("INSERT INTO learning_activity_programmes (activity_id, programme_id, level_id, sort_order) VALUES ($1, $2, $3, $4)",
        [activityId, link.programmeId, link.levelId, link.sortOrder ?? 0]);
    }
  }
  if (meta.courseIds !== undefined) {
    await client.query("DELETE FROM learning_activity_courses WHERE activity_id = $1", [activityId]);
    for (const courseId of meta.courseIds) {
      await client.query("INSERT INTO learning_activity_courses (activity_id, course_id) VALUES ($1, $2)", [activityId, courseId]);
    }
  }
}

/** Creates a draft activity. `meta` and `body` come from parseActivityInput (full, not partial). */
export async function insertActivity(client, adminId, meta, body) {
  const draft = { title: meta.title, ...body };
  const insert = client.query(
    `INSERT INTO learning_activities (external_id, type, title, subject_category_id, content_locale, programming_language, difficulty,
       estimated_seconds, audience_type, access_level, status, draft, content_hash, created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'draft', $11, $12, $13, $13) RETURNING id`,
    [meta.externalId ?? null, meta.type, meta.title, meta.subjectId ?? null, meta.contentLocale ?? "fr", meta.programmingLanguage ?? null,
      meta.difficulty ?? 2, meta.estimatedSeconds ?? 60, meta.audienceType ?? "general", meta.access ?? "free",
      JSON.stringify(draft), contentHash(meta.type, body.content, body.solution), adminId]);
  const { rows: [row] } = await insert.catch(error => {
    // Before the held migration 202612080001 the database refuses the new type: say so instead of a server error.
    if (error.code === "23514" && meta.type === "code_challenge") {
      throw new LearningError(409, "Les défis de code seront disponibles après la migration 202612080001_learning_code_challenge.sql.");
    }
    throw error;
  });
  await replaceAssociations(client, row.id, meta);
  return row.id;
}

/** Updates identity fields, associations and (when given) the draft. Never touches published versions. */
export async function updateActivity(client, adminId, id, meta, body) {
  const { rows: [current] } = await client.query(
    "SELECT id, type, title, status, current_version_id, draft FROM learning_activities WHERE id = $1 FOR UPDATE", [id]);
  if (!current) throw notFound("Activité introuvable.");
  if (meta.type && meta.type !== current.type && current.current_version_id) {
    throw conflict("Le type d'une activité déjà publiée ne peut pas changer : crée une nouvelle activité.");
  }
  const type = meta.type ?? current.type;
  let draft = null;
  // A first edit after publication starts the draft from the published title (the row keeps it in sync).
  if (body) draft = { title: meta.title ?? current.draft?.title ?? current.title, ...body };
  else if (meta.title && current.draft) draft = { ...current.draft, title: meta.title };
  await client.query(
    `UPDATE learning_activities SET
       external_id = CASE WHEN $2 THEN $3 ELSE external_id END,
       type = $4, title = COALESCE($5, title),
       subject_category_id = CASE WHEN $6 THEN $7::uuid ELSE subject_category_id END,
       content_locale = COALESCE($8, content_locale),
       programming_language = CASE WHEN $9 THEN $10 ELSE programming_language END,
       difficulty = COALESCE($11, difficulty), estimated_seconds = COALESCE($12, estimated_seconds),
       audience_type = COALESCE($13, audience_type), access_level = COALESCE($14, access_level),
       draft = COALESCE($15::jsonb, draft), content_hash = COALESCE($16, content_hash),
       updated_by = $17, updated_at = NOW()
     WHERE id = $1`,
    [id, meta.externalId !== undefined, meta.externalId ?? null, type, meta.title ?? null,
      meta.subjectId !== undefined, meta.subjectId ?? null, meta.contentLocale ?? null,
      meta.programmingLanguage !== undefined, meta.programmingLanguage ?? null,
      meta.difficulty ?? null, meta.estimatedSeconds ?? null, meta.audienceType ?? null, meta.access ?? null,
      draft ? JSON.stringify(draft) : null, body ? contentHash(type, body.content, body.solution) : null, adminId]);
  await replaceAssociations(client, id, meta);
  return id;
}

async function publishChecks(client, id) {
  const { rows: [row] } = await client.query(
    `SELECT a.audience_type, a.access_level,
            (SELECT COUNT(*)::int FROM learning_activity_audiences x WHERE x.activity_id = a.id) AS levels,
            (SELECT COUNT(*)::int FROM learning_activity_programmes x WHERE x.activity_id = a.id) AS programmes,
            (SELECT COUNT(*)::int FROM learning_activity_courses x WHERE x.activity_id = a.id) AS courses
     FROM learning_activities a WHERE a.id = $1`, [id]);
  const errors = [];
  if (!row.programmes) errors.push({ path: "programmes", message: "relie l'activité à au moins un programme avant de la publier." });
  if (row.audience_type === "academic" && !row.levels) errors.push({ path: "audience.levels", message: "une activité scolaire cible au moins une classe." });
  if (row.access_level === "premium" && !row.courses) errors.push({ path: "courseIds", message: "une activité premium doit être liée à au moins un cours." });
  return errors;
}

/** Writes a new immutable version from the draft and makes it current. */
export async function publishActivity(client, adminId, id) {
  const { rows: [current] } = await client.query(
    "SELECT id, type, status, draft, current_version_id FROM learning_activities WHERE id = $1 FOR UPDATE", [id]);
  if (!current) throw notFound("Activité introuvable.");
  if (!current.draft) throw conflict(current.status === "published" ? "Aucune modification à publier." : "Brouillon vide.");
  const checked = validateActivityBody(current.type, current.draft);
  const errors = checked.ok ? [] : checked.errors;
  if (!current.draft.title) errors.push({ path: "title", message: "est obligatoire." });
  errors.push(...await publishChecks(client, id));
  if (errors.length) throw new LearningError(400, "Publication impossible.", errors);
  const { rows: [{ next }] } = await client.query(
    "SELECT COALESCE(MAX(version), 0) + 1 AS next FROM learning_activity_versions WHERE activity_id = $1", [id]);
  const hash = contentHash(current.type, checked.content, checked.solution);
  const { rows: [version] } = await client.query(
    `INSERT INTO learning_activity_versions (activity_id, version, type, title, content, solution, evaluation, content_hash, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id, version`,
    [id, next, current.type, current.draft.title, JSON.stringify(checked.content), JSON.stringify(checked.solution),
      JSON.stringify(checked.evaluation), hash, adminId]);
  await client.query(
    `UPDATE learning_activities SET current_version_id = $2, status = 'published', draft = NULL, title = $3, content_hash = $4,
       published_at = NOW(), archived_at = NULL, updated_by = $5, updated_at = NOW() WHERE id = $1`,
    [id, version.id, current.draft.title, hash, adminId]);
  await audit(client, adminId, "learning.activity.publish", "learning_activity", id, { version: version.version });
  return version;
}

export async function setArchived(client, adminId, id, archived) {
  const { rows: [current] } = await client.query("SELECT status, current_version_id FROM learning_activities WHERE id = $1 FOR UPDATE", [id]);
  if (!current) throw notFound("Activité introuvable.");
  const status = archived ? "archived" : (current.current_version_id ? "published" : "draft");
  await client.query(
    `UPDATE learning_activities SET status = $2, archived_at = CASE WHEN $2 = 'archived' THEN NOW() END, updated_by = $3, updated_at = NOW()
     WHERE id = $1`, [id, status, adminId]);
  await audit(client, adminId, archived ? "learning.activity.archive" : "learning.activity.unarchive", "learning_activity", id, { status });
  return status;
}

export async function restoreVersion(client, adminId, id, versionNumber) {
  const { rows: [version] } = await client.query(
    "SELECT title, content, solution, evaluation FROM learning_activity_versions WHERE activity_id = $1 AND version = $2", [id, versionNumber]);
  if (!version) throw notFound("Version introuvable.");
  const { rowCount } = await client.query(
    "UPDATE learning_activities SET draft = $2, title = $3, updated_by = $4, updated_at = NOW() WHERE id = $1",
    [id, JSON.stringify(version), version.title, adminId]);
  if (!rowCount) throw notFound("Activité introuvable.");
  await audit(client, adminId, "learning.activity.restore", "learning_activity", id, { version: versionNumber });
}

/** Only never-published drafts can be deleted (cleaning a bad import). Published content is archived instead. */
export async function deleteDraftActivity(client, adminId, id) {
  const { rows: [current] } = await client.query(
    `SELECT current_version_id, EXISTS (SELECT 1 FROM learning_activity_versions v WHERE v.activity_id = a.id) AS has_versions
     FROM learning_activities a WHERE a.id = $1 FOR UPDATE`, [id]);
  if (!current) throw notFound("Activité introuvable.");
  if (current.has_versions) throw conflict("Une activité déjà publiée ne se supprime pas : archive-la.");
  await client.query("DELETE FROM learning_activities WHERE id = $1", [id]);
  await audit(client, adminId, "learning.activity.delete", "learning_activity", id);
}

/** Admin form: create a draft (full input) with path-precise errors. */
export async function createActivity(db, adminId, input) {
  const { errors, meta, body } = parseActivityInput(input);
  if (!body && !errors.length) errors.push({ path: "content", message: "est obligatoire." });
  errors.push(...await checkReferences(db, meta));
  if (errors.length) throw badRequest("Activité invalide.", errors);
  return inTransaction(db, async client => {
    const id = await insertActivity(client, adminId, meta, body);
    await audit(client, adminId, "learning.activity.create", "learning_activity", id, { type: meta.type, externalId: meta.externalId ?? null });
    return id;
  });
}

/** Admin form: partial update. Content changes need `type` and land in the draft only. */
export async function editActivity(db, adminId, id, input) {
  const { rows: [current] } = await db.query("SELECT type FROM learning_activities WHERE id = $1", [id]);
  if (!current) throw notFound("Activité introuvable.");
  const withType = Object.hasOwn(input ?? {}, "content") && !input.type ? { ...input, type: current.type } : input;
  const { errors, meta, body } = parseActivityInput(withType, { partial: true });
  errors.push(...await checkReferences(db, meta));
  if (errors.length) throw badRequest("Activité invalide.", errors);
  return inTransaction(db, async client => {
    await updateActivity(client, adminId, id, meta, body);
    await audit(client, adminId, "learning.activity.update", "learning_activity", id,
      { fields: Object.keys(meta).concat(body ? ["content"] : []) });
    return id;
  });
}

/** The version an admin previews or tests: the draft (validated) or the published version. Never stored. */
export async function previewVersion(db, id, source = "draft") {
  const { rows: [row] } = await db.query(
    `SELECT a.type, a.draft, v.version, v.title, v.content, v.solution, v.evaluation
     FROM learning_activities a LEFT JOIN learning_activity_versions v ON v.id = a.current_version_id WHERE a.id = $1`, [id]);
  if (!row) throw notFound("Activité introuvable.");
  if (source === "draft" && row.draft) {
    const checked = validateActivityBody(row.type, row.draft);
    if (!checked.ok) throw new LearningError(400, "Le brouillon contient des erreurs.", checked.errors);
    return { type: row.type, title: row.draft.title ?? "", content: checked.content, solution: checked.solution, evaluation: checked.evaluation, source: "draft" };
  }
  if (!row.version) throw conflict("Aucune version à prévisualiser.");
  return { type: row.type, title: row.title, content: row.content, solution: row.solution, evaluation: row.evaluation, version: row.version, source: "published" };
}

export const BULK_ACTIONS = ["publish", "archive", "unarchive", "add_programme", "remove_programme", "add_competency", "remove_competency"];
export const MAX_BULK = 100;

/** One transaction per activity: a refused item (e.g. invalid draft) does not block the others. */
export async function bulkActivities(db, adminId, { ids, action, programmeId = null, levelId = null, competencyId = null } = {}) {
  if (!BULK_ACTIONS.includes(action)) throw badRequest("Action inconnue.");
  const list = [...new Set((Array.isArray(ids) ? ids : []).map(value => String(value).toLowerCase()))].filter(value => UUID.test(value));
  if (!list.length || list.length > MAX_BULK) throw badRequest(`Sélectionne entre 1 et ${MAX_BULK} activités.`);
  const needsProgramme = action.endsWith("_programme");
  const needsCompetency = action.endsWith("_competency");
  if (needsProgramme && !UUID.test(String(programmeId ?? ""))) throw badRequest("Choisis un programme.");
  if (needsCompetency && !UUID.test(String(competencyId ?? ""))) throw badRequest("Choisis une compétence.");
  if (levelId && !UUID.test(String(levelId))) throw badRequest("Niveau invalide.");
  if (action === "add_programme") {
    const refErrors = await checkReferences(db, { programmes: [{ programmeId, levelId: levelId || null }] });
    if (refErrors.length) throw badRequest("Programme invalide.", refErrors);
  }
  if (action === "add_competency") {
    const refErrors = await checkReferences(db, { competencyIds: [competencyId] });
    if (refErrors.length) throw badRequest("Compétence invalide.", refErrors);
  }
  const results = [];
  for (const id of list) {
    try {
      await inTransaction(db, async client => {
        const { rows: [found] } = await client.query("SELECT id FROM learning_activities WHERE id = $1 FOR UPDATE", [id]);
        if (!found) throw notFound("Activité introuvable.");
        if (action === "publish") return publishActivity(client, adminId, id);
        if (action === "archive" || action === "unarchive") return setArchived(client, adminId, id, action === "archive");
        if (action === "add_programme") {
          await client.query(
            `INSERT INTO learning_activity_programmes (activity_id, programme_id, level_id) VALUES ($1, $2, $3)
             ON CONFLICT (activity_id, programme_id) DO UPDATE SET level_id = EXCLUDED.level_id`, [id, programmeId, levelId || null]);
        } else if (action === "remove_programme") {
          await client.query("DELETE FROM learning_activity_programmes WHERE activity_id = $1 AND programme_id = $2", [id, programmeId]);
        } else if (action === "add_competency") {
          await client.query("INSERT INTO learning_activity_competencies (activity_id, competency_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [id, competencyId]);
        } else {
          await client.query("DELETE FROM learning_activity_competencies WHERE activity_id = $1 AND competency_id = $2", [id, competencyId]);
        }
        await client.query("UPDATE learning_activities SET updated_by = $2, updated_at = NOW() WHERE id = $1", [id, adminId]);
        await audit(client, adminId, `learning.activity.${action}`, "learning_activity", id, { programmeId, competencyId });
      });
      results.push({ id, ok: true });
    } catch (error) {
      if (!(error instanceof LearningError)) console.error("[learning] bulk item failed:", error.code ?? error.name);
      results.push({ id, ok: false, error: error instanceof LearningError ? error.message : "Erreur serveur", errors: error.errors });
    }
  }
  return { results, done: results.filter(result => result.ok).length, failed: results.filter(result => !result.ok).length };
}

// ── Activities: reads ─────────────────────────────────────────────────────────────────────────────────────────

const CURSOR = /^(\d{4}-\d{2}-\d{2}T[\d:.]+Z)\|([0-9a-f-]{36})$/i;
export function encodeCursor(row) { return Buffer.from(`${new Date(row.updated_at).toISOString()}|${row.id}`).toString("base64url"); }
function decodeCursor(value) {
  if (!value) return null;
  const match = CURSOR.exec(Buffer.from(String(value), "base64url").toString());
  return match ? { at: match[1], id: match[2] } : null;
}

export async function listActivities(db, query = {}) {
  const limit = Math.min(Math.max(Number(query.limit) || 25, 1), 100);
  const cursor = decodeCursor(query.cursor);
  const uuidOrNull = value => (UUID.test(String(value ?? "")) ? String(value).toLowerCase() : null);
  const klass = ["1ere", "2eme", "3eme", "bac"].includes(query.class) ? query.class : null;
  const params = [
    query.q ? String(query.q).trim().slice(0, 100) : null,
    ACTIVITY_TYPES.includes(query.type) ? query.type : null,
    STATUSES.includes(query.status) ? query.status : null,
    uuidOrNull(query.programmeId), uuidOrNull(query.competencyId), uuidOrNull(query.subjectId),
    klass, klass && query.branch ? String(query.branch) : null,
    ["free", "premium"].includes(query.access) ? query.access : null,
    cursor?.at ?? null, cursor?.id ?? null, limit + 1,
    ["general", "academic"].includes(query.audience) ? query.audience : null,
  ];
  const { rows } = await db.query(
    `SELECT a.id, a.external_id, a.type, a.title, a.status, a.difficulty, a.estimated_seconds, a.access_level, a.audience_type,
            a.content_locale, a.programming_language, a.subject_category_id, a.updated_at, a.draft IS NOT NULL AS has_draft,
            v.version AS published_version,
            COALESCE((SELECT json_agg(json_build_object('class', x.class, 'branch', x.branch)) FROM learning_activity_audiences x WHERE x.activity_id = a.id), '[]') AS levels,
            COALESCE((SELECT json_agg(json_build_object('id', p.id, 'title', p.title)) FROM learning_activity_programmes ap
                      JOIN learning_programmes p ON p.id = ap.programme_id WHERE ap.activity_id = a.id), '[]') AS programmes,
            COALESCE((SELECT json_agg(c.label ORDER BY c.label) FROM learning_activity_competencies ac
                      JOIN learning_competencies c ON c.id = ac.competency_id WHERE ac.activity_id = a.id), '[]') AS competencies
     FROM learning_activities a LEFT JOIN learning_activity_versions v ON v.id = a.current_version_id
     WHERE ($1::text IS NULL OR a.title ILIKE '%' || $1 || '%' OR a.external_id ILIKE '%' || $1 || '%')
       AND ($2::text IS NULL OR a.type = $2)
       AND ($3::text IS NULL OR a.status = $3)
       AND ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM learning_activity_programmes ap WHERE ap.activity_id = a.id AND ap.programme_id = $4))
       AND ($5::uuid IS NULL OR EXISTS (SELECT 1 FROM learning_activity_competencies ac WHERE ac.activity_id = a.id AND ac.competency_id = $5))
       AND ($6::uuid IS NULL OR a.subject_category_id = $6)
       AND ($7::text IS NULL OR (a.audience_type = 'academic' AND EXISTS (SELECT 1 FROM learning_activity_audiences x
             WHERE x.activity_id = a.id AND x.class = $7 AND ($8::text IS NULL OR x.branch IS NULL OR x.branch = $8))))
       AND ($9::text IS NULL OR a.access_level = $9)
       AND ($13::text IS NULL OR a.audience_type = $13)
       AND ($10::timestamptz IS NULL OR (a.updated_at, a.id) < ($10::timestamptz, $11::uuid))
     ORDER BY a.updated_at DESC, a.id DESC LIMIT $12`, params);
  const page = rows.slice(0, limit).map(row => ({ ...row, levels: row.levels.map(level => ({ ...level, label: levelLabel(level) })) }));
  return { activities: page, nextCursor: rows.length > limit ? encodeCursor(page.at(-1)) : null };
}

/**
 * Non-blocking Studio warnings (report R1). A school-audience activity linked to an independent programme is only shown
 * to learners of those classes (BR-35): every other member of that programme never sees it. Same text in the editor,
 * after publication and in the import dry-run.
 */
export function audienceWarnings(audienceType, programmes, basePath = "") {
  if (audienceType !== "academic") return [];
  return programmes.filter(programme => programme.kind === "independent").map(programme => ({
    path: basePath + "audience",
    message: `public scolaire, mais reliée au programme indépendant « ${programme.title ?? programme.slug} » : seuls les élèves des classes ciblées la verront. Choisis « Tout public » si elle s'adresse à tous les membres.`,
  }));
}

export async function getActivity(db, id) {
  const { rows: [activity] } = await db.query(
    `SELECT a.*, v.version AS published_version, v.title AS published_title, v.content AS published_content,
            v.solution AS published_solution, v.evaluation AS published_evaluation, v.created_at AS published_version_at,
            COALESCE((SELECT json_agg(json_build_object('class', x.class, 'branch', x.branch)) FROM learning_activity_audiences x WHERE x.activity_id = a.id), '[]') AS levels,
            COALESCE((SELECT json_agg(ac.competency_id) FROM learning_activity_competencies ac WHERE ac.activity_id = a.id), '[]') AS competency_ids,
            COALESCE((SELECT json_agg(json_build_object('programmeId', ap.programme_id, 'levelId', ap.level_id, 'sortOrder', ap.sort_order))
                      FROM learning_activity_programmes ap WHERE ap.activity_id = a.id), '[]') AS programmes,
            COALESCE((SELECT json_agg(lc.course_id) FROM learning_activity_courses lc WHERE lc.activity_id = a.id), '[]') AS course_ids,
            COALESCE((SELECT json_agg(json_build_object('version', h.version, 'createdAt', h.created_at, 'author', u.name) ORDER BY h.version DESC)
                      FROM learning_activity_versions h LEFT JOIN users u ON u.id = h.created_by WHERE h.activity_id = a.id), '[]') AS versions,
            (SELECT COUNT(*)::int FROM learning_attempts t WHERE t.activity_id = a.id AND t.status = 'submitted') AS attempt_count
     FROM learning_activities a LEFT JOIN learning_activity_versions v ON v.id = a.current_version_id
     WHERE a.id = $1`, [id]);
  if (!activity) throw notFound("Activité introuvable.");
  const { rows: linked } = await db.query(
    `SELECT p.kind, p.title, p.slug FROM learning_activity_programmes ap JOIN learning_programmes p ON p.id = ap.programme_id
     WHERE ap.activity_id = $1 ORDER BY p.title`, [id]);
  activity.warnings = audienceWarnings(activity.audience_type, linked);
  return activity;
}
