// Code Pratique Ensemble — HOSTED mode verification (local, disposable PostgreSQL; nothing hosted is contacted).
//   DATABASE_URL=postgresql://…@127.0.0.1:<port>/ensemble_qa_staging_<x>   (schema + migrations + seed.sql)
//   node --test hosted.test.mjs
// Covers: hosted/local configuration matrix, restricted staging tier vs production gate, credential audience binding,
// production build isolation (Dockerfile allow-lists, staged images run without local fixtures), unauthorized WebSocket
// rejection, authorized WSS-equivalent session with durable save, graceful shutdown + reconnect after restart,
// runner isolation headers, application credential endpoint in hosted mode.
import assert from 'node:assert/strict';
import test from 'node:test';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { WebSocket } from 'ws';
import * as Y from 'yjs';
import { issueCredential, readCredential } from './credentials.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const database = new URL(process.env.DATABASE_URL);
assert.equal(database.hostname, '127.0.0.1');
assert.match(database.pathname, /^\/ensemble_qa_staging_[a-z0-9_]+$/, 'disposable ensemble_qa_staging_* database required');

const APP = 'https://staging.synta.test';
const RELAY = 'wss://collab.staging.synta.test';
const RUNNER = 'https://runner.staging.synta.test';
const KEY = 'hosted-qa-relay-key-0123456789abcdefghijklmnopqrstuvwxyz';   // ≥ 43 chars, test-only
const ids = Array.from({ length: 5 }, (_, n) => 'eeeeeeee-eeee-4eee-8eee-00000000000' + (n + 1));
const hostedEnv = (extra = {}) => ({
  NODE_ENV: 'production', SYNTA_DEPLOYMENT: 'staging', DATABASE_URL: process.env.DATABASE_URL, DB_SSL: 'false',
  SOCIAL_ENABLED: 'true', SOCIAL_PILOT_USER_IDS: ids.join(','), PRACTICE_ENSEMBLE_ENABLED: 'true', PRACTICE_ENSEMBLE_MODE: 'hosted',
  PRACTICE_APP_ORIGIN: APP, PRACTICE_RELAY_ORIGIN: RELAY, PRACTICE_RUNNER_ORIGIN: RUNNER, PRACTICE_RELAY_KEY: KEY,
  JWT_SECRET: 'hosted-qa-jwt-secret-distinct-from-relay-key-000000', ...extra,
});
Object.assign(process.env, hostedEnv());
const { practiceEnsembleConfig } = await import('../backend/services/practice-ensemble-config.js');
const { socialFlags, stagingTierAllowed } = await import('../backend/services/social/flags.js');
const practice = await import('../backend/services/practice-ensemble.js');

