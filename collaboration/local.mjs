import { loadRoom } from './fixture-room.mjs';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createRelay } from './relay.mjs';
import { issueCredential } from './credentials.mjs';
import { startRunner } from './runner-server.mjs';

const database = new URL(process.env.DATABASE_URL);
if (process.env.NODE_ENV === 'production' || process.env.ENSEMBLE_LOCAL !== '1' ||
    !['postgres:', 'postgresql:'].includes(database.protocol) || database.hostname !== '127.0.0.1' ||
    !/^\/ensemble_qa_[a-z0-9_]+$/.test(database.pathname) || process.env.DB_SSL === 'true') {
  throw new Error('Explicit local fixture database required');
}
process.env.JWT_SECRET = process.env.ENSEMBLE_FIXTURE_SESSION_KEY || randomBytes(32).toString('hex');
const require = createRequire(new URL('../backend/package.json', import.meta.url));
const express = require('express');
const jwt = require('jsonwebtoken');
const pool = (await import('../backend/config/db.js')).default;
const { configureAccountChecks, authApiMiddleware } = await import('../backend/middleware/requireAuth.js');
const { decide, loadPairContext } = await import('../backend/services/social/eligibility.js');
const { ownAvatarSummary } = await import('../backend/services/social/profiles.js');
const { socialFlags } = await import('../backend/services/social/flags.js');
configureAccountChecks(pool);
pool.options.connectionTimeoutMillis = 1_000;

const port = (value, fallback) => {
  const number = Number(value || fallback);
  if (!Number.isInteger(number) || number < 1024 || number > 65535) throw new Error('Invalid local port');
  return number;
};
const appPort = port(process.env.ENSEMBLE_APP_PORT, 4460);
const relayPort = port(process.env.ENSEMBLE_RELAY_PORT, 4461);
const runnerPort = port(process.env.ENSEMBLE_RUNNER_PORT, 4462);
const origin = 'http://127.0.0.1:' + appPort;
const runnerOrigin = 'http://localhost:' + runnerPort;
const key = randomBytes(32);
const students = Array.from({ length: 5 }, (_, n) => 'eeeeeeee-eeee-4eee-8eee-00000000000' + (n + 1));
const rooms = new Map([['room-aaaaaaaa-aaaa-4aaa-8aaa-000000000051', students.slice(0, 4)], ['room-aaaaaaaa-aaaa-4aaa-8aaa-000000000052', students.slice(0, 2)]]);
const colors = ['#c2410c', '#0369a1', '#7e22ce', '#15803d'];
for (let n = 1; n <= 50; n++) rooms.set(loadRoom(n), students.slice(0, 4));

async function authorize(room, student) {
  const members = rooms.get(room);
  const flags = socialFlags();
  if (!flags.social || (flags.pilotUserIds && !flags.pilotUserIds.has(student)) || !members?.includes(student)) return null;
  const peers = members.filter(id => id !== student);
  const contexts = await Promise.all(peers.map(id => loadPairContext(pool, id, student)));
  if (contexts.some(ctx => !ctx.classmates || ctx.viewer.restricted || ctx.target.restricted ||
      !decide('invite', ctx).allowed)) return null;
  const profile = await ownAvatarSummary(pool, student);
  if (!profile || profile.status !== 'active') return null;
  return { name: profile.displayName, avatar: profile.avatar, color: colors[members.indexOf(student)] };
}

const relay = createRelay({ db: pool, origin, key, authorize });
const app = express();
app.disable('x-powered-by');
app.use(require('cookie-parser')());
app.use((req, res, next) => {
  if (req.get('host') !== '127.0.0.1:' + appPort) return res.sendStatus(404);
  res.set({
    'Cache-Control': 'no-store',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
    'Permissions-Policy': 'cross-origin-isolated=(self "' + runnerOrigin + '")',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://127.0.0.1:" + relayPort + "; frame-src " + runnerOrigin + "; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  });
  next();
});
app.get('/', (req, res) => res.sendFile(fileURLToPath(new URL('./index.html', import.meta.url))));
app.get('/avatar.js', (req, res) => res.sendFile(fileURLToPath(new URL('../backend/public/js/avatar.js', import.meta.url))));
app.get('/editor-v1.js', (req, res) => res.sendFile(fileURLToPath(new URL('./dist/editor-v1.js', import.meta.url))));
app.post('/qa-login/:number', (req, res) => {
  const id = students[Number(req.params.number) - 1];
  if (!id || req.get('origin') !== origin) return res.sendStatus(403);
  res.cookie('synta_access', jwt.sign({ id, role: 'user' }, process.env.JWT_SECRET, { expiresIn: '45m' }),
    { httpOnly: true, sameSite: 'strict' }).redirect(303, '/');
});
app.post('/credential/:room', authApiMiddleware, async (req, res) => {
  if (req.get('origin') !== origin) return res.sendStatus(403);
  try {
    const identity = await authorize(req.params.room, req.user.id);
    if (!identity) return res.sendStatus(403);
    res.json({ identity, subject: req.user.id, token: issueCredential(key, req.params.room, req.user.id),
      url: 'ws://127.0.0.1:' + relayPort + '/' + req.params.room, runnerOrigin });
  } catch {
    res.sendStatus(503);
  }
});

await pool.query(await readFile(new URL('./seed.sql', import.meta.url), 'utf8'));
await pool.query('SELECT 1 FROM ensemble_room_state LIMIT 1');
const appServer = createServer(app);
appServer.listen(appPort, '127.0.0.1');
relay.server.listen(relayPort, '127.0.0.1');
const runner = startRunner({ port: runnerPort, parentOrigin: origin });
console.log(JSON.stringify({ event: 'ensemble_local_started', origin, relayPort, runnerPort }));
let closing = false;
async function stop() {
  if (closing) return;
  closing = true;
  appServer.close();
  runner.close();
  await relay.close();
  await pool.end();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
