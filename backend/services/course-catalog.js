// =====================================================
// PERSONALIZED COURSE CATALOGUE (« Public cible »)
// A course is either unclassified (audience_type NULL, today's offer-targeting visibility), an academic course for
// one or more school levels, a faculty course for specific Licence codes, or general training.
// The initial catalogue migration is 202612030001_course_catalog_audiences.sql;
// until it is applied every course behaves as unclassified and the admin « Public cible » block stays hidden.
// Visibility is decided here, in SQL, for both the catalogue list and the course page. A student always keeps the
// courses they can open (paid access is never hidden by an audience change).
// =====================================================
import { enrollmentAccess } from "../utils/offerAccess.js";

export const AUDIENCE_CLASSES = Object.freeze(["1ere", "2eme", "3eme", "bac"]);
export const AUDIENCE_BRANCHES = Object.freeze(["lettres", "mathematiques", "informatique", "sciences", "technique", "economie"]);
export const CATEGORY_KINDS = Object.freeze(["subject", "training"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let readiness = null;
/** True once migration 202612030001 is applied. Cached; a negative answer is re-probed on the next call. */
export function courseCatalogReady(db) {
  readiness ??= db.query(
    `SELECT to_regclass('course_categories') IS NOT NULL AND to_regclass('course_category_links') IS NOT NULL
        AND to_regclass('course_audiences') IS NOT NULL AND to_regclass('course_subject_levels') IS NOT NULL
        AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
          AND table_name = 'courses' AND column_name = 'audience_type') AS ready`
  ).then(result => {
    const ready = result.rows[0]?.ready === true;
    if (!ready) readiness = null;
    return ready;
  }).catch(error => { readiness = null; throw error; });
  return readiness;
}
export function resetCourseCatalogCache() { readiness = null; }

/** Academic learner = a school year; « Autre » (independent learner) or no year = general training only. */
export function isAcademicLearner(userClass) {
  return AUDIENCE_CLASSES.includes(String(userClass ?? "").trim().toLowerCase());
}

// SQL fragments. `course` and `user` are fixed aliases / placeholders from route code, never request values.
// `viewer` is `LEFT JOIN users viewer ON viewer.id = <user>`.
function ownedCourse(course, user) {
  return `EXISTS (SELECT 1 FROM enrollments e WHERE e.course_id = ${course}.id AND e.user_id = ${user} AND ${enrollmentAccess("e")})`;
}

function offerWindow(alias) {
  return `${alias}.is_active = true AND (${alias}.valid_from IS NULL OR ${alias}.valid_from <= NOW())
    AND (${alias}.valid_until IS NULL OR ${alias}.valid_until > NOW())`;
}

/** Pre-existing rule, kept for unclassified courses: no offer, or one active offer targeting the viewer. */
function legacyOfferVisibility(course) {
  return `(NOT EXISTS (SELECT 1 FROM offer_courses linked WHERE linked.course_id = ${course}.id)
    OR EXISTS (
      SELECT 1 FROM offer_courses oc JOIN offers o ON o.id = oc.offer_id
      WHERE oc.course_id = ${course}.id AND ${offerWindow("o")}
        AND CASE WHEN 'faculty'=ANY(o.target_classes) THEN
          cardinality(o.target_classes)=1 AND ('licence:' || viewer.faculty_program_code)=ANY(o.target_branches)
        ELSE (cardinality(COALESCE(o.target_classes, ARRAY[]::TEXT[])) = 0 OR (
          viewer.class IS NOT NULL AND EXISTS (
            SELECT 1 FROM unnest(o.target_classes) AS target_class(value)
            WHERE lower(trim(target_class.value)) = lower(trim(viewer.class)))))
        AND (cardinality(COALESCE(o.target_branches, ARRAY[]::TEXT[])) = 0 OR (
          viewer.branch IS NOT NULL AND EXISTS (
            SELECT 1 FROM unnest(o.target_branches) AS target_branch(value)
            WHERE lower(trim(target_branch.value)) = lower(trim(viewer.branch))))) END))`;
}

/** Classified courses: the course audience replaces offer targeting for discovery; retired-only offers still hide it. */
function offerAvailable(course) {
  return `(NOT EXISTS (SELECT 1 FROM offer_courses linked WHERE linked.course_id = ${course}.id)
    OR EXISTS (SELECT 1 FROM offer_courses oc JOIN offers o ON o.id = oc.offer_id
      WHERE oc.course_id = ${course}.id AND ${offerWindow("o")}))`;
}

/** The viewer's year (and section, unless the audience covers every section) is one of the course levels. */
export function audienceMatch(course) {
  return `EXISTS (SELECT 1 FROM course_audiences ca WHERE ca.course_id = ${course}.id
    AND ca.class = lower(btrim(viewer.class))
    AND (ca.branch IS NULL OR ca.branch = lower(btrim(viewer.branch))))`;
}

function facultyMatch(course) {
  return `EXISTS (SELECT 1 FROM course_faculty_programs fp WHERE fp.course_id = ${course}.id
    AND fp.program_code = viewer.faculty_program_code)`;
}

// Direct enrolment/purchase must not bypass a faculty course's discovery restriction.
export function facultyEnrollmentGuard() {
  return `(courses.audience_type IS DISTINCT FROM 'faculty' OR EXISTS (
    SELECT 1 FROM users viewer WHERE viewer.id=$2 AND ${facultyMatch("courses")}))`;
}

/** WHERE condition (besides is_published) for a course the viewer may discover or open. */
export function catalogVisibility(ready, course, user) {
  if (!ready) return `(${legacyOfferVisibility(course)} OR ${ownedCourse(course, user)})`;
  return `(${ownedCourse(course, user)}
    OR (${course}.audience_type IS NULL AND ${legacyOfferVisibility(course)})
    OR (${course}.audience_type = 'faculty' AND ${offerAvailable(course)} AND ${facultyMatch(course)})
    OR (${course}.audience_type = 'general' AND ${offerAvailable(course)})
    OR (${course}.audience_type = 'academic' AND ${offerAvailable(course)} AND ${audienceMatch(course)}))`;
}

/**
 * Extra catalogue columns: audience_type, catalog_section ('school' | 'training' | 'other'), subject, training_categories.
 * 'other' = unclassified courses and owned school courses outside the viewer's level. One statement, no per-course query.
 */
export function catalogColumns(ready, course) {
  if (!ready) return `NULL::text AS audience_type, 'other'::text AS catalog_section, NULL::json AS subject, '[]'::json AS training_categories`;
  const categories = kind => `SELECT json_build_object('id', cc.id, 'label', cc.label, 'sort', cc.sort_order) AS item, cc.sort_order, cc.label
    FROM course_category_links l JOIN course_categories cc ON cc.id = l.category_id
    WHERE l.course_id = ${course}.id AND l.kind = '${kind}'`;
  return `${course}.audience_type,
    CASE WHEN ${course}.audience_type = 'academic' AND ${audienceMatch(course)} THEN 'school'
         WHEN ${course}.audience_type = 'general' THEN 'training'
         ELSE 'other' END AS catalog_section,
    CASE WHEN ${course}.audience_type = 'academic' THEN (SELECT s.item FROM (${categories("subject")}) s LIMIT 1) END AS subject,
    CASE WHEN ${course}.audience_type = 'general' THEN COALESCE(
      (SELECT json_agg(t.item ORDER BY t.sort_order, t.label) FROM (${categories("training")}) t), '[]'::json)
      ELSE '[]'::json END AS training_categories`;
}

export class CatalogInputError extends Error {
  constructor(message) { super(message); this.status = 400; }
}
const fail = message => { throw new CatalogInputError(message); };

const CLASS_LABELS = { "1ere": "1ère", "2eme": "2ème", "3eme": "3ème", bac: "Bac" };
const BRANCH_LABELS = { informatique: "Info", sciences: "Sciences", mathematiques: "Math", technique: "Technique", economie: "Éco", lettres: "Lettres" };
/** « Bac Info », « 2ème (toutes sections) », « 1ère ». */
export function levelLabel({ class: klass, branch }) {
  if (klass === "1ere") return CLASS_LABELS[klass];
  return CLASS_LABELS[klass] + " " + (branch ? BRANCH_LABELS[branch] : "(toutes sections)");
}

/** School levels [{class, branch|null}] — course audiences and subject levels share the same vocabulary. Deduplicated. */
export function parseLevels(raw) {
  const seen = new Set();
  const levels = [];
  for (const entry of Array.isArray(raw) ? raw : []) {
    const klass = String(entry?.class ?? "").trim().toLowerCase();
    const branchValue = entry?.branch == null || entry.branch === "" ? null : String(entry.branch).trim().toLowerCase();
    if (!AUDIENCE_CLASSES.includes(klass)) fail("Niveau scolaire inconnu.");
    if (branchValue !== null && !AUDIENCE_BRANCHES.includes(branchValue)) fail("Section inconnue.");
    if (klass === "1ere" && branchValue !== null) fail("La 1ère année n’a pas de section.");
    const key = klass + "|" + (branchValue ?? "");
    if (!seen.has(key)) { seen.add(key); levels.push({ class: klass, branch: branchValue }); }
  }
  if (levels.length > 40) fail("Trop de niveaux sélectionnés.");
  return levels;
}

/** A subject level covers a course level when the year matches and it is « toutes sections » or the same section. */
export function levelCovered(level, subjectLevels) {
  return subjectLevels.some(s => s.class === level.class && (s.branch === null || s.branch === level.branch));
}

/**
 * Validates the « Public cible » part of the admin course form.
 * Returns null when the body does not touch the audience (field absent), else
 * { type: null | 'academic' | 'general', audiences: [{class, branch}], subjectId, trainingIds }.
 */
export function parseCourseAudience(body) {
  if (!body || !Object.hasOwn(body, "audience_type")) return null;
  const type = body.audience_type === "" || body.audience_type == null ? null : body.audience_type;
  if (type === null) return { type: null, audiences: [], subjectId: null, trainingIds: [] };
  if (type === "faculty") {
    const codes = body.faculty_program_codes;
    if (!Array.isArray(codes) || !codes.length || codes.some(code => typeof code !== 'string' || !/^[a-z0-9-]{1,64}$/.test(code))) {
      fail("Choisissez au moins une licence valide.");
    }
    return { type, programs: [...new Set(codes)], audiences: [], subjectId: null, trainingIds: [] };
  }
  if (type === "academic") {
    const audiences = parseLevels(body.audiences);
    if (!audiences.length) fail("Choisissez au moins un niveau scolaire.");
    const subjectId = typeof body.subject_id === "string" && UUID.test(body.subject_id) ? body.subject_id : null;
    if (!subjectId) fail("Choisissez la matière du cours scolaire.");
    return { type, audiences, subjectId, trainingIds: [] };
  }
  if (type === "general") {
    const ids = [...new Set((Array.isArray(body.training_category_ids) ? body.training_category_ids : []).map(String))];
    if (!ids.length) fail("Choisissez au moins une catégorie de formation.");
    if (ids.length > 20 || ids.some(id => !UUID.test(id))) fail("Catégorie de formation invalide.");
    return { type, audiences: [], subjectId: null, trainingIds: ids };
  }
  return fail("Public cible inconnu.");
}

/** Writes a parsed audience for one course inside the caller's transaction (client). */
export async function saveCourseAudience(client, courseId, audience) {
  const wanted = audience.type === "academic" ? [audience.subjectId] : audience.trainingIds;
  if (wanted.length) {
    const kind = audience.type === "academic" ? "subject" : "training";
    const { rows } = await client.query("SELECT id FROM course_categories WHERE id = ANY($1::uuid[]) AND kind = $2", [wanted, kind]);
    if (rows.length !== wanted.length) fail(kind === "subject" ? "Matière introuvable." : "Catégorie de formation introuvable.");
  }
  if (audience.type === "academic") {
    // A subject linked to some levels (e.g. STI → Bac Info) cannot be used for a course aimed at other levels.
    const { rows: subjectLevels } = await client.query(
      "SELECT c.label, l.class, l.branch FROM course_categories c LEFT JOIN course_subject_levels l ON l.category_id = c.id WHERE c.id = $1",
      [audience.subjectId]
    );
    const linked = subjectLevels.filter(row => row.class);
    const missing = linked.length ? audience.audiences.filter(level => !levelCovered(level, linked)) : [];
    if (missing.length) {
      fail(`« ${subjectLevels[0].label} » n’est pas enseignée en ${missing.map(levelLabel).join(", ")}. Ajoutez ce niveau à la matière (page Matières) ou choisissez une autre matière.`);
    }
  }
  if (audience.type === 'faculty') {
    const valid = await client.query(`SELECT p.code FROM faculty_programs p
      WHERE p.code=ANY($1::text[]) AND (p.active OR EXISTS (
        SELECT 1 FROM course_faculty_programs fp WHERE fp.course_id=$2 AND fp.program_code=p.code))
      FOR SHARE`, [audience.programs, courseId]);
    if (valid.rowCount !== audience.programs.length) fail("Licence indisponible. Actualisez la liste.");
  }
  await client.query("DELETE FROM course_faculty_programs WHERE course_id=$1", [courseId]);
  if (audience.type === 'faculty') {
    await client.query("INSERT INTO course_faculty_programs(course_id,program_code) SELECT $1, unnest($2::text[])", [courseId,audience.programs]);
  }
  await client.query("UPDATE courses SET audience_type = $2 WHERE id = $1", [courseId, audience.type]);
  await client.query("DELETE FROM course_audiences WHERE course_id = $1", [courseId]);
  await client.query("DELETE FROM course_category_links WHERE course_id = $1", [courseId]);
  if (audience.audiences.length) {
    await client.query(
      `INSERT INTO course_audiences (course_id, class, branch)
       SELECT $1, a.class, a.branch FROM unnest($2::text[], $3::text[]) AS a(class, branch)`,
      [courseId, audience.audiences.map(a => a.class), audience.audiences.map(a => a.branch)]
    );
  }
  if (wanted.length) {
    await client.query(
      `INSERT INTO course_category_links (course_id, category_id, kind)
       SELECT $1, id, $3 FROM unnest($2::uuid[]) AS id`,
      [courseId, wanted, audience.type === "academic" ? "subject" : "training"]
    );
  }
}

/** Categories for the admin editor, with how many courses use each (delete is refused while used). */
export async function listCourseCategories(db) {
  const { rows } = await db.query(
    `SELECT cc.id, cc.kind, cc.label, cc.sort_order,
            (SELECT COUNT(*)::int FROM course_category_links l WHERE l.category_id = cc.id) AS course_count,
            COALESCE((SELECT json_agg(json_build_object('class', sl.class, 'branch', sl.branch) ORDER BY sl.class, sl.branch NULLS FIRST)
                      FROM course_subject_levels sl WHERE sl.category_id = cc.id), '[]'::json) AS levels
     FROM course_categories cc ORDER BY cc.kind, cc.sort_order, lower(cc.label)`
  );
  return rows;
}

export function parseCategoryInput(body, { partial = false } = {}) {
  const out = {};
  if (!partial || Object.hasOwn(body ?? {}, "kind")) {
    if (!CATEGORY_KINDS.includes(body?.kind)) fail("Type de catégorie inconnu.");
    out.kind = body.kind;
  }
  if (!partial || Object.hasOwn(body ?? {}, "label")) {
    const label = String(body?.label ?? "").replace(/\s+/g, " ").trim();
    if (!label || label.length > 60) fail("Le nom doit contenir entre 1 et 60 caractères.");
    out.label = label;
  }
  if (Object.hasOwn(body ?? {}, "sort_order")) {
    const sort = Number(body.sort_order);
    if (!Number.isInteger(sort) || Math.abs(sort) > 10000) fail("Ordre invalide.");
    out.sort_order = sort;
  }
  // Subjects only: the school levels it is taught in ([] = every level). Absent = unchanged.
  if (Object.hasOwn(body ?? {}, "levels")) out.levels = parseLevels(body.levels);
  return out;
}

/** Replaces a subject's levels inside the caller's transaction. */
export async function saveSubjectLevels(client, categoryId, levels) {
  await client.query("DELETE FROM course_subject_levels WHERE category_id = $1", [categoryId]);
  if (!levels.length) return;
  await client.query(
    `INSERT INTO course_subject_levels (category_id, class, branch)
     SELECT $1, l.class, l.branch FROM unnest($2::text[], $3::text[]) AS l(class, branch)`,
    [categoryId, levels.map(l => l.class), levels.map(l => l.branch)]
  );
}
