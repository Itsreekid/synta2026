import { createHash } from 'node:crypto';

export const MAX_SOURCE = 64 * 1024;
export const MAX_STATE = 256 * 1024;
export const MAX_LOG = 32;
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export async function loadState(db, room) {
  const { rows } = await db.query('SELECT revision, snapshot FROM ensemble_room_state WHERE room = $1', [room]);
  return rows[0] ?? { revision: 0, snapshot: null };
}

export async function commitState(db, room, revision, snapshot, update) {
  if (snapshot.byteLength > MAX_STATE || update.byteLength > MAX_STATE) throw new Error('state_limit');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '2s'");
    await client.query("SET LOCAL statement_timeout = '3s'");
    await client.query("SET LOCAL synchronous_commit = 'on'");
    await client.query('INSERT INTO ensemble_room_state (room, snapshot) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [room, Buffer.alloc(0)]);
    const { rows: [current] } = await client.query(
      'SELECT revision, snapshot FROM ensemble_room_state WHERE room = $1 FOR UPDATE', [room]);
    if (current.snapshot.equals(Buffer.from(snapshot))) {
      await client.query('COMMIT');
      return current.revision;
    }
    if (current.revision !== revision) throw new Error('stale_writer');
    const next = revision + 1;
    await client.query('INSERT INTO ensemble_room_updates VALUES ($1, $2, $3, $4)',
      [room, next, digest(update), Buffer.from(update)]);
    await client.query('UPDATE ensemble_room_state SET revision = $2, snapshot = $3 WHERE room = $1',
      [room, next, Buffer.from(snapshot)]);
    await client.query('DELETE FROM ensemble_room_updates WHERE room = $1 AND revision <= $2', [room, next - MAX_LOG]);
    await client.query('COMMIT');
    return next;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
