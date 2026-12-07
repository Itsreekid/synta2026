// =====================================================
// LEARNING ENGINE — Studio authorization (single decision point)
// Today: every route is already behind requireAdmin, and admins manage everything.
// Future (not built): a programme-scoped teacher role reads learning_staff_scopes(user_id, programme_id, role) here,
// so an English teacher manages English content only, without payments, students or other programmes.
// Every Studio write calls this function with the programmes it touches.
// =====================================================
export function canManageLearning(user /* , { programmeIds = [] } = {} */) {
  return user?.role === "admin";
}
