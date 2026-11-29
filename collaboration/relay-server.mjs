// =====================================================
// Code Pratique Ensemble — HOSTED relay entrypoint (Coolify container). Production-safe:
//  • starts only in hosted mode (PRACTICE_ENSEMBLE_MODE=hosted + allowed tier, see backend/services/practice-ensemble-config.js);
//  • never imports the local fixture app (local.mjs), seed/fixture SQL or any synthetic login;
//  • authorizes every room with the application's own rules on the shared PostgreSQL database (no HTTP call to the app);
//  • accepts only WebSocket upgrades whose Origin is the exact app origin, with short-lived room-scoped HMAC credentials
//    bound to the hosted audience; TLS (WSS) is terminated by Coolify/Traefik in front of this container;
//  • /health (liveness) and /ready (database + migration) for Coolify; SIGTERM drains sockets before exit.
// =====================================================
import { createRelay } from './relay.mjs';
import { practiceEnsembleConfig } from '../backend/services/practice-ensemble-config.js';
import { ensembleEnabled, ensembleReady, roomAccess, starterFor } from '../backend/services/practice-ensemble.js';

const config = practiceEnsembleConfig();
if (!config || config.mode !== 'hosted' || !ensembleEnabled()) {
  console.error(JSON.stringify({ component: 'ensemble-relay', event: 'refused_start', reason: 'hosted mode not configured or not allowed for this tier' }));
  process.exit(78); // EX_CONFIG: Coolify shows the container as failed instead of serving anything.
}
const port = Number(process.env.PRACTICE_RELAY_PORT || 4461);
const db = (await import('../backend/config/db.js')).default;
if (!await ensembleReady(db).catch(() => false)) {
  console.error(JSON.stringify({ component: 'ensemble-relay', event: 'refused_start', reason: 'practice_ensemble migration not applied' }));
  process.exit(78);
}
const relay = createRelay({
  db, origin: config.origin, key: config.key, audience: config.audience,
  authorize: (room, student) => roomAccess(db, room.slice(5), student),
  initialSource: room => starterFor(db, room.slice(5)),
});
relay.server.listen(port, '0.0.0.0', () => {
  console.log(JSON.stringify({ component: 'ensemble-relay', event: 'listening', port, tier: config.tier, origin: config.origin }));
});

let stopping = false;
async function stop(signal) {
  if (stopping) return;
  stopping = true;
  console.log(JSON.stringify({ component: 'ensemble-relay', event: 'draining', signal }));
  const deadline = setTimeout(() => process.exit(1), 10_000).unref();
  try {
    await relay.close(); // stops new upgrades, closes sockets (clients reconnect), waits for in-flight checkpoints
    await db.end();
  } finally {
    clearTimeout(deadline);
    process.exit(0);
  }
}
process.once('SIGTERM', () => void stop('SIGTERM'));
process.once('SIGINT', () => void stop('SIGINT'));
