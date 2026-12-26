import { recordingLog } from './recording-jobs.js';

// Moves the Zoom files of ONE published session to the Zoom trash. Runs only after an admin publishes or
// confirms the « Nettoyer Zoom » list: no scan of old sessions, no retry on startup.
// Rule: a file may leave Zoom only when its part has a verified copy on Synta. Missing proof keeps it on Zoom.

// Verified copies of an occurrence, only while the session's live replay is itself a Zoom recording of that session.
const verifiedCopies = `
  SELECT r.id, r.zoom_file_id, r.file_size, r.recording_start, r.object_key
  FROM live_sessions s
  JOIN zoom_recording_imports r ON r.live_session_id=s.id AND r.zoom_meeting_id=s.zoom_meeting_id
  JOIN zoom_recording_occurrences o ON o.occurrence_uuid=r.zoom_meeting_uuid AND o.live_session_id=s.id
  WHERE s.id=$1 AND s.status <> 'cancelled' AND o.resolution <> 'legacy_conflict'
    AND r.zoom_meeting_uuid=$2 AND r.zoom_meeting_id=$3
    AND r.status IN ('published','needs_review') AND r.delete_requested_at IS NULL
    AND r.file_size>0 AND r.bytes_transferred=r.file_size
    AND EXISTS (SELECT 1 FROM zoom_recording_transfers t WHERE t.import_id=r.id AND t.object_key=r.object_key
      AND t.completed_at IS NOT NULL AND t.multipart_upload_id IS NULL AND t.expected_size=r.file_size)
    AND EXISTS (SELECT 1 FROM zoom_recording_imports p WHERE p.live_session_id=s.id
      AND p.status='published' AND p.object_key=s.replay_url)`;

const isStored = async (storage, copy) =>
  Number((await storage.head(copy.object_key))?.ContentLength) === Number(copy.file_size);

// Read-only. Lists every Zoom file of the occurrence with `move` or the `reason` it stays:
// not_saved (no verified copy on Synta), processing (Zoom is not finished), no_id (Zoom cannot delete it alone).
export async function planZoomCleanup(db, sessionId, uuid, { recordings, storage }) {
  const source = await recordings(uuid);
  if (source.uuid !== uuid || !Array.isArray(source.recording_files)) throw new Error('Occurrence mismatch');
  const meetingId = String(source.id);
  const { rows } = await db.query(verifiedCopies, [sessionId, uuid, meetingId]);
  const copies = [];
  for (const row of rows) if (await isStored(storage, row)) copies.push(row);
  const { rows: imported } = await db.query('SELECT zoom_file_id FROM zoom_recording_imports WHERE zoom_meeting_uuid=$1', [uuid]);
  const importedIds = new Set(imported.map(row => row.zoom_file_id));
  const startOf = value => new Date(value).getTime();
  const samePart = file => copies.find(copy => startOf(copy.recording_start) === Date.parse(file.recording_start));

  const files = source.recording_files.map(file => {
    const id = file.id ? String(file.id) : null;
    const type = String(file.file_type || '').toUpperCase();
    const entry = { id, type, start: file.recording_start || null, size: Number(file.file_size) || null,
      saved: false, move: false, reason: null, copyId: null };
    let copy;
    if (!id) entry.reason = 'no_id';
    else if (file.status ? file.status !== 'completed' : type === 'MP4') entry.reason = 'processing';
    else if (type === 'MP4' && importedIds.has(id)) {
      // This exact video was imported: only its own copy counts, with the same start and size.
      copy = copies.find(row => row.zoom_file_id === id && Number(row.file_size) === Number(file.file_size)
        && startOf(row.recording_start) === Date.parse(file.recording_start));
      entry.saved = Boolean(copy);
      if (!copy) entry.reason = 'not_saved';
    } else {
      // Another view, the audio, chat or subtitles of a part whose video is saved.
      copy = samePart(file);
      if (!copy) entry.reason = 'not_saved';
    }
    if (copy) { entry.move = true; entry.copyId = copy.id; }
    return entry;
  });
  // Chat or subtitles may start at another time than the video. They can go once no video has to stay.
  if (copies.length && !files.some(file => file.type === 'MP4' && !file.move)) {
    for (const file of files) {
      if (file.reason !== 'not_saved') continue;
      Object.assign(file, { move: true, reason: null, copyId: copies[0].id });
    }
  }
  return { meetingId, files };
}

// `onlyIds` limits the move to the files the admin saw and confirmed.
export async function runZoomCleanup(client, sessionId, uuid, { recordings, trash, storage }, onlyIds) {
  const { meetingId, files } = await planZoomCleanup(client, sessionId, uuid, { recordings, storage });
  const targets = files.filter(file => file.move && (!onlyIds || onlyIds.includes(file.id)));
  const result = { moved: 0, selected: targets.length, kept: files.length - targets.length };
  for (const file of targets) {
    try {
      await client.query('BEGIN');
      // Short lock per file: check the copy and the live replay again, serialized with replacement and deletion.
      const { rows: [copy] } = await client.query(verifiedCopies + ' AND r.id=$4 FOR UPDATE OF s,r,o NOWAIT',
        [sessionId, uuid, meetingId, file.copyId]);
      if (!copy || !await isStored(storage, copy)) throw Object.assign(new Error('Copy not confirmed'), { reason: 'copy' });
      await trash(uuid, file.id);
      result.moved++;
      recordingLog('zoom_file_trashed', { sessionId, importId: file.copyId, type: file.type });
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      recordingLog('zoom_trash_unconfirmed', { sessionId, importId: file.copyId, type: file.type, status: error.status, zoomCode: error.zoomCode });
      const reason = error.reason || (error.status === 429 ? 'rate_limit' : 'other');
      result.problem ??= { reason, ...(error.zoomCode ? { code: error.zoomCode } : {}) };
      // Zoom asked to slow down, or refuses every file: the rest stays for a later click.
      if (reason === 'rate_limit' || reason === 'permissions') break;
    }
  }
  return result;
}

// After publication: a Zoom failure is reported but never undoes the publication.
export async function trashPublishedFiles(client, sessionId, uuid, chosen, deps) {
  try {
    return await runZoomCleanup(client, sessionId, uuid, deps);
  } catch (error) {
    recordingLog('zoom_trash_lookup_failed', { sessionId, status: error.status });
    // 404: Zoom no longer has any recording for this occurrence.
    return { moved: 0, selected: error.status === 404 ? 0 : chosen.length, kept: 0 };
  }
}

// Every Zoom room opened for the session, not only the published one: a room opened by mistake leaves a short recording too.
export async function trashSessionFiles(client, sessionId, uuid, chosen, deps) {
  const total = await trashPublishedFiles(client, sessionId, uuid, chosen, deps);
  const { rows } = await client.query(
    'SELECT DISTINCT zoom_meeting_uuid AS uuid FROM zoom_recording_imports WHERE live_session_id=$1 AND zoom_meeting_uuid<>$2', [sessionId, uuid]);
  for (const other of rows) {
    if (['rate_limit', 'permissions'].includes(total.problem?.reason)) break;
    const result = await trashPublishedFiles(client, sessionId, other.uuid, [], deps);
    for (const key of ['moved', 'selected', 'kept']) total[key] += result[key];
    if (result.problem) total.problem ??= result.problem;
  }
  return total;
}