test('configuration: hosted mode is explicit, strict and never replaces the legal acknowledgment', () => {
  const ok = practiceEnsembleConfig(hostedEnv());
  assert.equal(ok.mode, 'hosted');
  assert.equal(ok.tier, 'staging');
  assert.deepEqual([ok.origin, ok.socket, ok.runner, ok.audience], [APP, RELAY, RUNNER, 'synta-ensemble:' + APP]);
  const refused = {
    'production instance (no staging tier, no legal ack)': { SYNTA_DEPLOYMENT: '' },
    'staging tier on a database without "staging"': { DATABASE_URL: 'postgresql://u:p@db:5432/synta' },
    'staging tier with an empty pilot list': { SOCIAL_PILOT_USER_IDS: '' },
    'plain http app origin': { PRACTICE_APP_ORIGIN: 'http://staging.synta.test' },
    'plain ws relay': { PRACTICE_RELAY_ORIGIN: 'ws://collab.staging.synta.test' },
    'runner on the app host (cookies)': { PRACTICE_RUNNER_ORIGIN: APP },
    'runner on the relay host': { PRACTICE_RUNNER_ORIGIN: 'https://collab.staging.synta.test' },
    'origin with a path': { PRACTICE_APP_ORIGIN: APP + '/app' },
    'short relay key': { PRACTICE_RELAY_KEY: 'short-key' },
    'relay key equal to JWT_SECRET': { PRACTICE_RELAY_KEY: KEY, JWT_SECRET: KEY },
    'unknown mode': { PRACTICE_ENSEMBLE_MODE: 'cloud' },
    'feature flag off': { PRACTICE_ENSEMBLE_ENABLED: 'false' },
  };
  for (const [label, extra] of Object.entries(refused)) assert.equal(practiceEnsembleConfig(hostedEnv(extra)), null, label);
  assert.equal(practiceEnsembleConfig(hostedEnv({ SYNTA_DEPLOYMENT: '', SOCIAL_PRODUCTION_ACK: 'legal-review-complete' })).tier, 'production',
    'real production only after the legal acknowledgment');
  // Local mode is unchanged and still refused in production.
  const local = { NODE_ENV: 'development', PRACTICE_ENSEMBLE_ENABLED: 'true', DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/ensemble_qa_x',
    PRACTICE_APP_ORIGIN: 'http://127.0.0.1:4530', PRACTICE_RELAY_ORIGIN: 'ws://127.0.0.1:4531', PRACTICE_RUNNER_ORIGIN: 'http://localhost:4532', PRACTICE_RELAY_KEY: KEY };
  assert.equal(practiceEnsembleConfig(local).mode, 'local');
  assert.equal(practiceEnsembleConfig({ ...local, NODE_ENV: 'production' }), null);
  assert.equal(practiceEnsembleConfig({ ...local, DATABASE_URL: 'postgresql://u:p@db:5432/synta' }), null);
});

test('restricted staging tier: Camarades on synthetic staging only; production gate unchanged', () => {
  assert.equal(stagingTierAllowed(hostedEnv()), true);
  assert.equal(socialFlags(hostedEnv()).social, true);
  const production = { NODE_ENV: 'production', SOCIAL_ENABLED: 'true', DATABASE_URL: 'postgresql://u:p@db:5432/synta', SOCIAL_PILOT_USER_IDS: ids[0] };
  assert.equal(socialFlags(production).social, false, 'production without the legal acknowledgment stays off');
  assert.equal(socialFlags({ ...production, SYNTA_DEPLOYMENT: 'staging' }).social, false, 'declaring staging on a production database is not enough');
  assert.equal(socialFlags({ ...production, SOCIAL_PRODUCTION_ACK: 'legal-review-complete' }).social, true);
  assert.equal(practice.ensembleEnabled({ ...production }), false);
});

test('credentials are bound to the environment audience, the room and a short lifetime', () => {
  const room = 'room-' + ids[0];
  const hosted = issueCredential(KEY, room, ids[0], 'synta-ensemble:' + APP);
  assert.equal(readCredential(KEY, hosted, room, Date.now(), 'synta-ensemble:' + APP).sub, ids[0]);
  assert.throws(() => readCredential(KEY, hosted, room), /denied/, 'a hosted credential is useless on a local relay');
  assert.throws(() => readCredential(KEY, issueCredential(KEY, room, ids[0]), room, Date.now(), 'synta-ensemble:' + APP), /denied/, 'dev credential refused by hosted relay');
  assert.throws(() => readCredential(KEY, hosted, 'room-' + ids[1], Date.now(), 'synta-ensemble:' + APP), /denied/, 'other room');
  assert.throws(() => readCredential(KEY + 'x', hosted, room, Date.now(), 'synta-ensemble:' + APP), /denied/, 'other key');
  assert.throws(() => readCredential(KEY, hosted, room, Date.now() + 60_000, 'synta-ensemble:' + APP), /denied/, 'expired');
});

// ── Production build isolation: stage exactly what each Dockerfile copies, then run it ──
async function dockerSources(file) {
  const text = (await readFile(path.join(repo, file), 'utf8')).replace(/\\\r?\n\s*/g, ' ');
  return text.split(/\r?\n/).filter(line => /^COPY\s+(?!--from)/.test(line)).flatMap(line => line.trim().split(/\s+/).slice(1, -1));
}
const FORBIDDEN = /(?:^|\/)(?:local\.mjs|rooms\.mjs|seed\.sql|fixture\.sql|tests?\/|.*\.test\.m?js|index\.html)$/;

