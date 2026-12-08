// =====================================================
// LEARNING STUDIO — bulk JSON import / export (format « synta-activities », version 1)
// Specification: docs/LEARNING_ACTIVITY_IMPORT_FORMAT.md. Imports create DRAFTS; a re-import with the same externalId
// (or the exported id) updates the draft only — published and historical versions are never overwritten.
// Each activity is written in its own short transaction, so a 200-activity file never becomes one huge transaction
// and a retried import is idempotent.
// =====================================================
import { randomUUID } from "node:crypto";
import { recordAdminAction } from "../audit-log.js";
import { ACTIVITY_TYPES, contentHash, typeCatalogue } from "./types/index.js";
import { LearningError, UUID, badRequest, inTransaction } from "./common.js";
import { audienceWarnings, checkReferences, insertActivity, parseActivityInput, parseCompetency, updateActivity, writeCompetency } from "./studio.js";

export const IMPORT_FORMAT = "synta-activities";
export const IMPORT_VERSION = 1;
export const MAX_IMPORT_ACTIVITIES = 200;
export const MAX_IMPORT_COMPETENCIES = 200;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const MAX_EXPORT_ACTIVITIES = 1000;

const ON_EXISTING = ["skip", "update_draft"];
const ON_DUPLICATE = ["skip", "create"];

/** Reference maps used to translate human-friendly import values (slugs, labels) into ids. */
async function loadReferences(db) {
  const [subjects, programmes, competencies] = await Promise.all([
    db.query("SELECT id, kind, label FROM course_categories"),
    db.query(`SELECT p.id, p.slug, p.kind, p.title, COALESCE(json_object_agg(l.code, l.id) FILTER (WHERE l.id IS NOT NULL), '{}') AS levels
              FROM learning_programmes p LEFT JOIN learning_programme_levels l ON l.programme_id = p.id GROUP BY p.id`),
    db.query("SELECT id, slug FROM learning_competencies"),
  ]);
  return {
    subjects: subjects.rows,
    programmes: new Map(programmes.rows.map(row => [row.slug, row])),
    programmesById: new Map(programmes.rows.map(row => [row.id, row])),
    competencies: new Map(competencies.rows.map(row => [row.slug, row.id])),
  };
}

function resolveSubject(refs, value, path, errors) {
  if (value === undefined || value === null || value === "") return null;
  const text = String(value).trim();
  if (UUID.test(text)) {
    if (refs.subjects.some(subject => subject.id === text.toLowerCase())) return text.toLowerCase();
  } else {
    const matches = refs.subjects.filter(subject => subject.label.toLocaleLowerCase("fr") === text.toLocaleLowerCase("fr"));
    if (matches.length === 1) return matches[0].id;
    if (matches.length > 1) { errors.push({ path, message: `« ${text} » existe comme matière et comme catégorie : utilise son id.` }); return null; }
  }
  errors.push({ path, message: `matière « ${text} » introuvable (crée-la dans « Matières & formations »).` });
  return null;
}

