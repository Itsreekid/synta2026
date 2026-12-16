import { createHash, randomUUID } from 'node:crypto';
import { recordAdminAction } from '../audit-log.js';
import { UUID, badRequest, conflict, inTransaction } from './common.js';
import { releasesReady } from './practice.js';
import { publishActivity } from './studio.js';

const modes = ['immediate', 'date', 'progressive'];
const audit = (db, adminId, action, subjectId, metadata) => recordAdminAction(db, {
  adminId, action: 'learning.release.' + action, subjectType: 'learning_release', subjectId, metadata
});

export async function withReleaseStatus(db, page) {
  if (!page.activities.length || !await releasesReady(db)) return page;
  const { rows } = await db.query(`SELECT activity_id, class, branch, state, release_at,
      state='scheduled' AND release_at<=statement_timestamp() AS visible
    FROM learning_releases WHERE activity_id=ANY($1::uuid[]) ORDER BY release_at`,
  [page.activities.map(a=>a.id)]);
  for (const activity of page.activities) activity.releases = rows.filter(r=>r.activity_id===activity.id);
  return page;
}

export function releaseDates(body, count, now) {
  if (!modes.includes(body.mode)) throw badRequest('Mode de publication invalide.');
  if (body.mode === 'immediate') return Array(count).fill(now.toISOString());
  const progressive = body.mode === 'progressive';
  const quantity = progressive ? body.quantity : count;
  const days = progressive ? body.days : [0,1,2,3,4,5,6];
  if (!Array.isArray(days) || !days.length || !days.every(d => Number.isInteger(d) && d >= 0 && d <= 6)
      || !Number.isInteger(quantity) || quantity < 1 || quantity > 500) throw badRequest('Vérifie les jours et le nombre par jour.');
  // Tunis wall-clock calendar. Convert each local timestamp to an instant in PostgreSQL.
  if (typeof body.start !== 'string' || !/^20\d\d-\d\d-\d\dT\d\d:\d\d$/.test(body.start)) throw badRequest('Date et heure obligatoires.');
  const cursor = new Date(body.start + ':00Z');
  if (!Number.isFinite(+cursor) || cursor.toISOString().slice(0,16) !== body.start) throw badRequest('Date invalide.');
  const dates = [];
  while (dates.length < count) {
    if (days.includes(cursor.getUTCDay())) {
      for (let i=0; i<quantity && dates.length<count; i++) dates.push(cursor.toISOString().slice(0,16));
    }
    cursor.setUTCDate(cursor.getUTCDate()+1);
  }
  return dates;
}

export async function calendar(db) {
  if (!await releasesReady(db)) return { enabled:false };
  const { rows } = await db.query(`SELECT r.batch_id, r.class, r.branch, p.title, c.label, r.mode, r.state,
      min(r.release_at) AS first, max(r.release_at) AS last, count(*)::int AS count,
      array_agg(a.title ORDER BY r.release_at, a.title) AS titles
    FROM learning_releases r JOIN learning_programmes p ON p.id=r.programme_id
    JOIN learning_activities a ON a.id=r.activity_id
    LEFT JOIN learning_competencies c ON c.id=r.competency_id
    WHERE r.state='paused' OR (r.state='scheduled' AND r.release_at>statement_timestamp())
    GROUP BY r.batch_id,r.class,r.branch,p.title,c.label,r.mode,r.state ORDER BY first`);
  const chapters = await db.query(`SELECT DISTINCT ap.programme_id, ac.competency_id
    FROM learning_activity_programmes ap JOIN learning_activity_competencies ac USING(activity_id)`);
  return { enabled:true, batches:rows, chapters:chapters.rows };
}

