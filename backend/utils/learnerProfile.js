// Faculty is a separate catalog. Never turn a Licence into a lycée audience.
export async function validFacultyChoice(db, type, code, year, section) {
  if (type !== 'faculty') return code == null;
  if (year !== 'other' || section !== 'other' || typeof code !== 'string' || !/^[a-z0-9-]{1,64}$/.test(code)) return false;
  const result = await db.query('SELECT 1 FROM faculty_programs WHERE code=$1 AND active', [code]);
  return result.rowCount === 1;
}

const schoolYears = ["1ere", "2eme", "3eme", "bac", "other"];
const schoolSections = ["lettres", "mathematiques", "informatique", "sciences", "technique", "economie", "other"];

export function normalizeTunisianPhone(phone) {
  if (typeof phone !== "string" || !/^\+?[0-9\s().-]+$/.test(phone.trim())) return "";
  let digits = phone.replace(/\D/g, "");
  if (digits.length === 13 && digits.startsWith("00216")) digits = digits.slice(5);
  else if (digits.length === 11 && digits.startsWith("216")) digits = digits.slice(3);
  return digits;
}

export function savedLearnerFields(row) {
  return {
    phone: validateLearnerProfile({ phone: row.phone }, false) ? "" : normalizeTunisianPhone(row.phone),
    userClass: schoolYears.includes(row.class) ? row.class : "",
    userBranch: schoolSections.includes(row.branch) ? row.branch : "",
  };
}

export function incompleteLearner(row) {
  return row?.role === "user" && Boolean(validateLearnerProfile({
    phone: row.phone, userClass: row.class, userBranch: row.branch,
  }));
}

export function validateLearnerProfile({ phone, userClass, userBranch }, required = true) {
  if ((required || phone) && !/^[24579][0-9]{7}$/.test(normalizeTunisianPhone(phone))) {
    return "Indique un numéro tunisien valide de 8 chiffres.";
  }
  if ((required || userClass) && !schoolYears.includes(userClass)) return "Choisis une année scolaire valide.";
  if ((required || userBranch) && !schoolSections.includes(userBranch)) return "Choisis une section valide.";
  return null;
}