/** Import-format activity → Studio input (ids instead of slugs). Unknown references become path errors. */
function toStudioInput(raw, index, refs, pendingCompetencies) {
  const base = `activities[${index}].`;
  const errors = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { errors: [{ path: `activities[${index}]`, message: "doit être un objet." }] };
  const competencyIds = [];
  const competencySlugs = raw.competencies ?? [];
  if (!Array.isArray(competencySlugs)) errors.push({ path: base + "competencies", message: "doit être une liste de slugs." });
  else competencySlugs.forEach((slug, i) => {
    const key = String(slug ?? "").trim().toLowerCase();
    const id = refs.competencies.get(key);
    if (id) competencyIds.push(id);
    else if (pendingCompetencies.has(key)) competencyIds.push(pendingCompetencies.get(key));
    else errors.push({ path: `${base}competencies[${i}]`, message: `compétence « ${key} » introuvable (ajoute-la dans « competencies » ou dans le Studio).` });
  });
  const programmes = [];
  const links = raw.programmes ?? [];
  if (!Array.isArray(links)) errors.push({ path: base + "programmes", message: "doit être une liste." });
  else links.forEach((link, i) => {
    const slug = String((typeof link === "string" ? link : link?.slug) ?? "").trim().toLowerCase();
    const programme = refs.programmes.get(slug);
    if (!programme) { errors.push({ path: `${base}programmes[${i}].slug`, message: `programme « ${slug} » introuvable.` }); return; }
    const levelCode = typeof link === "object" && link?.level ? String(link.level).trim().toLowerCase() : null;
    const levelId = levelCode ? programme.levels[levelCode] : null;
    if (levelCode && !levelId) errors.push({ path: `${base}programmes[${i}].level`, message: `niveau « ${levelCode} » inconnu dans « ${slug} ».` });
    programmes.push({ programmeId: programme.id, levelId: levelId ?? null, sortOrder: Number.isInteger(link?.order) ? link.order : 0 });
  });
  const input = {
    externalId: raw.externalId, type: raw.type, title: raw.title,
    subjectId: resolveSubject(refs, raw.subject, base + "subject", errors),
    contentLocale: raw.contentLocale ?? "fr", programmingLanguage: raw.programmingLanguage ?? null,
    difficulty: raw.difficulty, estimatedSeconds: raw.estimatedSeconds,
    audience: raw.audience ?? { type: "general" }, access: raw.access ?? "free",
    courseIds: raw.courses ?? [], competencyIds, programmes,
    content: raw.content, solution: raw.solution, evaluation: raw.evaluation,
  };
  const parsed = parseActivityInput(input, { basePath: base });
  return { errors: [...errors, ...parsed.errors], meta: parsed.meta, body: parsed.body, id: UUID.test(String(raw.id ?? "")) ? String(raw.id).toLowerCase() : null };
}

function readOptions(body) {
  const options = body?.options ?? {};
  const onExisting = options.onExisting ?? "skip";
  const onDuplicateContent = options.onDuplicateContent ?? "skip";
  const errors = [];
  if (!ON_EXISTING.includes(onExisting)) errors.push({ path: "options.onExisting", message: `doit être ${ON_EXISTING.join(" ou ")}.` });
  if (!ON_DUPLICATE.includes(onDuplicateContent)) errors.push({ path: "options.onDuplicateContent", message: `doit être ${ON_DUPLICATE.join(" ou ")}.` });
  return { onExisting, onDuplicateContent, errors };
}

/**
 * Validates the whole file and decides what would happen to each activity, without writing anything.
 * Returns { ok, errors (file level), competencies: [...], activities: [{ index, externalId, title, action, existingId?, errors? }] }.
 */
