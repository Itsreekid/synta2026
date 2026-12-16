import { loadRoom } from './fixture-room.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { cpus, totalmem, platform, release } from 'node:os';
import { randomUUID } from 'node:crypto';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { WebSocket } from 'ws';
import pg from 'pg';
import * as Y from 'yjs';
import { checkpointBytes } from './checkpoint.mjs';
import { commitState, digest, loadState, MAX_LOG } from './persistence.mjs';

const origin = 'http://127.0.0.1:4470';
const fixtureSessionKey = randomUUID() + randomUUID();
const relayOrigin = 'http://127.0.0.1:4471';
const database = new URL(process.env.DATABASE_URL);
assert.equal(database.hostname, '127.0.0.1');
assert.match(database.pathname, /^\/ensemble_qa_[a-z0-9_]+$/);
const db = new pg.Pool({ connectionString: database.href, max: 4 });
const marker = () => 'qa_' + randomUUID().replaceAll('-', '').slice(0, 12);
const report = observation => console.log(JSON.stringify(observation));
class LocalSocket extends WebSocket {
  constructor(url) { super(url, { origin }); this.on('error',err=>console.log('QA websocket error',err.message)); }
}

async function until(check, label, timeout = 15_000) {
  const end = performance.now() + timeout;
  while (performance.now() < end) {
    const value = await check();
    if (value) return value;
    await delay(35);
  }
  throw new Error('Timeout: ' + label);
}

