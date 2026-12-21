import { normalizeTunisianPhone, validateLearnerProfile, savedLearnerFields, validFacultyChoice } from '../utils/learnerProfile.js';

/** Shared by ordinary Google onboarding and campaign onboarding; callers supply verified identity. */
export async function saveLearnerProfile(db, userId, { phone, userClass, userBranch, learnerType, facultyProgram }) {
  const error = validateLearnerProfile({ phone, userClass, userBranch });
  if (error) throw Object.assign(new Error(error), { status: 400 });
  if (!await validFacultyChoice(db, learnerType, facultyProgram, userClass, userBranch)) {
    throw Object.assign(new Error('Choisis une licence disponible.'), { status: 400 });
  }
  const { rows: [row] } = await db.query("SELECT phone,class,branch,faculty_program_code FROM users WHERE id=$1 AND role='user'", [userId]);
  if (!row) throw Object.assign(new Error('Compte introuvable.'), { status: 404 });
  const saved = savedLearnerFields(row);
  if (facultyProgram && (saved.userClass || saved.userBranch) && row.faculty_program_code !== facultyProgram) {
    throw Object.assign(new Error('Ton parcours est déjà enregistré.'), { status: 400 });
  }
  if (saved.userClass && saved.userClass !== userClass || saved.userBranch && saved.userBranch !== userBranch) {
    throw Object.assign(new Error('Ton parcours est déjà enregistré. Actualise la page.'), { status: 400 });
  }
  if (saved.phone && saved.userClass && saved.userBranch) return;
  // Do not overwrite a concurrent profile completion or an administrator's correction.
  const result = await db.query(`UPDATE users SET phone=$1,class=$2,branch=$3,faculty_program_code=COALESCE(faculty_program_code,$8),updated_at=NOW()
    WHERE id=$4 AND role='user' AND phone IS NOT DISTINCT FROM $5
    AND class IS NOT DISTINCT FROM $6 AND branch IS NOT DISTINCT FROM $7 RETURNING id`,
    [saved.phone ? row.phone : normalizeTunisianPhone(phone), userClass, userBranch, userId, row.phone, row.class, row.branch, facultyProgram ?? null]);
  if (!result.rowCount) throw Object.assign(new Error('Ton profil a changé. Actualise la page.'), { status: 400 });
}