export async function plan(db, adminId, body) {
  if (!await releasesReady(db)) throw conflict('La planification n’est pas activée.');
  const { programmeId, competencyId = null, ids = [], branch = '' } = body;
  if (!UUID.test(programmeId) || typeof body.class !== 'string' || typeof branch !== 'string'
      || !Array.isArray(ids) || ids.length > 500 || !ids.every(id => UUID.test(id))
      || (competencyId === null ? !ids.length : (!UUID.test(competencyId) || ids.length))) {
    throw badRequest('Choisis un programme et un chapitre ou une sélection de 1 à 500 exercices.');
  }
  return inTransaction(db, async client => {
    const target = await client.query(`SELECT 1 FROM learning_programme_audiences pa
      JOIN learning_programmes p ON p.id=pa.programme_id
      WHERE p.id=$1 AND p.kind='academic' AND p.status='published' AND pa.class=$2 AND coalesce(pa.branch,'')=$3
      FOR SHARE OF p,pa`, [programmeId, body.class, branch]);
    if (!target.rowCount) throw badRequest('Cette classe ne correspond pas au programme publié.');
    // Lock in a common order before deciding which drafts or class-specific releases remain eligible.
    const { rows } = await client.query(`SELECT a.id,a.title,a.status,a.updated_at,a.difficulty,ap.sort_order
      FROM learning_activities a JOIN learning_activity_programmes ap ON ap.activity_id=a.id
      WHERE ap.programme_id=$1 AND a.status <> 'archived'
        AND ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM learning_activity_competencies ac
          WHERE ac.activity_id=a.id AND ac.competency_id=$4))
        AND ($4 IS NOT NULL OR a.id=ANY($5::uuid[]))
        AND (a.audience_type='general' OR EXISTS (SELECT 1 FROM learning_activity_audiences aa
          WHERE aa.activity_id=a.id AND aa.class=$2 AND ($3='' OR aa.branch IS NULL OR aa.branch=$3)))
      ORDER BY a.id FOR UPDATE OF a`, [programmeId,body.class,branch,competencyId,ids]);
    const existing = await client.query(`SELECT DISTINCT activity_id,
      (programme_id=$2 AND class=$3 AND branch=$4 AND state<>'cancelled') AS assigned
      FROM learning_releases WHERE activity_id=ANY($1::uuid[])`,[rows.map(a=>a.id),programmeId,body.class,branch]);
    const managed = new Set(existing.rows.map(r=>r.activity_id));
    const assigned = new Set(existing.rows.filter(r=>r.assigned).map(r=>r.activity_id));
    const items = rows.filter(a => !assigned.has(a.id) && (a.status==='draft' || managed.has(a.id)));
    if (!items.length || items.length>500 || (ids.length && items.length!==ids.length))
      throw conflict('Vérifie la sélection. Seuls les brouillons ou exercices planifiés pour une autre classe sont disponibles. Maximum 500.');
    items.sort((a,b) => (body.order==='difficulty' ? a.difficulty-b.difficulty : 0)
      || a.sort_order-b.sort_order || a.difficulty-b.difficulty || a.title.localeCompare(b.title,'fr') || a.id.localeCompare(b.id));
    const now = (await client.query('SELECT clock_timestamp() AS t')).rows[0].t;
    let dates = releaseDates(body,items.length,now);
    if (body.mode!=='immediate') {
      const times = await client.query("SELECT d AT TIME ZONE 'Africa/Tunis' AS t FROM unnest($1::timestamp[]) WITH ORDINALITY AS x(d,i) ORDER BY i",[dates]);
      dates = times.rows.map(r=>r.t.toISOString());
      if (new Date(dates[0])<=now) throw badRequest('Choisis une date future ou la publication immédiate.');
    }
    const preview = items.map((a,i)=>({ id:a.id,title:a.title,at:dates[i] }));
    const fingerprint = createHash('sha256').update(JSON.stringify([programmeId,body.class,branch,competencyId,body.mode,items,
      body.mode==='immediate' ? null : dates])).digest('hex');
    if (!body.confirm) return { preview, fingerprint, skipped:rows.length-items.length };
    if (body.confirm!==fingerprint) throw conflict('Le contenu a changé. Actualise l’aperçu.');
    const batch = randomUUID();
    for (const a of items) if (a.status==='draft') await publishActivity(client,adminId,a.id);
    const result = await client.query(`INSERT INTO learning_releases(activity_id,programme_id,class,branch,competency_id,batch_id,release_at,mode,created_by)
      SELECT x.id,$1,$2,$3,$4,$5,x.at,$6,$7 FROM unnest($8::uuid[],$9::timestamptz[]) AS x(id,at)
      ON CONFLICT(activity_id,programme_id,class,branch) DO UPDATE SET batch_id=excluded.batch_id,
        state='scheduled',release_at=excluded.release_at,mode=excluded.mode,created_by=excluded.created_by,competency_id=excluded.competency_id
      WHERE learning_releases.state='cancelled'`,[programmeId,body.class,branch,competencyId,batch,body.mode,adminId,items.map(a=>a.id),dates]);
    if (result.rowCount!==items.length) throw conflict('Cette sélection est déjà planifiée.');
    await audit(client,adminId,'create',batch,{ programmeId,mode:body.mode,count:items.length,first:dates[0],last:dates.at(-1) });
    return { batch, count:items.length };
  });
}

export async function changeBatch(db, adminId, batch, { action, days }) {
  if (!await releasesReady(db)) throw conflict('La planification n’est pas activée.');
  if (!UUID.test(batch) || !['pause','resume','shift','cancel'].includes(action)) throw badRequest('Action invalide.');
  if (action==='shift' && (!Number.isInteger(days) || !days || Math.abs(days)>3650)) throw badRequest('Décalage invalide.');
  return inTransaction(db,async client=>{
    const result=await client.query(`UPDATE learning_releases SET
      state=CASE $2 WHEN 'cancel' THEN 'cancelled' WHEN 'pause' THEN 'paused' WHEN 'resume' THEN 'scheduled' ELSE state END,
      release_at=release_at + $3::int * interval '24 hours'
      WHERE batch_id=$1 AND (state='paused' OR (state='scheduled' AND release_at>statement_timestamp()))
        AND ($2 <> 'pause' OR state='scheduled') AND ($2 <> 'resume' OR state='paused')
      RETURNING release_at, state, clock_timestamp() AS t`,[batch,action,action==='shift'?days:0]);
    if (!result.rowCount) throw conflict('Cette planification a changé. Actualise le calendrier.');
    if (result.rows.some(r=>r.state==='scheduled' && r.release_at<=r.t))
      throw conflict('Décale les dates dans le futur avant de reprendre.');
    await audit(client,adminId,action,batch,{count:result.rowCount,days:action==='shift'?days:0});
    return {count:result.rowCount};
  });
}