test('production builds contain no fixture, synthetic login or test code', async () => {
  for (const file of ['collaboration/Dockerfile.relay', 'collaboration/Dockerfile.runner', 'backend/Dockerfile']) {
    for (const source of await dockerSources(file)) assert.doesNotMatch(source, FORBIDDEN, file + ' copies ' + source);
  }
  const ignore = await readFile(path.join(repo, '.dockerignore'), 'utf8');
  for (const entry of ['backend/tests', 'collaboration/dist', '**/.env']) assert.ok(ignore.includes(entry), '.dockerignore ' + entry);
  const app = await readFile(path.join(repo, 'backend/Dockerfile'), 'utf8');
  assert.match(app, /COPY --from=ensemble \/collaboration\/dist\/room-editor-v2\.js/);
  const imports = (await readFile(path.join(repo, 'collaboration/relay-server.mjs'), 'utf8')).match(/^\s*(?:import\b.*|.*await import\(.*)$/gm).join('\n');
  assert.doesNotMatch(imports, /local\.mjs|rooms\.mjs|seed|fixture|credentials\.mjs/, 'relay entrypoint imports no fixture/login/issuer: ' + imports);
});

async function stage(dockerfile, links) {
  const dir = await mkdtemp(path.join(tmpdir(), 'synta-image-'));
  for (const source of await dockerSources(dockerfile)) {
    const target = dockerfile.endsWith('runner') ? path.join(dir, path.basename(source)) : path.join(dir, source);
    await mkdir(path.dirname(target), { recursive: true });
    await cp(path.join(repo, source), target, { recursive: true });
  }
  for (const [from, to] of links) {
    await mkdir(path.dirname(path.join(dir, to)), { recursive: true });
    await symlink(path.join(repo, from), path.join(dir, to), 'junction');
  }
  return dir;
}
function start(script, cwd, env) {
  const child = spawn(process.execPath, [script], { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  return { child, log: () => output };
}
async function waitFor(url, headers = {}) {
  for (let attempt = 0; attempt < 80; attempt++) {
    try { const res = await fetch(url, { headers }); if (res.status === 200) return res; } catch { /* starting */ }
    await delay(150);
  }
  throw new Error('not ready: ' + url);
}

test('isolated runner: cookie-free, framed only by the app, exact host, health check', async () => {
  const dir = await stage('collaboration/Dockerfile.runner', [['collaboration/dist/runtime', 'dist/runtime']]);
  await writeFile(path.join(dir, 'package.json'), '{"type":"module"}');
  const bad = start('runner-hosted.mjs', dir, { PRACTICE_APP_ORIGIN: APP, PRACTICE_RUNNER_ORIGIN: APP, PRACTICE_RUNNER_PORT: '4582' });
  const [code] = await once(bad.child, 'exit');
  assert.equal(code, 78, 'refuses a runner on the app host');
  const runner = start('runner-hosted.mjs', dir, { PRACTICE_APP_ORIGIN: APP, PRACTICE_RUNNER_ORIGIN: RUNNER, PRACTICE_RUNNER_PORT: '4582' });
  try {
    await waitFor('http://127.0.0.1:4582/health');
    const { request } = await import('node:http');
    const get = (pathName, host) => new Promise((resolve, reject) => request({ host: '127.0.0.1', port: 4582, path: pathName, headers: { host } }, res => {
      let body = ''; res.on('data', c => { body += c; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    }).on('error', reject).end());
    const page = await get('/', 'runner.staging.synta.test');
    assert.equal(page.status, 200);
    assert.equal(page.headers['cross-origin-embedder-policy'], 'require-corp');
    assert.match(page.headers['content-security-policy'], new RegExp("frame-ancestors " + APP.replace(/[.]/g, '\\.') + ';'));
    assert.equal(page.headers['set-cookie'], undefined, 'never sets cookies');
    assert.match((await get('/bridge.js', 'runner.staging.synta.test')).body, new RegExp('expectedOrigin = "' + APP.replace(/[.]/g, '\\.') + '"'));
    assert.equal((await get('/runtime/pyodide.asm.wasm', 'runner.staging.synta.test')).headers['content-type'], 'application/wasm');
    assert.equal((await get('/', 'staging.synta.test')).status, 404, 'other host refused');
    assert.equal((await get('/runner-server.mjs', 'runner.staging.synta.test')).status, 404, 'no source listing');
    assert.equal((await get('/runtime/../runner-hosted.mjs', 'runner.staging.synta.test')).status, 404);
  } finally {
    runner.child.kill('SIGTERM');
    if (runner.child.exitCode === null) await once(runner.child, 'exit');
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test('hosted relay (staged image): origin + credential checks, durable save, graceful restart, reconnect', { timeout: 90000 }, async () => {
  const pg = createRequire(path.join(repo, 'backend/package.json'))('pg');
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const dir = await stage('collaboration/Dockerfile.relay', [['backend/node_modules', 'backend/node_modules'], ['collaboration/node_modules', 'collaboration/node_modules']]);
  const env = { ...hostedEnv(), PRACTICE_RELAY_PORT: '4581' };
  let relay;
  const providers = [];
  try {
    await db.query("DELETE FROM practice_rooms WHERE owner_id = $1", [ids[0]]);
    const { id } = await practice.createRoom(db, ids[0], 'print("hosted")');
    const room = 'room-' + id;
    relay = start('collaboration/relay-server.mjs', dir, env);
    await waitFor('http://127.0.0.1:4581/ready');
    assert.equal((await fetch('http://127.0.0.1:4581/health')).status, 200);
    assert.doesNotMatch(relay.log(), /seed|fixture|qa-login/i);

    // Unauthorized upgrades are destroyed before any Yjs traffic.
    for (const origin of ['https://evil.example', 'http://staging.synta.test', undefined]) {
      const socket = new WebSocket('ws://127.0.0.1:4581/' + room, origin ? { origin } : {});
      // Refused upgrades surface as « socket hang up »: settle once, swallow later events (no unhandled rejections).
      const outcome = await new Promise(resolve => {
        socket.on('open', () => resolve('open'));
        socket.on('error', () => resolve('refused'));
        socket.on('close', () => resolve('refused'));
      });
      assert.equal(outcome, 'refused', 'origin ' + origin);
      socket.terminate();
    }
    class AppOriginSocket extends WebSocket { constructor(url) { super(url, { origin: APP }); } }
    const connect = (token, text = new Y.Doc()) => new Promise(resolve => {
      const doc = text;
      const provider = new HocuspocusProvider({ url: 'ws://127.0.0.1:4581/' + room, name: room, document: doc, token, WebSocketPolyfill: AppOriginSocket,
        onAuthenticated: () => resolve({ provider, doc, ok: true }), onAuthenticationFailed: () => resolve({ provider, doc, ok: false }) });
      providers.push(provider);
    });
    const audience = 'synta-ensemble:' + APP;
    assert.equal((await connect(issueCredential(KEY, room, ids[0]))).ok, false, 'dev-audience credential refused');
    assert.equal((await connect(issueCredential(KEY, room, ids[4], audience))).ok, false, 'non-member refused');
    assert.equal((await connect(issueCredential('another-key-of-sufficient-length-0123456789abcdef', room, ids[0], audience))).ok, false, 'wrong key refused');
    const owner = await connect(() => issueCredential(KEY, room, ids[0], audience));
    assert.equal(owner.ok, true, 'member with a hosted credential accepted');
    const text = owner.doc.getText('python');
    for (let i = 0; i < 50 && text.toString() !== 'print("hosted")'; i++) await delay(100);
    assert.equal(text.toString(), 'print("hosted")', 'starter loaded from PostgreSQL');
    const saved = new Promise(resolve => owner.provider.on('stateless', ({ payload }) => { if (String(payload).startsWith('saved:')) resolve(payload); }));
    text.insert(text.length, '\nx = 42');
    owner.provider.sendStateless('checkpoint');
    assert.match(await Promise.race([saved, delay(8000).then(() => 'timeout')]), /^saved:[a-f0-9]{64}$/, 'durable checkpoint acknowledged');
    const stored = (await db.query('SELECT revision FROM ensemble_room_state WHERE room = $1', [room])).rows[0];
    assert.ok(stored && stored.revision > 0, 'state persisted');

    // Graceful shutdown (SIGTERM drains and exits 0), then a fresh relay serves the durable document.
    relay.child.kill('SIGTERM');
    const [exitCode] = await once(relay.child, 'exit');
    assert.ok(exitCode === 0 || exitCode === null, 'graceful exit ' + exitCode + ' ' + relay.log());
    relay = start('collaboration/relay-server.mjs', dir, env);
    await waitFor('http://127.0.0.1:4581/ready');
    const again = await connect(() => issueCredential(KEY, room, ids[0], audience));
    assert.equal(again.ok, true, 'reconnect after restart');
    const replay = again.doc.getText('python');
    for (let i = 0; i < 50 && !replay.toString().includes('x = 42'); i++) await delay(100);
    assert.equal(replay.toString(), 'print("hosted")\nx = 42', 'durable content after restart');
    await db.query('UPDATE practice_rooms SET closed_at = now() WHERE id = $1', [id]);
    assert.equal((await connect(issueCredential(KEY, room, ids[0], audience))).ok, false, 'closed room refused');
  } catch (error) {
    error.message += '\nRELAY LOG:\n' + (relay?.log() ?? '') + '\nSTACK ' + error.stack;
    throw error;
  } finally {
    for (const provider of providers) provider.destroy();
    if (relay && relay.child.exitCode === null) { relay.child.kill('SIGTERM'); await once(relay.child, 'exit').catch(() => {}); }
    await db.end();
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test('application credential endpoint in hosted mode: exact origin, hosted audience, WSS and runner addresses', async () => {
  const require = createRequire(path.join(repo, 'backend/package.json'));
  const express = require('express'); const cookieParser = require('cookie-parser'); const jwt = require('jsonwebtoken');
  const db = (await import('../backend/config/db.js')).default;
  const { configureAccountChecks } = await import('../backend/middleware/requireAuth.js');
  const { createPracticeEnsembleRouter } = await import('../backend/routes/practice-ensemble-api.js');
  configureAccountChecks(db);
  await db.query("DELETE FROM practice_rooms WHERE owner_id = $1", [ids[1]]);
  const { id } = await practice.createRoom(db, ids[1], 'print(1)');
  const app = express();
  app.use(cookieParser(), express.json(), createPracticeEnsembleRouter(db));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const cookie = 'synta_access=' + jwt.sign({ id: ids[1], role: 'user' }, process.env.JWT_SECRET, { expiresIn: '5m' });
    const call = origin => fetch(`http://127.0.0.1:${server.address().port}/api/practice-ensemble/rooms/${id}/credential`, { method: 'POST', headers: { cookie, origin } });
    assert.equal((await call('https://evil.example')).status, 403, 'foreign origin refused');
    const granted = await call(APP);
    assert.equal(granted.status, 200);
    const body = await granted.json();
    assert.equal(body.url, RELAY + '/room-' + id);
    assert.equal(body.runner, RUNNER);
    assert.equal(readCredential(KEY, body.token, 'room-' + id, Date.now(), 'synta-ensemble:' + APP).sub, ids[1]);
    const other = 'synta_access=' + jwt.sign({ id: ids[4], role: 'user' }, process.env.JWT_SECRET, { expiresIn: '5m' });
    const denied = await fetch(`http://127.0.0.1:${server.address().port}/api/practice-ensemble/rooms/${id}/credential`, { method: 'POST', headers: { cookie: other, origin: APP } });
    assert.ok([403, 404].includes(denied.status), 'non-member gets no credential');
  } finally {
    server.close();
    await db.query('UPDATE practice_rooms SET closed_at = now() WHERE owner_id = $1 AND closed_at IS NULL', [ids[1]]);
    await db.end();
  }
});