export async function planImport(db, body) {
  const fileErrors = [];
  if (!body || typeof body !== "object") throw badRequest("Fichier JSON attendu.");
  const file = body.file ?? body;
  if (file.format !== IMPORT_FORMAT) fileErrors.push({ path: "format", message: `doit valoir « ${IMPORT_FORMAT} ».` });
  if (file.version !== IMPORT_VERSION) fileErrors.push({ path: "version", message: `version ${IMPORT_VERSION} attendue.` });
  const activities = Array.isArray(file.activities) ? file.activities : null;
  if (!activities) fileErrors.push({ path: "activities", message: "doit être une liste." });
  else if (activities.length > MAX_IMPORT_ACTIVITIES) fileErrors.push({ path: "activities", message: `au plus ${MAX_IMPORT_ACTIVITIES} activités par import : découpe le fichier.` });
  const competencyList = file.competencies ?? [];
  if (!Array.isArray(competencyList) || competencyList.length > MAX_IMPORT_COMPETENCIES) {
    fileErrors.push({ path: "competencies", message: `doit être une liste (au plus ${MAX_IMPORT_COMPETENCIES}).` });
  }
  const options = readOptions(file);
  fileErrors.push(...options.errors);
  if (fileErrors.length) return { ok: false, errors: fileErrors, competencies: [], activities: [] };

  const refs = await loadReferences(db);
  // Competencies declared in the file are created or updated (by slug) before the activities that use them.
  const pendingCompetencies = new Map();
  const newCompetencyIds = new Set();
  const competencies =competencyList.map((raw, index) => {
    const subjectErrors = [];
    const subjectId = resolveSubject(refs, raw?.subject, `competencies[${index}].subject`, subjectErrors);
    const programmeIds = [];
    (Array.isArray(raw?.programmes) ? raw.programmes : []).forEach((slug, i) => {
      const programme = refs.programmes.get(String(slug).trim().toLowerCase());
      if (programme) programmeIds.push(programme.id);
      else subjectErrors.push({ path: `competencies[${index}].programmes[${i}]`, message: `programme « ${slug} » introuvable.` });
    });
    const parsed = parseCompetency({ ...raw, subjectId, programmeIds, parentId: null }, `competencies[${index}].`);
    const errors = [...subjectErrors, ...parsed.errors];
    const existingId = refs.competencies.get(parsed.value.slug);
    // A new competency gets its id now, so the activities of the same file can reference it.
    if (!errors.length && !existingId) {
      parsed.value.id = randomUUID();
      newCompetencyIds.add(parsed.value.id);
    }
    if (!errors.length) pendingCompetencies.set(parsed.value.slug, existingId ?? parsed.value.id);
    return { index, slug: parsed.value.slug, action: errors.length ? "error" : (existingId ? "update" : "create"), errors, value: parsed.value };
  });

  const seenExternal = new Set();
  const seenHashes = new Map();
  const planned = [];
  for (const [index, raw] of (activities ?? []).entries()) {
    const { errors, meta, body: activityBody, id } = toStudioInput(raw, index, refs, pendingCompetencies);
    const entry = { index, externalId: meta?.externalId ?? null, title: meta?.title ?? null, type: meta?.type ?? null };
    if (meta?.externalId) {
      if (seenExternal.has(meta.externalId)) errors.push({ path: `activities[${index}].externalId`, message: "apparaît deux fois dans le fichier." });
      seenExternal.add(meta.externalId);
    }
    if (!errors.length) errors.push(...await checkReferences(db, { ...meta, competencyIds: meta.competencyIds.filter(value => !newCompetencyIds.has(value)) }, `activities[${index}].`));
    if (errors.length) { planned.push({ ...entry, action: "error", errors }); continue; }

    const hash = contentHash(meta.type, activityBody.content, activityBody.solution);
    const { rows: [existing] } = await db.query(
      `SELECT id, type, status, current_version_id FROM learning_activities
       WHERE ($1::text IS NOT NULL AND external_id = $1) OR ($1::text IS NULL AND $2::uuid IS NOT NULL AND id = $2) LIMIT 1`,
      [meta.externalId, id]);
    if (existing) {
      if (existing.type !== meta.type && existing.current_version_id) {
        planned.push({ ...entry, action: "error", existingId: existing.id, errors: [{ path: `activities[${index}].type`, message: "le type d'une activité publiée ne peut pas changer." }] });
      } else {
        planned.push({ ...entry, action: options.onExisting === "update_draft" ? "update_draft" : "skip", existingId: existing.id, status: existing.status, meta, body: activityBody,
          reason: options.onExisting === "update_draft" ? undefined : "existe déjà (même externalId)",
          ...(options.onExisting === "update_draft" ? importWarnings(meta, refs, index) : {}) });
      }
      continue;
    }
    const { rows: [duplicate] } = await db.query("SELECT id, title FROM learning_activities WHERE content_hash = $1 LIMIT 1", [hash]);
    const duplicateOf = duplicate?.id ?? seenHashes.get(hash) ?? null;
    if (duplicateOf && options.onDuplicateContent === "skip") {
      planned.push({ ...entry, action: "skip", duplicateOf, reason: duplicate ? `même contenu que « ${duplicate.title} »` : "même contenu qu'une activité plus haut dans le fichier" });
      continue;
    }
    seenHashes.set(hash, `activities[${index}]`);
    planned.push({ ...entry, action: "create", duplicateOf, meta, body: activityBody, ...importWarnings(meta, refs, index) });
  }
  const ok = !competencies.some(item => item.action === "error") && !planned.some(item => item.action === "error");
  return { ok, errors: [], options, competencies, activities: planned };
}

