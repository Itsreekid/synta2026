import { createServer } from 'node:http';
import { Hocuspocus } from '@hocuspocus/server';
import * as decoding from 'lib0/decoding';
import { WebSocketServer } from 'ws';
import * as Y from 'yjs';
import { checkpointBytes } from './checkpoint.mjs';
import { readCredential } from './credentials.mjs';
import { commitState, digest, loadState, MAX_SOURCE, MAX_STATE } from './persistence.mjs';

const roomPattern = /^room-[a-z0-9-]{1,36}$/;
const log = event => console.log(JSON.stringify({ component: 'ensemble-relay', event }));
function frameRoom(data) {
  const reader = decoding.createDecoder(data);
  const room = decoding.readVarString(reader);
  const type = decoding.readVarUint(reader);
  // Block client broadcast-stateless (type 6) so only the relay can signal a durable save.
  if (![0,1,2,3,4,5,7].includes(type) || (type === 1 && data.byteLength > 4096) ||
      (type === 5 && decoding.readVarString(reader) !== 'checkpoint')) return null;
  return room;
}

export function createRelay({ db, origin, key, authorize, connectionLimit = 220, roomLimit = 55, initialSource, audience = 'synta-ensemble-dev' }) {
  const checkpoints = new WeakMap();
  const inFlight = new Set();
  const issued = new Map();
  const active = new Map();
  const awarenessOwners = new WeakMap();
  let draining = false;

  function schedule(document, room) {
    const state = checkpoints.get(document);
    state.dirty = true;
    if (state.task) return state.task;
    const task = (async () => {
      while (state.dirty) {
        state.dirty = false;
        const snapshot = Y.encodeStateAsUpdate(document);
        const coverage = checkpointBytes(document);
        const update = state.vector ? Y.encodeStateAsUpdate(document, state.vector) : snapshot;
        const vector = Y.encodeStateVector(document);
        try {
          state.revision = await commitState(db, room, state.revision, snapshot, update);
          state.vector = vector;
          state.hash = digest(coverage);
          document.broadcastStateless('saved:' + state.hash);
        } catch (error) {
          document.broadcastStateless('unsaved');
          log(error.message === 'stale_writer' ? 'stale_writer' : 'checkpoint_unavailable');
          if (error.message === 'stale_writer') {
            for (const connection of document.getConnections()) connection.close({ code: 1012, reason: 'Reload required' });
          }
          break;
        }
      }
    })().finally(() => {
      state.task = null;
      inFlight.delete(task);
    });
    state.task = task;
    inFlight.add(task);
    return task;
  }

  const engine = new Hocuspocus({
    quiet: true, timeout: 45_000, maxPendingDocuments: 1,
    maxUnauthenticatedQueueSize: 16_384, maxUnauthenticatedQueueMessages: 8,
    async onAuthenticate({ documentName: room, token }) {
      if (draining || !roomPattern.test(room)) throw new Error('denied');
      const claims = readCredential(key, token, room, Date.now(), audience);
      if (issued.has(claims.nonce) || issued.size >= 5_000) throw new Error('denied');
      issued.set(claims.nonce, claims.exp);
      const identity = await authorize(room, claims.sub);
      if (!identity) throw new Error('denied');
      const seats = active.get(room) ?? new Set();
      if (seats.size >= 4 || (!active.has(room) && active.size >= roomLimit) ||
          [...seats].some(seat => seat.student === claims.sub)) throw new Error('denied');
      const seat = { student: claims.sub, identity, nextCheck: 0, awareness: null };
      seats.add(seat);
      active.set(room, seats);
      // The socket-close cleanup owns reservations, including failed document loads.
      return { seat };
    },
    async onLoadDocument({ document, documentName: room }) {
      const current = await loadState(db, room);
      if (current.snapshot?.length) Y.applyUpdate(document, current.snapshot);
      else if (initialSource) {
        const source = await initialSource(room);
        if (source) document.getText('python').insert(0, source);
        const snapshot = Y.encodeStateAsUpdate(document);
        current.revision = await commitState(db, room, current.revision, snapshot, snapshot);
      }
      checkpoints.set(document, { revision: current.revision, vector: Y.encodeStateVector(document), hash: null });
    },
    async connected({ context, connection }) {
      context.seat.connection = connection;
    },
    // Release the seat as soon as this document connection ends. A client can leave a room while keeping its
    // WebSocket open (multiplexed provider), so waiting for the socket to close would refuse a quick rejoin.
    async onDisconnect({ context, documentName, document }) {
      const seat = context?.seat;
      const seats = seat && active.get(documentName);
      if (!seats?.has(seat)) return;
      if (document) awarenessOwners.get(document)?.delete(seat.awareness);
      seats.delete(seat);
      if (!seats.size) active.delete(documentName);
    },
    async beforeHandleMessage({ context, documentName, connection }) {
      if (draining) throw { code: 1012, reason: 'Restarting' };
      if (Date.now() < context.seat.nextCheck) return;
      if (!await authorize(documentName, context.seat.student).catch(() => null)) {
        connection.close({ code: 4003, reason: 'Access unavailable' });
        throw { code: 4003, reason: 'Access unavailable' };
      }
      context.seat.nextCheck = Date.now() + 2_000;
    },
    async beforeSync({ document, payload, type }) {
      if (type === 0) return;
      const trial = new Y.Doc();
      try {
        Y.applyUpdate(trial, Y.encodeStateAsUpdate(document));
        Y.applyUpdate(trial, payload);
        if ([...trial.share.keys()].some(key => key !== 'python') ||
            Buffer.byteLength(trial.getText('python').toString()) > MAX_SOURCE ||
            Y.encodeStateAsUpdate(trial).byteLength > MAX_STATE ||
            trial.store.pendingStructs || trial.store.pendingDs) {
          throw { code: 1009, reason: 'Document limit' };
        }
      } finally {
        trial.destroy();
      }
    },
    async beforeHandleAwareness({ context, states, removedClients, document }) {
      const seat = context?.seat;
      const owners = awarenessOwners.get(document) ?? new Map();
      awarenessOwners.set(document, owners);
      for (const [id, state] of states) {
        if (!seat || (seat.awareness !== null && seat.awareness !== id) ||
            (owners.has(id) && owners.get(id) !== seat) || id === document.clientID) {
          states.delete(id);
          continue;
        }
        seat.awareness = id;
        owners.set(id, seat);
        const cursor = state.cursor;
        const validPosition = position => position && typeof position === 'object' &&
          JSON.stringify(position).length <= 240 && [position.type, position.item].every(ref =>
            ref === null || ref === undefined || (Number.isSafeInteger(ref.client) && Number.isSafeInteger(ref.clock)));
        states.set(id, { user: { name: seat.identity.name, avatar: seat.identity.avatar, id: seat.identity.id, owner: seat.identity.owner, color: seat.identity.color, colorLight: seat.identity.color + '33' },
          cursor: validPosition(cursor?.anchor) && validPosition(cursor?.head) ? cursor : null });
      }
      for (const id of removedClients) if (id !== seat?.awareness) removedClients.delete(id);
    },
    async onChange({ document, documentName }) {
      void schedule(document, documentName);
    },
    async onStateless({ payload, document, documentName }) {
      if (payload === 'checkpoint') await schedule(document, documentName);
    },
  });

  const server = createServer(async (request, response) => {
    let status = 404;
    if (request.url === '/health') status = 200;
    if (request.url === '/ready') {
      status = draining ? 503 : await db.query('SELECT 1 FROM ensemble_room_state LIMIT 1').then(() => 200, () => 503);
    }
    response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    response.end(JSON.stringify({ ready: status === 200 }));
  });
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_STATE + 64, perMessageDeflate: false });
  server.on('upgrade', (request, socket, head) => {
    const room = request.url?.slice(1);
    if (draining || request.headers.origin !== origin || !roomPattern.test(room ?? '') ||
        sockets.clients.size >= connectionLimit) {
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(request, socket, head, ws => {
      const requestUrl = new Request(origin + request.url, { headers: { origin } });
      const client = engine.handleConnection(ws, requestUrl);
      let count = 0;
      let windowStart = Date.now();
      ws.on('message', (data, binary) => {
        try {
          if (Date.now() - windowStart >= 1_000) {
            count = 0;
            windowStart = Date.now();
          }
          if (!binary || ++count > 60 || ws.bufferedAmount > 512 * 1024 ||
              frameRoom(data) !== room) {
            ws.close(1008, 'Scope or traffic limit');
            return;
          }
          client.handleMessage(data);
        } catch {
          ws.close(1008, 'Invalid message');
        }
      });
      ws.on('pong', () => client.touch());
      ws.on('error', () => log('socket_error'));
      ws.on('close', (code, reason) => client.handleClose({ code, reason: reason.toString() }));
    });
  });

  const check = setInterval(() => {
    for (const [nonce, expiry] of issued) if (expiry <= Date.now()) issued.delete(nonce);
    const now = Date.now();
    for (const [room, seats] of active) {
      for (const seat of seats) {
        if (!seat.connection || seat.connection.webSocket.readyState >= 2) {
          if (seat.connection || (seat.reservedUntil ??= now + 15_000) <= now) {
            const document = seat.connection?.document;
            if (document) awarenessOwners.get(document)?.delete(seat.awareness);
            seats.delete(seat);
          }
          continue;
        }
        if (seat.checking || now < seat.nextCheck) continue;
        seat.checking = true;
        authorize(room, seat.student).then(identity => {
          if (!identity) seat.connection.close({ code: 4003, reason: 'Access revoked' });
          seat.nextCheck = Date.now() + 2_000;
        }).catch(() => {
          seat.connection.close({ code: 1013, reason: 'Authorization unavailable' });
        }).finally(() => { seat.checking = false; });
      }
      if (!seats.size) active.delete(room);
    }
  }, 1000).unref();

  return { server, sockets, async close() {
    draining = true;
    clearInterval(check);
    const stopped = new Promise(resolve => server.close(resolve));
    for (const socket of sockets.clients) socket.close(1012, 'Restarting');
    const deadline = setTimeout(() => {
      for (const socket of sockets.clients) socket.terminate();
    }, 1_000);
    await Promise.allSettled([...inFlight]);
    await stopped;
    clearTimeout(deadline);
  } };
}
