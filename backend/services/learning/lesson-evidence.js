// =====================================================
// LEARNING ENGINE — lesson video evidence (Phase 2, flag LEARNING_LESSON_EVIDENCE)
// The lesson player sends the segments it actually played with the existing position save (/api/tracking/position).
// The server merges them into 100 coverage buckets, accepting at most 2.25 × the wall-clock time since the previous
// save (2× playback + tolerance), so seeking or forged jumps add nothing. Evidence = ≥ 80 % of the buckets covered AND
// ≥ 50 % of the duration in accepted seconds → one « lesson.completed » event per student and lesson (+ XP when on).
// This is plausibility-checked client telemetry, not proof of attention: no camera, focus or keystroke tracking.
// Eligible: native video lessons (type 'video' with a video_key). Never PDFs, Drive-embedded replays or quizzes.
// The « terminé » checkmark and course progress are unchanged: evidence is used for XP only.
// =====================================================
import { awardIfEnabled } from "./xp.js";
import { recordProgress } from "./achievements.js";

const BUCKETS = 100;
const MAX_SEGMENTS = 20;
const SPEED_ALLOWANCE = 2.25;
const BUDGET_SLACK_SECONDS = 5;
const FIRST_SAVE_WALL_SECONDS = 15;
const MAX_WALL_SECONDS = 600;
const MIN_DURATION = 30;
const MAX_DURATION = 43200;
export const COVERAGE_REQUIRED = 80;
export const SECONDS_REQUIRED = 0.5;

/** Validates [[start, end], …] in media seconds; returns null when malformed. */
export function readSegments(value, duration) {
  if (!Array.isArray(value) || value.length > MAX_SEGMENTS) return null;
  const segments = [];
  for (const segment of value) {
    if (!Array.isArray(segment) || segment.length !== 2) return null;
    const [start, end] = segment.map(Number);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end - start > 3600) return null;
    if (start >= duration) continue;
    segments.push([start, Math.min(end, duration)]);
  }
  return segments.sort((a, b) => a[0] - b[0]);
}

/** Keeps at most `budget` seconds of segments, in order (anything beyond is implausible and ignored). */
export function clipToBudget(segments, budget) {
  const kept = [];
  let left = Math.max(0, budget);
  for (const [start, end] of segments) {
    if (left <= 0) break;
    const length = Math.min(end - start, left);
    kept.push([start, start + length]);
    left -= length;
  }
  return kept;
}

/** Marks the buckets touched by the segments (bucket i = [i·d/100, (i+1)·d/100)). */
export function markBuckets(bits, segments, duration) {
  const out = bits.split("");
  for (const [start, end] of segments) {
    const first = Math.floor((start / duration) * BUCKETS);
    const last = Math.min(BUCKETS - 1, Math.ceil((end / duration) * BUCKETS) - 1);
    for (let index = Math.max(0, first); index <= last; index++) out[index] = "1";
  }
  return out.join("");
}

function durationFor(lesson, reported) {
  const known = Number(lesson.duration);
  if (Number.isInteger(known) && known >= MIN_DURATION && known <= MAX_DURATION) return known;
  const fromPlayer = Math.round(Number(reported));
  return Number.isFinite(fromPlayer) && fromPlayer >= MIN_DURATION && fromPlayer <= MAX_DURATION ? fromPlayer : null;
}

export function eligibleLesson(lesson) {
  return lesson?.type === "video" && typeof lesson.video_key === "string" && lesson.video_key.trim() !== "";
}

/**
 * Records played segments for an eligible lesson the student may open. Returns null when nothing applies, else
 * { coverage, accepted, completed, xp }. The coverage row is the first lock taken; XP locks the totals after it.
 * The duration is the lesson's own (admin) duration when set, else the first duration the player reported (pinned).
 */
export async function recordLessonEvidence(client, user, lesson, { segments, duration } = {}) {
  if (!eligibleLesson(lesson)) return null;
  await client.query("BEGIN");
  try {
    const { rows: [existing] } = await client.query(
      "SELECT duration_seconds, buckets::text AS buckets, accepted_seconds, completed_event_id, EXTRACT(EPOCH FROM NOW() - last_save_at) AS wall FROM lesson_watch_coverage WHERE user_id = $1 AND lesson_id = $2 FOR UPDATE",
      [user.id, lesson.id]);
    let row = existing;
    if (!row) {
      const pinned = durationFor(lesson, duration);
      if (!pinned) { await client.query("ROLLBACK"); return null; }
      await client.query(
        `INSERT INTO lesson_watch_coverage (user_id, lesson_id, duration_seconds) VALUES ($1, $2, $3) ON CONFLICT (user_id, lesson_id) DO NOTHING`,
        [user.id, lesson.id, pinned]);
      ({ rows: [row] } = await client.query(
        "SELECT duration_seconds, buckets::text AS buckets, accepted_seconds, completed_event_id, NULL::numeric AS wall FROM lesson_watch_coverage WHERE user_id = $1 AND lesson_id = $2 FOR UPDATE",
        [user.id, lesson.id]));
    }
    const total = row.duration_seconds;
    const parsed = readSegments(segments ?? [], total);
    if (parsed === null) { await client.query("ROLLBACK"); return { invalid: true }; }
    const wall = row.wall === null ? FIRST_SAVE_WALL_SECONDS : Math.min(MAX_WALL_SECONDS, Math.max(0, Number(row.wall)));
    const accepted = clipToBudget(parsed, SPEED_ALLOWANCE * wall + BUDGET_SLACK_SECONDS);
    const acceptedSeconds = Math.floor(accepted.reduce((sum, [start, end]) => sum + (end - start), 0));
    const buckets = markBuckets(row.buckets, accepted, total);
    const seconds = Math.min(total, row.accepted_seconds + acceptedSeconds);
    await client.query(
      "UPDATE lesson_watch_coverage SET buckets = $3::bit(100), accepted_seconds = $4, last_save_at = NOW() WHERE user_id = $1 AND lesson_id = $2",
      [user.id, lesson.id, buckets, seconds]);
    const covered = buckets.split("").filter(bit => bit === "1").length;
    let completed = Boolean(row.completed_event_id), xp = null;
    if (!completed && covered >= COVERAGE_REQUIRED && seconds >= SECONDS_REQUIRED * total) {
      const metadata = { duration: total, coverage: covered, acceptedSeconds: seconds, preview: Boolean(lesson.is_preview) };
      const { rows: [event] } = await client.query(
        `INSERT INTO learning_events (user_id, event_type, source_type, source_id, dedupe_key, verification, metadata)
         VALUES ($1, 'lesson.completed', 'lesson', $2, $3, 'browser', $4) ON CONFLICT (user_id, dedupe_key) DO NOTHING RETURNING id`,
        [user.id, lesson.id, `lesson.completed:${lesson.id}`, JSON.stringify(metadata)]);
      if (event) {
        await client.query("UPDATE lesson_watch_coverage SET completed_event_id = $3 WHERE user_id = $1 AND lesson_id = $2", [user.id, lesson.id, event.id]);
        xp = await awardIfEnabled(client, user, { eventId: event.id, eventType: "lesson.completed", metadata });
        await recordProgress(client, user); // Phase 3D: a completed verified lesson is a learning day
      }
      completed = true;
    }
    await client.query("COMMIT");
    return { coverage: covered, accepted: acceptedSeconds, completed, ...(xp ? { xp } : {}) };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}
