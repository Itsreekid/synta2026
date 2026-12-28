import { randomUUID } from "node:crypto";
import { recordAdminAction } from "./audit-log.js";
import { matchesOfferTarget, offerEntitlement } from "../utils/offerAccess.js";
import { student, offer, windowFor, termsHash, timedSalesEnabled, charge, writeGrant, readQuote, fail, UUID } from "./timed-offers.js";
import { calculate, applyUpgrade, upgradesEnabled } from "./offer-upgrades.js";

export async function completeLegacyPurchase(client, userId, offer, offerId = offer.id) {
    const payment = await client.query(
      `INSERT INTO payments (user_id, offer_id, amount, status)
       VALUES ($1, $2, $3, 'wallet_completed') RETURNING id`, [userId, offerId, offer.fixed_price]
    );
    const debit = await client.query(
      "UPDATE users SET balance = balance - $1 WHERE id = $2 AND balance >= $1 RETURNING balance", [offer.fixed_price, userId]
    );
    await client.query(
      `INSERT INTO transactions (user_id, amount, type, status, transaction_code, description)
       VALUES ($1, $2, 'purchase', 'completed', $3, $4)`,
      [userId, offer.fixed_price, `wallet-offer:${payment.rows[0].id}`, `Offer purchase: ${offer.title}`]
    );

    await client.query(
      `INSERT INTO enrollments (user_id, course_id, amount_paid, offer_id)
       SELECT $1, course_id, 0, $3 FROM unnest($2::uuid[]) AS courses(course_id)
       ON CONFLICT (user_id, course_id) DO UPDATE
       SET expires_at = NULL, timed_access_only = false, offer_id = EXCLUDED.offer_id
       WHERE enrollments.expires_at <= NOW()`, [userId, offer.course_ids, offerId]
    );
    return debit;
}

const cents = value => Math.round(Number(value) * 100);
const CHANGED = "Conditions ou solde modifiés. Vérifiez la demande avant de réessayer.";
// `reason` is written for the admin and shown only when a receipt is approved.
const changed = reason => { throw Object.assign(new Error(CHANGED), { status: 409, reason }); };
const PROFILE = "La classe ou la section de l’étudiant ne correspond plus à cette offre.";
const priceReason = (before, now) => `Le prix à payer était de ${Number(before).toFixed(2)} DT lors de la demande, il est maintenant de ${Number(now).toFixed(2)} DT.`;

// Same price, but other courses or another access period: the admin sees the current content and may accept exactly that
// version (`saved.accepted`). Never offered for a price change, nor for tranche offers (their remaining debt could change).
async function acceptContent(db, saved, selected, courses) {
  const version = termsHash({ ...selected, courses });
  if (saved && saved.accepted === version) { saved.contentAccepted = true; return; }
  const reason = "Les cours, la durée d’accès ou la date de fin de l’offre ont changé depuis la demande.";
  if (!saved) changed(reason);
  const { rows } = await db.query("SELECT title FROM courses WHERE id=ANY($1::uuid[]) ORDER BY title", [courses]);
  throw Object.assign(new Error(CHANGED), { status: 409, reason, offerChange: { version, due: saved.due,
    courses: rows.map(row => row.title), access_mode: selected.access_mode, cutoff: selected.access_mode === "academic_year" ? selected.access_cutoff_date : null } });
}

// A short-lived signed quote authorizes submission only. Approval checks the saved
// terms against the current catalog and ownership under the same student lock.
// On approval, `saved` holds what was agreed: { due, day } (day the receipt was sent, in Tunis).
async function resolveCheckout(db, userId, id, terms, saved = null) {
  const samePrice = now => { if (saved && cents(saved.due) !== cents(now)) changed(priceReason(saved.due, now)); };
  const user = await student(db, userId);
  if (terms.kind === "offer-upgrade") {
    if (!upgradesEnabled()) changed("Le paiement par tranches est désactivé.");
    // The schedule starts on the day of the request: without it, a receipt approved another day never matches.
    const data = await calculate(db, user, id, terms.sourceId, terms.count, null, saved?.day);
    samePrice(data.details.dueNow);
    if (data.fingerprint !== terms.fingerprint) changed("Le prix, les tranches, les cours ou la date de fin de l’offre ont changé depuis la demande.");
    if (cents(data.details.sourceDebt) && !terms.acceptDebt) changed("L’étudiant n’a pas accepté le reste à payer de son ancienne offre.");
    return { user, selected: data.selected, due: data.details.dueNow, data };
  }
  if (terms.kind === "timed") {
    if (!timedSalesEnabled()) changed("Les achats à durée limitée sont désactivés.");
    const selected = await offer(db, id);
    if (!matchesOfferTarget(selected, user)) changed(PROFILE);
    samePrice(selected.fixed_price);
    if (termsHash(selected) !== terms.hash) await acceptContent(db, saved, selected, selected.courses);
    const period = await windowFor(db, userId, selected, terms.renew);
    // The month and its 5 extra days ended while the receipt was waiting: the new month simply starts at confirmation.
    const lapsed = saved && !period.extends && Date.parse(terms.start) <= period.starts_at.getTime();
    if (terms.renew && !lapsed && period.starts_at.toISOString() !== terms.start) changed("L’accès actuel de l’étudiant a changé ou pris fin depuis sa demande de renouvellement.");
    return { user, selected, due: selected.fixed_price, period };
  }
  if (terms.kind !== "legacy") changed();
  const { rows: [selected] } = await db.query(`
    SELECT o.*, ARRAY(SELECT course_id FROM offer_courses WHERE offer_id=o.id ORDER BY course_id) AS course_ids
    FROM offers o WHERE o.id=$1 AND o.is_active AND o.access_mode IS NULL
      AND (o.valid_from IS NULL OR o.valid_from<=NOW()) AND (o.valid_until IS NULL OR o.valid_until>NOW()) FOR SHARE`, [id]);
  if (!selected?.course_ids.length) changed("L’offre est désactivée, sans cours, hors de ses dates, ou sa durée d’accès a été modifiée depuis la demande.");
  if (!matchesOfferTarget(selected, user)) changed(PROFILE);
  samePrice(selected.fixed_price);
  const { rows: [owned] } = await db.query(`SELECT ${offerEntitlement("$1","$2")} AS owned`, [userId,id]);
  if (owned.owned) changed("L’étudiant possède déjà cette offre.");
  if (terms.courses && terms.courses.join() !== selected.course_ids.join()) await acceptContent(db, saved, selected, selected.course_ids);
  return { user, selected, due: selected.fixed_price };
}

