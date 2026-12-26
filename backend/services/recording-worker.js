import pool from "../config/db.js";
import { createRecordingWorker } from "./zoom-recordings.js";
import { openZoomRecordingDownload, getZoomOccurrenceRecordings, trashZoomRecordingFile, zoomCanTrashRecordings } from "../utils/zoomClient.js";
import { planZoomCleanup, runZoomCleanup, trashPublishedFiles } from './zoom-published-trash.js';
import { recordingImportsEnabled } from './live-features.js';
import {
  abortR2MultipartUpload, completeR2MultipartUpload, createR2MultipartUpload,
  deleteFromR2, readR2ObjectMetadata, uploadR2Part,
} from "../utils/r2Utils.js";

export const recordingStorage = {
  createMultipart: createR2MultipartUpload,
  uploadPart: uploadR2Part,
  completeMultipart: completeR2MultipartUpload,
  abortMultipart: abortR2MultipartUpload,
  head: readR2ObjectMetadata,
  delete: deleteFromR2,
};

export const recordingWorker = createRecordingWorker(pool, {
  zoom: { download: openZoomRecordingDownload, recordings: getZoomOccurrenceRecordings },
  storage: recordingStorage,
}, { enabled: recordingImportsEnabled });

const cleanupDeps = { recordings: getZoomOccurrenceRecordings, trash: trashZoomRecordingFile, storage: recordingStorage };
const cleanupEnabled = () => recordingImportsEnabled() && process.env.ZOOM_TRASH_AFTER_PUBLISH_ENABLED === 'true';

recordingWorker.afterPublication = async (client, sessionId, uuid, chosen) => {
  if (!cleanupEnabled()) return;
  return trashPublishedFiles(client, sessionId, uuid, chosen, cleanupDeps);
};

// « Nettoyer Zoom » on one published session: list first, then move the confirmed files.
recordingWorker.zoomCleanup = {
  enabled: cleanupEnabled,
  permitted: zoomCanTrashRecordings,
  preview: (db, sessionId, uuid) => planZoomCleanup(db, sessionId, uuid, cleanupDeps),
  run: (client, sessionId, uuid, fileIds) => runZoomCleanup(client, sessionId, uuid, cleanupDeps, fileIds),
};
