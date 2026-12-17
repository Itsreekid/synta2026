import { recordingLog } from './recording-jobs.js';

// Called only AFTER publication commits. Never enumerate old sessions or retry
// a destructive request on startup. A missing proof keeps the source on Zoom.
export async function trashPublishedFiles(client, sessionId, uuid, chosen, { recordings, trash, storage }) {
  const result = { moved: 0, selected: chosen.length };
  let source;
  try {
    source = await recordings(uuid);
    if (source.uuid !== uuid || !Array.isArray(source.recording_files)) throw new Error('Occurrence mismatch');
  } catch (error) {
    recordingLog('zoom_trash_lookup_failed', { sessionId, status: error.status });
    return result;
  }
  for (const part of chosen) {
    try {
      await client.query('BEGIN');
      // Serialize with replacement and deletion while checking the live pointer,
      // exact completed upload attempt and occurrence binding again.
      const { rows: [row] } = await client.query(`
        SELECT r.zoom_file_id, r.file_size, r.recording_start
        FROM live_sessions s
        JOIN zoom_recording_imports r ON r.live_session_id=s.id AND r.zoom_meeting_id=s.zoom_meeting_id
        JOIN zoom_recording_occurrences o ON o.occurrence_uuid=r.zoom_meeting_uuid AND o.live_session_id=s.id
        JOIN zoom_recording_transfers t ON t.import_id=r.id AND t.object_key=r.object_key
        WHERE s.id=$1 AND s.status <> 'cancelled' AND s.replay_url=$2
          AND r.id=$3 AND r.object_key=$4 AND r.zoom_meeting_uuid=$5 AND r.zoom_meeting_id=$6
          AND r.status='published' AND r.delete_requested_at IS NULL AND o.resolution <> 'legacy_conflict'
          AND t.completed_at IS NOT NULL AND t.multipart_upload_id IS NULL
          AND t.expected_size=r.file_size AND r.bytes_transferred=r.file_size AND r.file_size>0
        FOR UPDATE OF s,r,o NOWAIT`,
      [sessionId, chosen[0].object_key, part.id, part.object_key, uuid, String(source.id)]);
      if (!row) throw new Error('Publication or transfer not confirmed');
      const matches = source.recording_files.filter(file => file.id === row.zoom_file_id);
      const file = matches[0];
      const size = Number(row.file_size);
      if (matches.length !== 1 || file.status !== 'completed' || file.file_type !== 'MP4'
          || !Number.isSafeInteger(size) || Number(file.file_size) !== size
          || Date.parse(file.recording_start) !== new Date(row.recording_start).getTime()
          || Number((await storage.head(part.object_key))?.ContentLength) !== size) {
        throw new Error('File verification failed');
      }
      await trash(uuid, row.zoom_file_id);
      result.moved++;
      recordingLog('zoom_file_trashed', { sessionId, importId: part.id });
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      recordingLog('zoom_trash_unconfirmed', { sessionId, importId: part.id, status: error.status });
    }
  }
  return result;
}