/** R1: same non-blocking warning as the editor; only present when there is something to say. */
function importWarnings(meta, refs, index) {
  const linked = (meta.programmes ?? []).map(link => refs.programmesById.get(link.programmeId)).filter(Boolean);
  const warnings = audienceWarnings(meta.audienceType, linked, `activities[${index}].`);
  return warnings.length ? { warnings } : {};
}

const publicPlan = plan => ({
  ok: plan.ok, errors: plan.errors,
  competencies: plan.competencies.map(({ value, ...item }) => item),
  activities: plan.activities.map(({ meta, body, ...item }) => item),
  summary: {
    create: plan.activities.filter(item => item.action === "create").length,
    update_draft: plan.activities.filter(item => item.action === "update_draft").length,
    skip: plan.activities.filter(item => item.action === "skip").length,
    error: plan.activities.filter(item => item.action === "error").length + plan.competencies.filter(item => item.action === "error").length,
  },
});

/**
 * dryRun = true: validation report only. dryRun = false: refuses the whole file if anything is invalid, otherwise
 * writes competencies, then each activity in its own transaction, and reports per-activity results.
 */
export async function runImport(db, adminId, body, { dryRun }) {
  const plan = await planImport(db, body);
  if (dryRun || !plan.ok) return { dryRun: Boolean(dryRun), ...publicPlan(plan), saved: false };

  for (const item of plan.competencies) {
    await inTransaction(db, async client => {
      const competencyId = await writeCompetency(client, adminId, null, item.value, { bySlug: true });
      await recordAdminAction(client, { adminId, action: "learning.competency.import", subjectType: "learning_competency", subjectId: competencyId, metadata: { slug: item.slug } });
    });
  }
  const results = [];
  for (const item of plan.activities) {
    if (item.action === "skip") { results.push({ index: item.index, externalId: item.externalId, action: "skip", reason: item.reason, id: item.existingId ?? item.duplicateOf ?? null }); continue; }
    const { meta } = item;
    try {
      const id = await inTransaction(db, async client => {
        const activityId = item.action === "create"
          ? await insertActivity(client, adminId, meta, item.body)
          : await updateActivity(client, adminId, item.existingId, meta, item.body);
        await recordAdminAction(client, { adminId, action: "learning.activity.import", subjectType: "learning_activity", subjectId: activityId,
          metadata: { mode: item.action, externalId: meta.externalId ?? null } });
        return activityId;
      });
      results.push({ index: item.index, externalId: item.externalId, action: item.action, id });
    } catch (error) {
      // A concurrent import may have created the same externalId meanwhile: report it, keep going (re-run is safe).
      results.push({ index: item.index, externalId: item.externalId, action: "error", errors: [{ path: `activities[${item.index}]`, message: error.code === "23505" ? "externalId déjà utilisé (import concurrent ?) : relance l'import." : error instanceof LearningError ? error.message : "écriture impossible." }] });
      if (!["23505", "23503", "23514"].includes(error.code)) console.error("[learning] import write failed:", error.code ?? error.name);
    }
  }
  await inTransaction(db, client => recordAdminAction(client, { adminId, action: "learning.import", subjectType: "learning_import", subjectId: null,
    metadata: { created: results.filter(r => r.action === "create").length, updated: results.filter(r => r.action === "update_draft").length,
      skipped: results.filter(r => r.action === "skip").length, failed: results.filter(r => r.action === "error").length } }));
  return { dryRun: false, ...publicPlan(plan), saved: true, results };
}

// ── Export ────────────────────────────────────────────────────────────────────────────────────────────────────

