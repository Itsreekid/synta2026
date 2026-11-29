// =====================================================
// CODE PRATIQUE ENSEMBLE — configuration (two explicit modes; anything else = disabled).
//
// local  (default): unchanged developer/QA mode. Never in production; loopback origins only; disposable
//                   `ensemble_qa_*` database on 127.0.0.1. Credential audience « synta-ensemble-dev ».
// hosted (PRACTICE_ENSEMBLE_MODE=hosted): Coolify. HTTPS app origin, WSS relay origin, separate cookie-free HTTPS
//                   runner origin, strong relay key distinct from JWT_SECRET, real DATABASE_URL. Allowed only on the
//                   restricted staging tier (stagingTierAllowed) or, after the legal review, in production with
//                   SOCIAL_PRODUCTION_ACK. Credential audience bound to the app origin.
// =====================================================
import { stagingTierAllowed } from './social/flags.js';

const LEGAL_ACK = 'legal-review-complete';

function localConfig(env) {
  if (env.NODE_ENV === 'production') return null;
  const origin = new URL(env.PRACTICE_APP_ORIGIN);
  const socket = new URL(env.PRACTICE_RELAY_ORIGIN);
  const runner = new URL(env.PRACTICE_RUNNER_ORIGIN);
  const database = new URL(env.DATABASE_URL);
  if (database.hostname !== '127.0.0.1' || !/^\/ensemble_qa_[a-z0-9_]+$/.test(database.pathname)) return null;
  const key = env.PRACTICE_RELAY_KEY;
  if (origin.protocol !== 'http:' || origin.hostname !== '127.0.0.1' || socket.protocol !== 'ws:' ||
      socket.hostname !== '127.0.0.1' || runner.protocol !== 'http:' || runner.hostname !== 'localhost' ||
      !runner.port || !socket.port || origin.port === socket.port || typeof key !== 'string' || key.length < 32) return null;
  return { mode: 'local', origin: origin.origin, socket: socket.origin, runner: runner.origin, key, audience: 'synta-ensemble-dev' };
}

const bare = url => url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password;

function hostedConfig(env) {
  const tier = stagingTierAllowed(env) ? 'staging'
    : env.NODE_ENV === 'production' && env.SOCIAL_PRODUCTION_ACK === LEGAL_ACK ? 'production' : null;
  if (!tier) return null;
  const origin = new URL(env.PRACTICE_APP_ORIGIN);
  const socket = new URL(env.PRACTICE_RELAY_ORIGIN);
  const runner = new URL(env.PRACTICE_RUNNER_ORIGIN);
  new URL(env.DATABASE_URL);
  const key = env.PRACTICE_RELAY_KEY;
  if (origin.protocol !== 'https:' || socket.protocol !== 'wss:' || runner.protocol !== 'https:') return null;
  if (![origin, socket, runner].every(bare)) return null;
  // The Python runner must be a different, cookie-free host (session cookies are host-only, never Domain-scoped).
  if (runner.hostname === origin.hostname || runner.hostname === socket.hostname) return null;
  if (typeof key !== 'string' || key.length < 43 || key === env.JWT_SECRET) return null; // ≥ 32 random bytes (base64)
  return { mode: 'hosted', tier, origin: origin.origin, socket: socket.origin, runner: runner.origin, key,
    audience: 'synta-ensemble:' + origin.origin };
}

export function practiceEnsembleConfig(env = process.env) {
  if (env.PRACTICE_ENSEMBLE_ENABLED !== 'true') return null;
  try {
    if (env.PRACTICE_ENSEMBLE_MODE === 'hosted') return hostedConfig(env);
    if (env.PRACTICE_ENSEMBLE_MODE && env.PRACTICE_ENSEMBLE_MODE !== 'local') return null;
    return localConfig(env);
  } catch { return null; }
}

/** Ensemble invitation notifications are shown only where Ensemble itself is configured. */
export function ensembleNotificationsVisible(env = process.env) {
  return practiceEnsembleConfig(env) !== null;
}