export async function saveCheckout(db, userId, tx, input) {
  const { offerId, quote, acceptDebt, renew, start, due } = input;
  if (typeof offerId !== "string" || !UUID.test(offerId)) fail(400, "Offre invalide.");
  const token = quote ? readQuote(quote) : null;
  if (token && (token.userId !== userId || (token.targetId || token.offerId) !== offerId ||
      !(token.deadline > Date.now()))) fail(409, "Devis invalide ou expiré. Rouvrez l’offre.");
  const terms = !token ? { kind: "legacy" } : token.kind === "offer-upgrade"
    ? { kind: token.kind, sourceId: token.sourceId, count: token.count, fingerprint: token.fingerprint, acceptDebt: acceptDebt === true }
    : { kind: "timed", hash: token.terms, renew: renew === true, start };
  const result = await resolveCheckout(db, userId, offerId, terms);
  if (String(due) !== Number(result.due).toFixed(2) || cents(result.due) !== cents(tx.amount) + cents(result.user.balance)) changed();
  if (terms.kind === "legacy") terms.courses = result.selected.course_ids;
  const pending = await db.query(`SELECT 1 FROM offer_receipt_requests r JOIN transactions t ON t.id=r.transaction_id
    WHERE t.user_id=$1 AND t.status='pending' AND r.offer_id=$2 LIMIT 1`, [userId,offerId]);
  if (pending.rowCount) fail(409, "Un reçu est déjà en attente pour cette offre.");
  await db.query(`INSERT INTO offer_receipt_requests(transaction_id,offer_id,title,due,terms)
    VALUES($1,$2,$3,$4,$5)`, [tx.id, offerId, result.selected.title, result.due, terms]);
}

export async function completeCheckout(db, tx) {
  const { rows: [request] } = await db.query(`SELECT r.*, (t.created_at AT TIME ZONE 'Africa/Tunis')::date::text AS day
    FROM offer_receipt_requests r JOIN transactions t ON t.id=r.transaction_id WHERE r.transaction_id=$1`, [tx.id]);
  if (!request) return null;
  try { return await approveCheckout(db, tx, request); }
  catch (error) {
    if (error.reason) error.message = error.reason;
    throw error;
  }
}

async function approveCheckout(db, tx, request) {
  if (cents(tx.amount) !== cents(tx.confirmedAmount)) changed("Le montant confirmé est différent de celui du reçu.");
  const { rows: [account] } = await db.query("SELECT email_verified, to_jsonb(u)->>'deactivated_at' AS disabled FROM users u WHERE id=$1", [tx.user_id]);
  if (!account.email_verified || account.disabled) fail(409, "Compte désactivé ou e-mail non vérifié.");
  const { terms, offer_id: id, due } = request;
  request.accepted = typeof tx.acceptedContent === "string" ? tx.acceptedContent : null;
  const result = await resolveCheckout(db, tx.user_id, id, terms, request);
  const { user, selected, period, data } = result;
  if (cents(due) !== cents(result.due)) changed(priceReason(due, result.due));
  if (cents(user.balance) < cents(due)) changed("Le solde de l’étudiant ne suffit plus pour payer cette offre.");
  const fingerprint = terms.fingerprint || terms.hash;
  if (data) {
    await applyUpgrade(db, user, { ...terms, targetId: id, requestId: randomUUID() }, data, fingerprint);
  } else if (period) {
    await charge(db, user, due, "wallet", "Achat offre : " + selected.title);
    await writeGrant(db, user, selected, period, due, randomUUID(), fingerprint, null);
  } else {
    await completeLegacyPurchase(db, user.id, selected);
  }
  if (request.contentAccepted) {
    await recordAdminAction(db, { adminId: tx.adminId, action: "receipt.accept_changed_offer", targetUserId: tx.user_id,
      subjectType: "transaction", subjectId: tx.id, metadata: { offerId: id } });
  }
  return request.title;
}
