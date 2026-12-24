import { hasExtendedLiveAccess, hasMultiLiveAccess } from "../utils/offerAccess.js";

// Reporting only. All month and day boundaries use Africa/Tunis.
export async function adminPlanning(db, month) {
  const legacy = hasExtendedLiveAccess() ? "array_prepend(ls.offer_id, ls.additional_offer_ids)" : "ARRAY[ls.offer_id]";
  const linkedOffers = hasMultiLiveAccess()
    ? "CASE WHEN ls.access_policy='any_selected' THEN ARRAY(SELECT so.offer_id FROM live_session_offers so WHERE so.session_id=ls.id) ELSE " + legacy + " END"
    : legacy;
  const { rows: [report] } = await db.query(
    `WITH bounds AS (
       SELECT date_trunc('month', COALESCE($1::date, (NOW() AT TIME ZONE 'Africa/Tunis')::date))::date AS start,
              (NOW() AT TIME ZONE 'Africa/Tunis')::date AS today
     ), months AS (
       SELECT start AS month FROM bounds
       UNION ALL SELECT (start + INTERVAL '1 month')::date FROM bounds
     ), latest_monthly AS (
       SELECT DISTINCT ON (g.user_id,g.offer_id) g.user_id,g.offer_id,g.expires_at
       FROM offer_access_grants g
       WHERE g.access_mode='monthly' AND g.revoked_at IS NULL AND g.expires_at>NOW()
       ORDER BY g.user_id,g.offer_id,g.expires_at DESC,g.id
     ), renewals AS (
       SELECT (l.expires_at AT TIME ZONE 'Africa/Tunis')::date AS due, o.fixed_price AS amount
       FROM latest_monthly l JOIN offers o ON o.id=l.offer_id JOIN users u ON u.id=l.user_id
       WHERE o.access_mode='monthly' AND o.is_active AND u.role='user' AND to_jsonb(u)->>'deactivated_at' IS NULL
         AND (o.valid_from IS NULL OR o.valid_from<=l.expires_at)
         AND (o.valid_until IS NULL OR o.valid_until>l.expires_at)
         AND CASE WHEN 'faculty'=ANY(o.target_classes) THEN
           cardinality(o.target_classes)=1 AND ('licence:' || u.faculty_program_code)=ANY(o.target_branches)
         ELSE (COALESCE(cardinality(o.target_classes),0)=0 OR EXISTS (
            SELECT 1 FROM unnest(o.target_classes) target WHERE lower(btrim(target))=lower(btrim(u.class))))
         AND (COALESCE(cardinality(o.target_branches),0)=0 OR EXISTS (
            SELECT 1 FROM unnest(o.target_branches) target WHERE lower(btrim(target))=lower(btrim(u.branch)))) END
         AND EXISTS (SELECT 1 FROM offer_courses oc WHERE oc.offer_id=o.id)
     ), installments AS (
       SELECT s.due_date AS due, s.remaining AS amount
       FROM offer_installment_schedule_balances s
       JOIN offer_installment_arrangements a ON a.id=s.arrangement_id
       JOIN offer_access_grants g ON g.id=a.grant_id AND g.revoked_at IS NULL
       WHERE a.cancelled_at IS NULL AND s.remaining>0
       UNION ALL
       SELECT a.next_due_date, a.quoted_price-a.paid_total-a.credit_total
       FROM offer_installment_arrangements a
       JOIN offer_access_grants g ON g.id=a.grant_id AND g.revoked_at IS NULL
       WHERE a.cancelled_at IS NULL AND a.quoted_price>a.paid_total+a.credit_total
         AND NOT EXISTS (SELECT 1 FROM offer_installment_schedule_balances s WHERE s.arrangement_id=a.id)
     ), sales AS (
       SELECT COALESCE(p.external_paid_on,(COALESCE(t.processed_at,t.created_at) AT TIME ZONE 'Africa/Tunis')::date) AS paid_on,
              t.amount
       FROM transactions t
       LEFT JOIN offer_installment_payments p ON p.transaction_id=t.id
       LEFT JOIN offer_installment_reversals r ON r.payment_id=p.id
       WHERE t.type='purchase' AND t.status IN ('completed','approved') AND r.id IS NULL
     ), totals AS (
       SELECT to_char(m.month,'YYYY-MM') AS month,
         COALESCE((SELECT sum(amount) FROM sales WHERE paid_on>=m.month AND paid_on<m.month+INTERVAL '1 month'),0) AS recorded,
         COALESCE((SELECT sum(amount) FROM installments WHERE due>=greatest(m.month,b.today) AND due<m.month+INTERVAL '1 month'),0) AS scheduled,
         COALESCE((SELECT sum(amount) FROM renewals WHERE due>=m.month AND due<m.month+INTERVAL '1 month'),0) AS renewals
       FROM months m CROSS JOIN bounds b
     )
     SELECT b.start::text AS month_start, b.today::text AS today,
       (SELECT json_agg(json_build_object('month',month,'recorded',recorded::text,'scheduled',scheduled::text,
         'renewals',renewals::text,'estimated',(recorded+scheduled+renewals)::text) ORDER BY month) FROM totals) AS months,
       COALESCE((SELECT sum(amount) FROM installments WHERE due<b.today),0)::text AS overdue,
       COALESCE((SELECT sum(amount) FROM installments WHERE due IS NULL),0)::text AS undated,
       COALESCE((SELECT json_agg(s ORDER BY s.scheduled_at) FROM (
         SELECT ls.id,ls.title,ls.scheduled_at,ls.duration_minutes,
                ARRAY(SELECT concat_ws(' · ', o.title, NULLIF(array_to_string(o.target_classes, ', '),''),
                          NULLIF(array_to_string(o.target_branches, ', '),''), o.fixed_price::text || ' DT')
                      FROM offers o WHERE o.id = ANY(${linkedOffers}) ORDER BY o.title,o.id) AS offers,
                (ls.scheduled_at AT TIME ZONE 'Africa/Tunis')::date::text AS day
         FROM live_sessions ls
         WHERE ls.status NOT IN ('cancelled','completed')
           AND ls.scheduled_at + ls.duration_minutes*INTERVAL '1 minute'>NOW()
           AND ls.scheduled_at>=(b.start-6)::timestamp AT TIME ZONE 'Africa/Tunis'
           AND ls.scheduled_at<(b.start+INTERVAL '1 month 6 days') AT TIME ZONE 'Africa/Tunis'
         ORDER BY ls.scheduled_at,ls.id
       ) s),'[]'::json) AS sessions
     FROM bounds b`, [month ? month + "-01" : null]);
  return report;
}

export async function adminOverviewActivity(db) {
  const { rows } = await db.query(
    `WITH recent AS (
       SELECT 'registration' AS kind,u.id,u.name AS student,NULL::text AS offer,u.created_at AS at
       FROM users u WHERE u.role='user' AND u.created_at>=NOW()-INTERVAL '7 days'
       UNION ALL
       SELECT 'purchase',p.id,u.name,o.title,p.created_at
       FROM payments p JOIN users u ON u.id=p.user_id JOIN offers o ON o.id=p.offer_id
       WHERE u.role='user' AND p.status IN ('wallet_completed','admin_authorized','timed_wallet_completed','timed_admin_authorized')
         AND p.created_at>=NOW()-INTERVAL '7 days'
       UNION ALL
       SELECT 'purchase',x.id,u.name,o.title,x.confirmed_at
       FROM offer_upgrade_confirmations x JOIN users u ON u.id=x.user_id JOIN offers o ON o.id=x.target_offer_id
       WHERE u.role='user' AND x.confirmed_at>=NOW()-INTERVAL '7 days'
     )
     SELECT kind,id,student,offer,at FROM recent ORDER BY at DESC,id DESC LIMIT 30`);
  return rows;
}
