// =====================================================
// STUDENT SOCIAL POLICY — single source of truth for every social rule and limit.
// Change values here (or through the listed environment variables), never inline in routes.
// Design: STUDENT_SOCIAL_ARCHITECTURE_PLAN.md §A.
// =====================================================

function envInt(name, fallback, min, max) {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    console.warn(`[social] Ignoring invalid ${name}; using ${fallback}.`);
    return fallback;
  }
  return value;
}

export const SOCIAL_POLICY = Object.freeze({
  // Version of the Camarades rules the student accepts at activation (bump when the text changes).
  rulesVersion: "2026-11-28",

  // Participation (D-3, D-4, D-6). Admins/teachers never take part as classmates.
  allowedRole: "user",
  allowedClasses: Object.freeze(["1ere", "2eme", "3eme", "bac"]),
  requireVerifiedEmail: true,

  // Activation gates run in order; a future guardian notice/consent gate is added here (D-5).
  activationGates: Object.freeze(["account_active", "student_role", "email_verified", "eligible_class"]),

  // Discovery scopes (D-1, D-2). Only shared non-free courses are enabled; add e.g. "free_session_campaign" later.
  discoveryScopes: Object.freeze(["shared_paid_course"]),
  requireSameClass: true,
  requireSameBranch: false,

  // Connections.
  declineCooldownDays: envInt("SOCIAL_DECLINE_COOLDOWN_DAYS", 30, 1, 365),
  pendingRequestTtlDays: envInt("SOCIAL_PENDING_TTL_DAYS", 30, 1, 365),
  autoAcceptReciprocal: true,
  maxPendingOutgoing: envInt("SOCIAL_MAX_PENDING_OUTGOING", 100, 1, 1000),
  maxPendingIncoming: envInt("SOCIAL_MAX_PENDING_INCOMING", 50, 1, 1000),

  // Durable (PostgreSQL) limits for abuse-sensitive writes: { limit, windowSeconds }.
  durableLimits: Object.freeze({
    connectionRequest: Object.freeze({ limit: envInt("SOCIAL_REQUESTS_PER_DAY", 20, 1, 500), windowSeconds: 86400 }),
    report: Object.freeze({ limit: envInt("SOCIAL_REPORTS_PER_DAY", 10, 1, 200), windowSeconds: 86400 }),
    usernameChange: Object.freeze({ limit: 3, windowSeconds: 86400 }),
    // Bulk uploads: only real writes count (identical retries are free).
    avatarUpload: Object.freeze({ limit: 300, windowSeconds: 3600 }),
  }),

  // In-memory (per process) limits for reads: [limit, windowMs].
  memoryLimits: Object.freeze({
    search: Object.freeze([30, 60 * 1000]),
    searchHourly: Object.freeze([300, 60 * 60 * 1000]),
    profileLookup: Object.freeze([60, 60 * 1000]),
    usernameCheck: Object.freeze([20, 10 * 60 * 1000]),
    settings: Object.freeze([30, 10 * 60 * 1000]),
    actions: Object.freeze([60, 60 * 1000]),
    presence: Object.freeze([10, 60 * 1000]),
    // Avatar images: a selection grid loads a whole catalog page at once (browser-cached per version).
    avatarImage: Object.freeze([300, 60 * 1000]),
  }),

  // Search and pagination bounds.
  searchMinLength: 2,
  searchMaxLength: 30,
  pageSize: 20,
  maxPageSize: 50,

  // Profile rules.
  usernameChangeCooldownDays: 30,

  // Presence (approximate, never presented as real time).
  presenceWriteIntervalSeconds: 120,
  presenceOnlineSeconds: 300,
  presenceRecentSeconds: 86400,

  // Avatars (owner-uploaded through the admin panel).
  avatarMaxBytes: 512 * 1024,
  avatarMinPixels: 128,
  avatarMaxPixels: 1024,
  avatarRequireSquare: true,
  avatarFormats: Object.freeze(["png", "webp", "jpg"]),
  deactivatedAvatarDisplay: "keep", // "keep" existing references visible, or "initials"
  avatarSignedUrlSeconds: 3600,

  // Reports.
  reportDetailsMaxLength: 500,
  reportReasons: Object.freeze(["harassment", "inappropriate_name", "inappropriate_avatar", "spam", "impersonation", "other"]),

  // Maintenance sweep.
  sweepIntervalMinutes: 60,
  rateCounterRetentionDays: 7,
});
