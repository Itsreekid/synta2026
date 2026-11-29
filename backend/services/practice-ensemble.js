import { decide, loadPairContext, participationSql } from './social/eligibility.js';
import { listRelationships } from './social/connections.js';
import { ownAvatarSummary } from './social/profiles.js';
import { lockPair, requireUuid, SocialError, withTransaction } from './social/db.js';
import { socialFlags } from './social/flags.js';
import { insertNotification } from './notify.js';
import { practiceEnsembleConfig } from './practice-ensemble-config.js';

export const CAPACITY = 4;
const unavailable = () => new SocialError(404, 'ROOM_UNAVAILABLE', 'Salle ou invitation indisponible.');
const conflict = (code, text) => new SocialError(409, code, text);
const colors = ['#fb923c', '#38bdf8', '#c084fc', '#4ade80'];
const activeRoom = 'SELECT id, owner_id, starter FROM practice_rooms WHERE id=$1 AND closed_at IS NULL';

export function ensembleEnabled(env = process.env) {
  // Local mode never runs in production; hosted mode only where practice-ensemble-config allows it (staging tier or legal ack).
  return env.PRACTICE_ENSEMBLE_ENABLED === 'true' && socialFlags(env).social &&
    (env.NODE_ENV !== 'production' || practiceEnsembleConfig(env)?.mode === 'hosted');
}

export async function ensembleReady(db) {
  const { rows: [row] } = await db.query("SELECT to_regclass('practice_rooms') IS NOT NULL AND to_regclass('ensemble_room_state') IS NOT NULL AS ready");
  return row.ready;
}

function inPilot(id) {
  const pilot = socialFlags().pilotUserIds;
  return !pilot || pilot.has(id);
}

async function eligible(db, id) {
  if (!inPilot(id)) return false;
  const { rows: [row] } = await db.query(`SELECT ${participationSql('u','p')}
    AND NOT (p.social_status='restricted' AND (p.social_restricted_until IS NULL OR p.social_restricted_until > now())) AS allowed
    FROM users u JOIN student_profiles p ON p.user_id=u.id WHERE u.id=$1`, [id]);
  return row?.allowed === true;
}
async function pairAllowed(db, from, to, invite = false) {
  if (!inPilot(from) || !inPilot(to)) return false;
  const p = await loadPairContext(db, from, to);
  const allowed = p.classmates && !p.blocked && p.viewer.participates && p.target.participates &&
    !p.viewer.restricted && !p.target.restricted && p.connection?.status === 'accepted';
  return allowed && (!invite || decide('invite', p).allowed);
}
const memberRows = (db, room) => db.query(
  'SELECT student_id FROM practice_room_members WHERE room_id=$1 AND left_at IS NULL ORDER BY joined_at,student_id', [room]
).then(result => result.rows.map(row => row.student_id));

async function membersAllowed(db, room, id, members) {
  if (!members.includes(id) || !await eligible(db, id)) return false;
  if (id === room.owner_id) return true;
  return pairAllowed(db, room.owner_id, id);
}