async function start() {
  const child = spawn(process.execPath, ['local.mjs'], {
    env: { ...process.env, ENSEMBLE_LOCAL: '1', SOCIAL_ENABLED: 'true', ENSEMBLE_FIXTURE_SESSION_KEY: fixtureSessionKey, ENSEMBLE_APP_PORT: '4470',
      ENSEMBLE_RELAY_PORT: '4471', ENSEMBLE_RUNNER_PORT: '4472' },
    stdio: ['ignore','pipe','pipe'], windowsHide: true,
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', bytes => { output += bytes; });
  try {
    await until(() => output.includes('ensemble_local_started'), 'process startup ' + child.pid);
  } catch (error) {
    child.kill();
    throw new Error(error.message + '\n' + output);
  }
  child.log = () => output; return child;
}

async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exit = once(child, 'exit');
  child.kill('SIGKILL');
  await exit;
}

async function join(student, room) {
  const login = await fetch(origin + '/qa-login/' + student, { method: 'POST', headers: { origin }, redirect: 'manual' });
  assert.equal(login.status, 303);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  async function auth() {
    return fetch(origin + '/credential/' + room, { method: 'POST', headers: { origin, cookie } });
  }
  const response = await auth();
  if (!response.ok) return { refused: response.status };
  const initial = await response.json();
  let credential = initial.token;
  const doc = new Y.Doc();
  let ack;
  let unsaved = false;
  let appClose;

  const provider = new HocuspocusProvider({
    name: room, document: doc, url: initial.url, WebSocketPolyfill: LocalSocket,
    token: async () => {
      if (credential) {
        const first = credential;
        credential = undefined;
        return first;
      }
      try {
        const next = await auth();
        return next.ok ? (await next.json()).token : '';
      } catch { return ''; }
    },
    onAuthenticationFailed: ({ reason }) => console.log('qa authentication refused', room, reason), onClose: ({ event }) => { appClose = event?.code; if (!provider.synced) console.log('qa socket close', room, event?.code, event?.reason); },
    onStateless: ({ payload }) => {
      if (payload === 'unsaved') unsaved = true;
      else if (payload.startsWith('saved:')) ack = payload.slice(6);
    },
  });
  const socket = provider.configuration.websocketProvider;
  return { doc, text: doc.getText('python'), provider, socket, ack: () => ack, unsaved: () => unsaved,
    code: () => appClose, close() { provider.destroy(); doc.destroy(); } };
}

const waitSaved = connection => until(() => connection.ack() === digest(checkpointBytes(connection.doc)), 'durable ack');
async function waitSync(connection) {
  await until(() => connection.provider.synced, 'Yjs sync');
  connection.provider.sendStateless('checkpoint');
  await waitSaved(connection);
}

function processSample(pid) {
  if (platform() !== 'win32') return null;
  const result = execFileSync('powershell.exe', ['-NoProfile','-Command',
    '$p=Get-Process -Id ' + pid + '; [pscustomobject]@{cpu=$p.CPU;rss=$p.WorkingSet64}|ConvertTo-Json -Compress'],
  { encoding: 'utf8', windowsHide: true });
  return JSON.parse(result);
}
async function counters() {
  return (await db.query(`SELECT (SELECT coalesce(sum(revision),0)::int FROM ensemble_room_state) AS revisions,
    (SELECT count(*)::int FROM pg_stat_activity WHERE datname=current_database()) AS connections,
    (SELECT pg_total_relation_size('ensemble_room_state')+pg_total_relation_size('ensemble_room_updates'))::int AS bytes`)).rows[0];
}

test('persistence crash recovery, partition/reconnect, stale writer and 10/25/50 room measurements', { timeout: 170_000 }, async () => {
  let child;
  const opened = new Set();
  const connect = async (...args) => {
    const member = await join(...args);
    if (member.doc) opened.add(member);
    return member;
  };
  const disconnect = connection => { connection.close(); opened.delete(connection); };
  try {
    child = await start();
    const denied = await connect(5, 'room-aaaaaaaa-aaaa-4aaa-8aaa-000000000051');
    assert.equal(denied.refused, 403);
    const foreign = new WebSocket('ws://127.0.0.1:4471/room-aaaaaaaa-aaaa-4aaa-8aaa-000000000051', { origin: 'http://localhost:4472' });
    await once(foreign, 'close').catch(error => assert.match(error.message, /socket hang up|unexpected server response/i));
    const scoped = new LocalSocket('ws://127.0.0.1:4471/room-aaaaaaaa-aaaa-4aaa-8aaa-000000000051');
    await once(scoped, 'open');
    const wrongRoom = Uint8Array.from([41, ...Buffer.from('room-aaaaaaaa-aaaa-4aaa-8aaa-000000000052'), 0]);
    const close = once(scoped, 'close');
    scoped.send(wrongRoom);
    assert.equal((await close)[0], 1008);
    let member = await connect(1, loadRoom(50));
    await waitSync(member).catch(error=>{ throw new Error(error.message + ' · ' + child.log()); });
    const first = marker();
    member.text.insert(member.text.length, first);
    await waitSaved(member);
    const acknowledged = await loadState(db, loadRoom(50));
    await stop(child);
    const disconnectedAt = performance.now();
    await until(() => !member.provider.synced, 'hard process death detected');
    const offline = marker();
    member.text.insert(member.text.length, offline);
    child = await start();
    await until(() => member.provider.synced, 'reconnection');
    await waitSaved(member);
    const afterRestart = await loadState(db, loadRoom(50));
    const restored = new Y.Doc();
    Y.applyUpdate(restored, afterRestart.snapshot);
    assert.ok(restored.getText('python').toString().includes(first));
    assert.ok(restored.getText('python').toString().includes(offline));
    assert.ok(afterRestart.revision > acknowledged.revision);
    report({ reconnectAndDurableMs: Math.round(performance.now() - disconnectedAt) });
    // Close all prior clients so their local documents cannot repair a lost snapshot.
    const expected = member.text.toString();
    disconnect(member);
    await stop(child);
    child = await start();
    const fresh = await connect(2, loadRoom(50));
    await waitSync(fresh);
    assert.equal(fresh.text.toString(), expected, 'fresh peer restores full code after hard restart');
    disconnect(fresh);
    member = await connect(1, loadRoom(50));
    await waitSync(member);
    const fake = new Y.Doc();
    fake.getText('python').insert(0, marker());
    const different = Y.encodeStateAsUpdate(fake);
    await assert.rejects(commitState(db, loadRoom(50), acknowledged.revision, different, different), /stale_writer/);
    assert.equal(await commitState(db, loadRoom(50), afterRestart.revision, afterRestart.snapshot, afterRestart.snapshot), afterRestart.revision);
    fake.destroy();
    restored.destroy();
    // Isolate a persistence outage while authorization queries remain healthy.
    await db.query('ALTER TABLE ensemble_room_updates RENAME TO ensemble_room_updates_unavailable');
    try {
      const unavailable = marker();
      member.text.insert(member.text.length, unavailable);
      await until(member.unsaved, 'unsaved notification');
      assert.notEqual(member.ack(), digest(checkpointBytes(member.doc)));
    } finally {
      await db.query('ALTER TABLE ensemble_room_updates_unavailable RENAME TO ensemble_room_updates');
    }
    member.provider.sendStateless('checkpoint');
    await waitSaved(member);
    const blocker = 'eeeeeeee-eeee-4eee-8eee-000000000001';
    const blocked = 'eeeeeeee-eeee-4eee-8eee-000000000002';
    await db.query('INSERT INTO student_blocks(blocker_id,blocked_id) VALUES ($1,$2)', [blocker,blocked]);
    try {
      await until(() => !member.provider.synced, 'existing connection revoked');
      assert.equal((await connect(1, loadRoom(50))).refused, 403);
    } finally { await db.query('DELETE FROM student_blocks WHERE blocker_id=$1 AND blocked_id=$2', [blocker,blocked]); }
    disconnect(member);
    const bounded = await connect(1, loadRoom(49));
    await waitSync(bounded);
    const bound = await loadState(db, loadRoom(49));
    bounded.text.insert(0, 'x'.repeat(65_537));
    await until(() => !bounded.provider.synced, 'oversized document rejected');
    assert.equal((await loadState(db, loadRoom(49))).revision, bound.revision);
    disconnect(bounded);

    report({ machine: { os: platform() + ' ' + release(), cpu: cpus()[0].model, logical: cpus().length, ramBytes: totalmem(),
      node: process.version }, idle: processSample(child.pid) });
    for (const rooms of [10,25,50]) {
      const clients = [];
      const previous = await counters();
      for (let room = 1; room <= rooms; room++) {
        clients.push(await connect(1, loadRoom(room)), await connect(2, loadRoom(room)));
      }
      await Promise.all(clients.map(waitSync));
      const active = processSample(child.pid);
      const startTime = performance.now();
      let peakConnections = 0;
      const sample = setInterval(() => {
        void counters().then(stats => { peakConnections = Math.max(peakConnections, stats.connections); }, () => {});
      }, 100);
      try {
        for (let n = 0; n < 4; n++) {
          for (const socket of clients) socket.text.insert(socket.text.length, marker() + ' ');
          await Promise.all(clients.map(waitSaved));
        }
      } finally { clearInterval(sample); }
      const elapsedMs = Math.round(performance.now() - startTime);
      const after = await counters();
      const end = processSample(child.pid);
      const edits = clients.length * 4;
      report({ rooms, connections: clients.length, edits, elapsedMs, editsPerSecond: Math.round(edits * 1000 / elapsedMs),
        active, end, cpuSecondsEditing: active && end ? end.cpu - active.cpu : null,
        databaseSessions: Math.max(peakConnections, after.connections), checkpointRevisions: after.revisions - previous.revisions,
        relationBytes: after.bytes });
      clients.forEach(disconnect);
      await delay(1400);
    }
    const max = (await db.query('SELECT max(total)::int AS n FROM (SELECT count(*) AS total FROM ensemble_room_updates GROUP BY room) x')).rows[0];
    assert.ok(max.n <= MAX_LOG);
  } finally {
    opened.forEach(disconnect);
    await stop(child);
    await db.end();
  }
});
