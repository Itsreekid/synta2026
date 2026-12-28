// =====================================================
// END OF OFFER — reminders, and the renewal pop-up data
// Monthly offers: « soon » (3 days before), « ended » (the 5 extra days start) and « last_day », each as one
// notification and one e-mail. Everything stops once the student renews or while a receipt waits for the admin.
// The 5 extra days themselves are an access rule: renewalGrace() in utils/offerAccess.js.
// =====================================================
import { buildOfferRenewalEmail, sendEmail } from "./email.js";
import { timedSalesEnabled } from "./timed-offers.js";
import { matchesOfferTarget, permanentCourseAccess, renewalGrace, RENEWAL_GRACE_DAYS } from "../utils/offerAccess.js";

const DAY = 86400000;
let sender = null;
/** Tests only: replaces Resend and lifts the production guard. */
export function setRenewalEmailSender(send) { sender = send; }

const PENDING_RECEIPT = `EXISTS (SELECT 1 FROM offer_receipt_requests r JOIN transactions t ON t.id=r.transaction_id
  WHERE r.offer_id=g.offer_id AND t.user_id=g.user_id AND t.status='pending')`;

// Monthly accesses that end within 3 days or ended less than 5 days ago, that the student can renew, and whose courses
// are not all open to them another way (an annual offer bought since, for example).
async function renewalsDue(db, userId = null) {
  if (!timedSalesEnabled()) return [];
  const { rows } = await db.query(
    `SELECT g.id, g.user_id, g.offer_id, g.expires_at, o.title, o.fixed_price::text AS price, o.target_classes, o.target_branches,
       u.name, u.email, u.email_verified, u.class, u.branch, u.faculty_program_code,
       g.expires_at + INTERVAL '${RENEWAL_GRACE_DAYS} days' AS closes_at, ${PENDING_RECEIPT} AS receipt_pending,
       CASE WHEN g.expires_at > NOW() THEN 'soon'
            WHEN g.expires_at + INTERVAL '${RENEWAL_GRACE_DAYS - 1} days' <= NOW() THEN 'last_day' ELSE 'ended' END AS stage
     FROM offer_access_grants g JOIN offers o ON o.id=g.offer_id JOIN users u ON u.id=g.user_id
     WHERE ($1::uuid IS NULL OR g.user_id=$1) AND g.revoked_at IS NULL AND g.starts_at<=NOW() AND g.access_mode='monthly'
       AND (g.expires_at BETWEEN NOW() AND NOW()+INTERVAL '72 hours' OR ${renewalGrace("g")})
       AND o.access_mode='monthly' AND o.is_active
       AND (o.valid_from IS NULL OR o.valid_from<=NOW()) AND (o.valid_until IS NULL OR o.valid_until>NOW())
       AND u.role='user' AND to_jsonb(u)->>'deactivated_at' IS NULL
       AND NOT EXISTS (SELECT 1 FROM offer_access_grants later WHERE later.user_id=g.user_id AND later.offer_id=g.offer_id
         AND later.starts_at>g.starts_at)
       AND EXISTS (SELECT 1 FROM offer_courses oc WHERE oc.offer_id=g.offer_id
         AND NOT EXISTS (SELECT 1 FROM offer_access_grants og JOIN offer_access_grant_courses ogc ON ogc.grant_id=og.id
           JOIN offer_courses ooc ON ooc.offer_id=og.offer_id AND ooc.course_id=ogc.course_id
           WHERE og.user_id=g.user_id AND og.offer_id<>g.offer_id AND ogc.course_id=oc.course_id
             AND og.revoked_at IS NULL AND og.starts_at<=NOW() AND og.expires_at>NOW())
         AND NOT EXISTS (SELECT 1 FROM enrollments e WHERE e.user_id=g.user_id AND e.course_id=oc.course_id
           AND ${permanentCourseAccess("e")}))
     ORDER BY g.expires_at, g.id`, [userId]);
  return rows.filter(row => matchesOfferTarget(row, row));
}

const day = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Tunis", weekday: "long", day: "numeric", month: "long" });
// Access closes at midnight: the last included day is the one before.
const lastDay = end => day.format(new Date(new Date(end).getTime() - 1));
const renewPath = offerId => "/app/offers?offer=" + offerId + "&renew=1";