export async function roomAccess(db, id, student) {
  if (!ensembleEnabled() || !inPilot(student)) return null;
  const { rows: [room] } = await db.query(activeRoom, [id]);
  if (!room) return null;
  const all = await memberRows(db, id);
  if (!await membersAllowed(db, room, student, all)) return null;
  // If two guests become mutually blocked, the later seat loses access.
  if (student !== room.owner_id) {
    const { rowCount } = await db.query(`SELECT 1 FROM student_blocks
      WHERE (blocker_id=$1 AND blocked_id=ANY($2::uuid[])) OR (blocked_id=$1 AND blocker_id=ANY($2::uuid[]))`,
    [student, all.slice(0, all.indexOf(student))]);
    if (rowCount) return null;
  }
  const identity = await ownAvatarSummary(db, student);
  return identity && { name: identity.displayName, avatar: identity.avatar, color: colors[all.indexOf(student) % colors.length],
    id: student, owner: student === room.owner_id };
}
export async function starterFor(db, id) {
  const { rows: [room] } = await db.query(activeRoom, [id]);
  if (!room) throw unavailable();
  return room.starter;
}
function sourceText(value) {
  if (typeof value !== 'string' || value.includes('\0') || Buffer.byteLength(value) > 65536) {
    throw new SocialError(400,'INVALID_SOURCE','Le code doit tenir dans 64 Ko.');
  }
  return value;
}
async function lockRoom(client, roomId) {
  const { rows: [room] } = await client.query(activeRoom + ' FOR UPDATE', [roomId]);
  if (!room) throw unavailable();
  return room;
}
async function requireOwner(db, room, user) {
  if (room.owner_id !== user || !await eligible(db,user)) throw unavailable();
}
async function settle(db, room, state, invitation = null) {
  await db.query(`WITH changed AS (
    UPDATE practice_room_invitations SET state=$2 WHERE room_id=$1 AND state='pending'
      AND ($3::uuid IS NULL OR id=$3) AND ($2 <> 'expired' OR expires_at<=now())
    RETURNING notification_id)
    DELETE FROM notifications WHERE id IN (SELECT notification_id FROM changed)`, [room,state,invitation]);
}
export async function createRoom(db, user, starter) {
  const source = sourceText(starter);
  return withTransaction(db, async client => {
    if (!await eligible(client,user)) throw unavailable();
    await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[user]);
    const { rows: [quota] } = await client.query("SELECT count(*)::int AS total FROM practice_rooms WHERE owner_id=$1 AND created_at>now()-interval '1 day'",[user]);
    if (quota.total >= 5) throw new SocialError(429,'ROOM_LIMIT','Limite quotidienne de salles atteinte.');
    const { rows: [room] } = await client.query(`INSERT INTO practice_rooms(owner_id,starter) VALUES($1,$2)
      ON CONFLICT(owner_id) WHERE closed_at IS NULL DO NOTHING RETURNING id`, [user,source]);
    if (!room) throw conflict('OPEN_ROOM','Ferme ta salle existante avant d’en créer une autre.');
    await client.query('INSERT INTO practice_room_members(room_id,student_id) VALUES($1,$2)',[room.id,user]);
    return room;
  });
}
export async function listRooms(db,user) {
  if (!await eligible(db,user)) throw unavailable();
  const { rows: rooms } = await db.query(`SELECT r.id FROM practice_rooms r JOIN practice_room_members m ON m.room_id=r.id
    WHERE m.student_id=$1 AND m.left_at IS NULL AND r.closed_at IS NULL ORDER BY m.joined_at DESC LIMIT 30`,[user]);
  const active = [];
  for (const room of rooms) {
    const identity = await roomAccess(db,room.id,user);
    if (identity) active.push({id:room.id, owner:identity.owner});
  }
  return active;
}
export async function roomInfo(db, roomId, user) {
  const self = await roomAccess(db,roomId,user);
  if (!self) throw unavailable();
  const ids = await memberRows(db,roomId);
  const members = (await Promise.all(ids.map(id => roomAccess(db,roomId,id)))).filter(Boolean);
  return { id:roomId, self, capacity:CAPACITY, count:ids.length, members };
}
export async function candidates(db, roomId, owner, { q = '', cursor } = {}) {
  const { rows: [room] } = await db.query(activeRoom,[roomId]);
  if (!room) throw unavailable();
  await requireOwner(db, room, owner);
  const list = await listRelationships(db,owner,'connections',{cursor,limit:20,q});

  const ids = await memberRows(db,roomId);
  const { rows } = await db.query(`SELECT id,recipient_id FROM practice_room_invitations
    WHERE room_id=$1 AND state='pending' AND expires_at>now()`,[roomId]);
  const pending = new Map(rows.map(row => [row.recipient_id,row.id]));
  const items = [];
  for (const profile of list.items) {
    if (ids.includes(profile.id)) continue;
    if (await pairAllowed(db,owner,profile.id,true)) items.push({...profile,pendingInvitation:pending.get(profile.id) ?? null});
  }
  return { items,nextCursor:list.nextCursor,remaining:CAPACITY-ids.length };
}
export async function invite(db,roomId,owner,to) {
  requireUuid(to);
  return withTransaction(db,async client => {
    const room = await lockRoom(client,roomId);
    await requireOwner(client,room,owner);
    if (owner === to) throw unavailable();
    await lockPair(client,owner,to);
    if (!await pairAllowed(client,owner,to,true)) throw unavailable();
    await settle(client,roomId,'expired');
    const ids = await memberRows(client,roomId);
    if (ids.includes(to)) throw conflict('ALREADY_MEMBER','Ce camarade est déjà membre.');
    if (ids.length >= CAPACITY) throw conflict('ROOM_FULL','La salle est complète.');
    const result = await client.query(`SELECT id FROM practice_room_invitations
      WHERE room_id=$1 AND recipient_id=$2 AND state='pending'`,[roomId,to]);
    if (result.rowCount) return result.rows[0];
    const { rows: [quota] } = await client.query(`SELECT count(*)::int AS total FROM practice_room_invitations i JOIN practice_rooms r ON r.id=i.room_id
      WHERE r.owner_id=$1 AND i.created_at > now()-interval '1 day'`,[owner]);
    if (quota.total >= 20) throw new SocialError(429,'INVITE_LIMIT','Limite quotidienne atteinte.');
    const { rows: [created] } = await client.query('INSERT INTO practice_room_invitations(room_id,recipient_id) VALUES($1,$2) RETURNING id',[roomId,to]);
    const notification = await insertNotification(client,{userId:to,socialActorId:owner,type:'social_practice_invite',
      title:'Code Pratique Ensemble',message:'Un camarade t’invite à programmer.',link:'/app/code-pratique?ensemble=1&invitation='+created.id});
    await client.query('UPDATE practice_room_invitations SET notification_id=$2 WHERE id=$1',[created.id,notification]);
    return created;
  });
}
export async function invitationInfo(db,id,user) {
  const { rows: [row] } = await db.query(`SELECT i.room_id,i.expires_at,r.owner_id FROM practice_room_invitations i JOIN practice_rooms r ON r.id=i.room_id
    WHERE i.id=$1 AND i.recipient_id=$2 AND i.state='pending' AND i.expires_at>now() AND r.closed_at IS NULL`,[id,user]);
  if (!row || !await pairAllowed(db,row.owner_id,user,true)) throw unavailable();
  const owner = await ownAvatarSummary(db,row.owner_id);
  return {id,expiresAt:row.expires_at,owner:{displayName:owner.displayName,avatar:owner.avatar}};
}
export async function respond(db,id,user,action) {
  return withTransaction(db,async client => {
    const { rows: [target] } = await client.query('SELECT room_id FROM practice_room_invitations WHERE id=$1',[id]);
    if (!target) throw unavailable();
    const room = await lockRoom(client,target.room_id);
    const { rows: [row] } = await client.query('SELECT recipient_id,state,expires_at>now() AS valid FROM practice_room_invitations WHERE id=$1',[id]);
    if (action === 'cancel') {
      await requireOwner(client,room,user);
      await settle(client,room.id,'cancelled',id);
      return {};
    }
    if (row.recipient_id !== user) throw unavailable();
    if (action === 'decline') {
      await settle(client,room.id,'declined',id);
      return {};
    }
    if (row.state === 'accepted' && await roomAccess(client,room.id,user)) return {roomId:room.id};
    if (row.state !== 'pending' || !row.valid) throw unavailable();
    await lockPair(client,room.owner_id,user);
    if (!await pairAllowed(client,room.owner_id,user,true)) throw unavailable();
    await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[user]);
    const {rows:[quota]}=await client.query('SELECT count(*)::int AS total FROM practice_room_members m JOIN practice_rooms r ON r.id=m.room_id WHERE m.student_id=$1 AND m.left_at IS NULL AND r.closed_at IS NULL',[user]);
    if (quota.total>=20) throw conflict('MEMBERSHIP_LIMIT','Tu as atteint la limite de salles ouvertes.');
    const ids = await memberRows(client,room.id);
    if (ids.length >= CAPACITY) throw conflict('ROOM_FULL','La salle est complète.');
    const { rowCount } = await client.query(`SELECT 1 FROM student_blocks
      WHERE (blocker_id=$1 AND blocked_id=ANY($2::uuid[])) OR (blocked_id=$1 AND blocker_id=ANY($2::uuid[]))`,[user,ids]);
    if (rowCount) throw unavailable();
    await client.query(`INSERT INTO practice_room_members(room_id,student_id) VALUES($1,$2)
      ON CONFLICT(room_id,student_id) DO UPDATE SET left_at=NULL,joined_at=now()`,[room.id,user]);
    await settle(client,room.id,'accepted',id);
    return {roomId:room.id};
  });
}
export async function changeMembership(db, roomId, user, action, target = user) {
  return withTransaction(db,async client => {
    const room = await lockRoom(client,roomId);
    if (action !== 'leave') await requireOwner(client,room,user);
    if (action === 'close' || (action === 'leave' && user === room.owner_id)) {
      await client.query('UPDATE practice_rooms SET closed_at=now(),starter=$2 WHERE id=$1',[roomId,'']);
      await settle(client,roomId,'cancelled');
      return {};
    }
    if (target === room.owner_id) throw unavailable();
    const result = await client.query('UPDATE practice_room_members SET left_at=now() WHERE room_id=$1 AND student_id=$2 AND left_at IS NULL',[roomId,target]);
    if (!result.rowCount) throw unavailable();
    return {};
  });
}
export async function saveCopy(db,room,student,id,source) {
  if (!await roomAccess(db,room,student)) throw unavailable();
  return withTransaction(db,async client => {
    await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[student]);
    const { rows: [quota] } = await client.query('SELECT count(*)::int AS total FROM practice_personal_copies WHERE student_id=$1',[student]);
    const previous = await client.query('SELECT id FROM practice_personal_copies WHERE id=$1 AND student_id=$2',[id,student]);
    if (previous.rowCount) return {id};
    if (quota.total >= 30) throw conflict('COPY_LIMIT','Limite de copies atteinte.');
    await client.query('INSERT INTO practice_personal_copies(id,student_id,source) VALUES($1,$2,$3)',[id,student,sourceText(source)]);
    return {id};
  });
}
export async function personalCopies(db,user,id) {
  if (id) {
    const { rows: [copy] } = await db.query('SELECT id, source FROM practice_personal_copies WHERE student_id=$1 AND id=$2',[user,id]);
    if (!copy) throw unavailable();
    return copy;
  }
  const {rows} = await db.query('SELECT id, created_at FROM practice_personal_copies WHERE student_id=$1 ORDER BY created_at DESC LIMIT 30',[user]);
  return rows;
}
