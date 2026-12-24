import { randomUUID } from "node:crypto";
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
const changed = () => fail(409, "Conditions ou solde modifiés. Vérifiez la demande avant de réessayer.");

// A short-lived signed quote authorizes submission only. Approval checks the saved
// terms against the current catalog and ownership under the same student lock.
async function resolveCheckout(db, userId, id, terms) {
  const user = await student(db, userId);
  if (terms.kind === "offer-upgrade") {
    if (!upgradesEnabled()) changed();
    const data = await calculate(db, user, id, terms.sourceId, terms.count);
    if (data.fingerprint !== terms.fingerprint || (cents(data.details.sourceDebt) && !terms.acceptDebt)) changed();
    return { user, selected: data.selected, due: data.details.dueNow, data };
  }
  if (terms.kind === "timed") {
    if (!timedSalesEnabled()) changed();
    const selected = await offer(db, id);
    if (!matchesOfferTarget(selected, user) || termsHash(selected) !== terms.hash) changed();
    const period = await windowFor(db, userId, selected, terms.renew);
    if (terms.renew && period.starts_at.toISOString() !== terms.start) changed();
    return { user, selected, due: selected.fixed_price, period };
  }
  if (terms.kind !== "legacy") changed();
  const { rows: [selected] } = await db.query(`
    SELECT o.*, ARRAY(SELECT course_id FROM offer_courses WHERE offer_id=o.id ORDER BY course_id) AS course_ids
    FROM offers o WHERE o.id=$1 AND o.is_active AND o.access_mode IS NULL
      AND (o.valid_from IS NULL OR o.valid_from<=NOW()) AND (o.valid_until IS NULL OR o.valid_until>NOW()) FOR SHARE`, [id]);
  if (!selected?.course_ids.length || !matchesOfferTarget(selected, user)) changed();
  const { rows: [owned] } = await db.query(`SELECT ${offerEntitlement("$1","$2")} AS owned`, [userId,id]);
  if (owned.owned || (terms.courses && terms.courses.join() !== selected.course_ids.join())) changed();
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
  const { rows: [request] } = await db.query("SELECT * FROM offer_receipt_requests WHERE transaction_id=$1", [tx.id]);
  if (!request) return null;
  if (cents(tx.amount) !== cents(tx.confirmedAmount)) changed();
  const { rows: [account] } = await db.query("SELECT email_verified, to_jsonb(u)->>'deactivated_at' AS disabled FROM users u WHERE id=$1", [tx.user_id]);
  if (!account.email_verified || account.disabled) fail(409, "Compte désactivé ou e-mail non vérifié.");
  const { terms, offer_id: id, due } = request;
  const result = await resolveCheckout(db, tx.user_id, id, terms);
  const { user, selected, period, data } = result;
  if (cents(due) !== cents(result.due) || cents(user.balance) < cents(due)) changed();
  const fingerprint = terms.fingerprint || terms.hash;
  if (data) {
    await applyUpgrade(db, user, { ...terms, targetId: id, requestId: randomUUID() }, data, fingerprint);
  } else if (period) {
    await charge(db, user, due, "wallet", "Achat offre : " + selected.title);
    await writeGrant(db, user, selected, period, due, randomUUID(), fingerprint, null);
  } else {
    await completeLegacyPurchase(db, user.id, selected);
  }
  return request.title;
}
