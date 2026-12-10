// « Notes d'appel » (admin-only notes per student). Table student_call_notes comes from
// database/migrations/202612110001_student_call_notes.sql; features stay hidden until it exists.
export const CALL_NOTE_MAX = 2000;

const readiness = new WeakMap();
// Cached once the table exists; re-checked (cheap to_regclass) while it is missing.
export async function callNotesReady(db) {
  if (readiness.get(db)) return true;
  const ready = (await db.query("SELECT to_regclass('student_call_notes') IS NOT NULL AS ready")).rows[0].ready;
  if (ready) readiness.set(db, true);
  return ready;
}