/** Same format as the import. source = 'published' (default: published version, else draft) or 'draft' (draft first). */
export async function exportActivities(db, { ids = null, programmeId = null, status = null, source = "published" } = {}) {
  const { rows } = await db.query(
    `SELECT a.id, a.external_id, a.type, a.title, a.status, a.difficulty, a.estimated_seconds, a.access_level, a.audience_type,
            a.content_locale, a.programming_language, a.draft, sc.label AS subject_label, sc.id AS subject_id,
            (SELECT COUNT(*) FROM course_categories x WHERE lower(x.label) = lower(sc.label)) AS subject_label_count,
            v.version, v.title AS v_title, v.content, v.solution, v.evaluation,
            COALESCE((SELECT json_agg(json_build_object('class', x.class, 'branch', x.branch)) FROM learning_activity_audiences x WHERE x.activity_id = a.id), '[]') AS levels,
            COALESCE((SELECT json_agg(c.slug ORDER BY c.slug) FROM learning_activity_competencies ac JOIN learning_competencies c ON c.id = ac.competency_id WHERE ac.activity_id = a.id), '[]') AS competencies,
            COALESCE((SELECT json_agg(json_strip_nulls(json_build_object('slug', p.slug, 'level', l.code, 'order', NULLIF(ap.sort_order, 0))))
                      FROM learning_activity_programmes ap JOIN learning_programmes p ON p.id = ap.programme_id
                      LEFT JOIN learning_programme_levels l ON l.id = ap.level_id WHERE ap.activity_id = a.id), '[]') AS programmes,
            COALESCE((SELECT json_agg(lc.course_id) FROM learning_activity_courses lc WHERE lc.activity_id = a.id), '[]') AS courses
     FROM learning_activities a
     LEFT JOIN learning_activity_versions v ON v.id = a.current_version_id
     LEFT JOIN course_categories sc ON sc.id = a.subject_category_id
     WHERE ($1::uuid[] IS NULL OR a.id = ANY($1::uuid[]))
       AND ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM learning_activity_programmes ap WHERE ap.activity_id = a.id AND ap.programme_id = $2))
       AND ($3::text IS NULL OR a.status = $3)
     ORDER BY a.created_at, a.id LIMIT $4`,
    [ids?.length ? ids : null, programmeId, status, MAX_EXPORT_ACTIVITIES]);
  const activities = rows.map(row => {
    const useDraft = source === "draft" ? Boolean(row.draft) : !row.version;
    const body = useDraft ? row.draft : { title: row.v_title, content: row.content, solution: row.solution, evaluation: row.evaluation };
    return {
      ...(row.external_id ? { externalId: row.external_id } : { id: row.id }),
      type: row.type, title: body?.title ?? row.title,
      ...(row.subject_label ? { subject: Number(row.subject_label_count) > 1 ? row.subject_id : row.subject_label } : {}),
      contentLocale: row.content_locale, ...(row.programming_language ? { programmingLanguage: row.programming_language } : {}),
      difficulty: row.difficulty, estimatedSeconds: row.estimated_seconds,
      audience: row.audience_type === "academic" ? { type: "academic", levels: row.levels } : { type: "general" },
      access: row.access_level, ...(row.courses.length ? { courses: row.courses } : {}),
      competencies: row.competencies, programmes: row.programmes,
      content: body?.content ?? {}, solution: body?.solution ?? {}, ...(body?.evaluation && Object.keys(body.evaluation).length ? { evaluation: body.evaluation } : {}),
      _status: row.status, ...(row.version ? { _publishedVersion: row.version } : {}),
    };
  });
  return { format: IMPORT_FORMAT, version: IMPORT_VERSION, exportedAt: new Date().toISOString(), activities };
}

/** Downloadable template: one example per type, generated from the type modules (single source of truth). */
export function importTemplate() {
  return {
    format: IMPORT_FORMAT, version: IMPORT_VERSION,
    options: { onExisting: "skip", onDuplicateContent: "skip" },
    competencies: [{ slug: "boucles-for", label: "Boucles for", subject: "Algorithmique", programmes: ["bac-informatique"] }],
    activities: typeCatalogue().map(({ type, example }, index) => ({
      externalId: `exemple-${type.replaceAll("_", "-")}-001`, type, title: `Exemple — ${type}`,
      subject: "Algorithmique", contentLocale: "fr", programmingLanguage: "python", difficulty: 1 + (index % 3), estimatedSeconds: 60,
      audience: { type: "academic", levels: [{ class: "bac", branch: "informatique" }, { class: "3eme", branch: "informatique" }] },
      access: "free", competencies: ["boucles-for"], programmes: [{ slug: "bac-informatique", level: "bac" }],
      ...example,
    })),
  };
}

export const KNOWN_TYPES = ACTIVITY_TYPES;