function notificationText(item) {
  const title = "« " + item.title + " »";
  if (item.stage === "soon") return [`Ton offre ${title} se termine bientôt`,
    `Dernier jour : ${lastDay(item.expires_at)}. Renouvelle-la pour garder tes cours et tes lives.`];
  if (item.stage === "ended") return [`Ton offre ${title} est terminée`,
    `Tes cours et tes lives restent ouverts jusqu’au ${lastDay(item.closes_at)} inclus, le temps de renouveler.`];
  return [`Dernier jour pour renouveler ${title}`,
    "Tes cours et tes lives se ferment ce soir à minuit. Ta progression reste sauvegardée."];
}

async function remind(db, item) {
  const [title, message] = notificationText(item);
  await db.query(
    `WITH claimed AS (INSERT INTO offer_renewal_reminders(grant_id,stage) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING grant_id)
     INSERT INTO notifications(user_id,title,message,type,link,offer_access_grant_id)
     SELECT $3,$4,$5,'info',$6,CASE WHEN $2='soon' THEN grant_id END FROM claimed
     ON CONFLICT(offer_access_grant_id) WHERE offer_access_grant_id IS NOT NULL DO NOTHING`,
    [item.id, item.stage, item.user_id, title, message, renewPath(item.offer_id)]);
  if (!item.email_verified || (!sender && process.env.NODE_ENV !== "production")) return;
  // Marked before sending, so two running servers cannot both send it. A failure is retried for two hours.
  const claim = await db.query(
    `UPDATE offer_renewal_reminders SET emailed_at=NOW()
     WHERE grant_id=$1 AND stage=$2 AND emailed_at IS NULL AND created_at>NOW()-INTERVAL '2 hours'`, [item.id, item.stage]);
  if (!claim.rowCount) return;
  try {
    await (sender || sendEmail)({ to: item.email, ...buildOfferRenewalEmail({ stage: item.stage, name: item.name, title: item.title,
      price: item.price, endsAt: item.expires_at, closesAt: item.closes_at, path: renewPath(item.offer_id) }) },
    "offer-renewal/" + item.id + "/" + item.stage);
    if (!sender) await new Promise(resolve => setTimeout(resolve, 600)); // Resend accepts two requests per second
  } catch (error) {
    await db.query("UPDATE offer_renewal_reminders SET emailed_at=NULL WHERE grant_id=$1 AND stage=$2", [item.id, item.stage]);
    console.error("Offer renewal e-mail failed:", error.code ?? error.name);
  }
}

const tunisHour = () => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Tunis", hour: "2-digit", hourCycle: "h23" }).format(new Date()));

/** @param daytimeOnly offers end at midnight: the server sends reminders between 9:00 and 21:00 only. */
export async function sendOfferExpiryReminders(db, { daytimeOnly = false } = {}) {
  if (daytimeOnly && (tunisHour() < 9 || tunisHour() >= 21)) return;
  for (const item of await renewalsDue(db)) if (!item.receipt_pending) await remind(db, item);
  // Annual offers, and monthly offers that are no longer sold: one notification before the end.
  await db.query(`INSERT INTO notifications(user_id,title,message,type,link,offer_access_grant_id)
    SELECT g.user_id,'Ton accès à « '||o.title||' » expire bientôt',
      'Ton accès se termine le '||to_char(g.expires_at AT TIME ZONE 'Africa/Tunis','DD/MM/YYYY à HH24:MI')||
      '. Ta progression est sauvegardée. Consulte les offres disponibles pour continuer à étudier.',
      'info','/app/offers',g.id
    FROM offer_access_grants g JOIN offers o ON o.id=g.offer_id
    WHERE g.revoked_at IS NULL AND g.starts_at<=NOW() AND g.expires_at>NOW()
      AND g.expires_at<=NOW()+INTERVAL '72 hours' AND NOT ${PENDING_RECEIPT}
      AND NOT EXISTS (SELECT 1 FROM offer_access_grants queued WHERE queued.user_id=g.user_id
        AND queued.offer_id=g.offer_id AND queued.revoked_at IS NULL AND queued.starts_at=g.expires_at)
    ON CONFLICT(offer_access_grant_id) WHERE offer_access_grant_id IS NOT NULL DO NOTHING`);
}

/** Pop-up of the student's home page: the offer in its 5 extra days that closes first, or null. */
export async function renewalPopup(db, userId) {
  const item = (await renewalsDue(db, userId)).find(row => row.stage !== "soon");
  if (!item) return null;
  return { title: item.title, price: item.price, receiptPending: item.receipt_pending, link: renewPath(item.offer_id),
    daysLeft: Math.max(1, Math.ceil((new Date(item.closes_at).getTime() - Date.now()) / DAY)), totalDays: RENEWAL_GRACE_DAYS,
    lastDay: lastDay(item.closes_at) };
}
