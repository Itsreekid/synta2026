// =====================================================
// PAYMENT E-MAILS — « offre active » and « paiement reçu »
// Called by routes AFTER the sale is committed, without await: a failure here is logged and can never
// block, change or undo a payment. Reads the saved rows, so the amounts always match the records.
// Sent only in production (local work and tests never e-mail students) and only to a confirmed address.
// =====================================================
import { buildPaymentEmail, sendEmail } from "./email.js";

let sender = null;
/** Tests only: replaces Resend and lifts the production guard. */
export function setPaymentEmailSender(send) { sender = send; }

// Old payments typed in later by an admin are bookkeeping: the student is not e-mailed about them.
const recent = payment => `(${payment}.external_paid_on IS NULL OR ${payment}.external_paid_on >= CURRENT_DATE - 7)`;

async function nextInstallment(db, arrangementId, dueDate) {
  if (!arrangementId) return null;
  const { rows: [next] } = await db.query(
    `SELECT remaining::text AS amount, due_date::text AS date FROM offer_installment_schedule_balances
     WHERE arrangement_id = $1 AND remaining > 0 ORDER BY position LIMIT 1`, [arrangementId]);
  return next || (dueDate ? { amount: null, date: dueDate } : null);
}

async function purchase(db, userId, { grantId = null, offerId = null }) {
  const { rows: [row] } = await db.query(
    `SELECT g.id, o.title, g.expires_at, COALESCE(p.amount, c.immediate_paid, 0)::text AS amount,
            COALESCE(a.quoted_price - a.paid_total - a.credit_total, 0)::text AS remaining,
            a.id AS arrangement_id, a.next_due_date::text AS due
     FROM offer_access_grants g JOIN offers o ON o.id = g.offer_id
     LEFT JOIN payments p ON p.id = g.payment_id
     LEFT JOIN offer_upgrade_confirmations c ON c.id = g.upgrade_confirmation_id
     LEFT JOIN offer_installment_arrangements a ON a.grant_id = g.id
     WHERE g.user_id = $1 AND ($2::uuid IS NULL OR g.id = $2) AND ($3::uuid IS NULL OR g.offer_id = $3)
       AND g.revoked_at IS NULL AND g.expires_at > NOW()
       AND NOT EXISTS (SELECT 1 FROM offer_installment_payments ip WHERE ip.arrangement_id = a.id AND NOT ${recent("ip")})
     ORDER BY g.granted_at DESC LIMIT 1`, [userId, grantId, offerId]);
  return row && { kind: "purchase", key: "grant:" + row.id, title: row.title, amount: row.amount, remaining: row.remaining,
    expiresAt: row.expires_at, next: await nextInstallment(db, row.arrangement_id, row.due) };
}

// Offers without a duration: the sale is a `payments` row; a partial admin sale leaves the rest as debt.
async function legacyPurchase(db, userId, offerId) {
  const { rows: [row] } = await db.query(
    `SELECT p.id, o.title, p.amount::text,
            (CASE WHEN p.status = 'admin_authorized' THEN greatest(o.fixed_price - p.amount, 0) ELSE 0 END)::text AS remaining
     FROM payments p JOIN offers o ON o.id = p.offer_id
     WHERE p.user_id = $1 AND p.offer_id = $2 ORDER BY p.created_at DESC LIMIT 1`, [userId, offerId]);
  return row && { kind: "purchase", key: "payment:" + row.id, title: row.title, amount: row.amount, remaining: row.remaining };
}

async function installment(db, userId, paymentId) {
  const { rows: [row] } = await db.query(
    `SELECT p.id, o.title, p.amount::text, (a.quoted_price - a.paid_total - a.credit_total)::text AS remaining,
            a.id AS arrangement_id, a.next_due_date::text AS due
     FROM offer_installment_payments p JOIN offer_installment_arrangements a ON a.id = p.arrangement_id
     JOIN offers o ON o.id = a.offer_id
     WHERE p.id = $2 AND a.user_id = $1 AND ${recent("p")}`, [userId, paymentId]);
  return row && { kind: "installment", key: "installment:" + row.id, title: row.title, amount: row.amount, remaining: row.remaining,
    next: Number(row.remaining) > 0 ? await nextInstallment(db, row.arrangement_id, row.due) : null };
}

async function receipt(db, userId, transactionId) {
  const { rows: [row] } = await db.query(
    "SELECT offer_id, terms->>'kind' AS kind FROM offer_receipt_requests WHERE transaction_id = $1", [transactionId]);
  if (!row) return null;
  return row.kind === "legacy" ? legacyPurchase(db, userId, row.offer_id) : purchase(db, userId, { offerId: row.offer_id });
}

/**
 * @param sale one of { grantId } | { legacyOfferId } | { installmentPaymentId } | { receiptTransactionId }
 *             | { debt: { transactionId, amount, remaining } }
 */
export async function sendPaymentEmail(db, userId, sale) {
  try {
    if (!sender && process.env.NODE_ENV !== "production") return;
    const { rows: [student] } = await db.query(
      `SELECT name, email FROM users u WHERE id = $1 AND role = 'user' AND email_verified
       AND to_jsonb(u)->>'deactivated_at' IS NULL`, [userId]);
    if (!student) return;
    const details = sale.grantId ? await purchase(db, userId, { grantId: sale.grantId })
      : sale.legacyOfferId ? await legacyPurchase(db, userId, sale.legacyOfferId)
      : sale.installmentPaymentId ? await installment(db, userId, sale.installmentPaymentId)
      : sale.receiptTransactionId ? await receipt(db, userId, sale.receiptTransactionId)
      : sale.debt ? { kind: "installment", key: "debt:" + sale.debt.transactionId, amount: sale.debt.amount, remaining: sale.debt.remaining }
      : null;
    if (!details) return;
    // The key makes Resend ignore a second request for the same sale.
    await (sender || sendEmail)({ to: student.email, ...buildPaymentEmail({ name: student.name, ...details }) }, details.key);
  } catch (error) {
    console.error("[payment-email] Not sent:", error.code || error.name);
  }
}
