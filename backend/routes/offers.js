// =====================================================
// OFFERS API ROUTES
// =====================================================
import express from "express";
import { matchesOfferTarget, offerEntitlement, legacyOfferEntitlement, renewalGrace } from "../utils/offerAccess.js";
import { renewalPopup } from "../services/offer-reminders.js";
import pool from "../config/db.js";
import { authMiddleware } from "../middleware/auth.js";
import { authApiMiddleware } from "../middleware/requireAuth.js";

const router = express.Router();

/**
 * GET /api/offers
 */
router.get("/", authMiddleware, async (req, res) => {
  try {
    const userId = req.user?.id;
    let userProfile = null;
    let purchasedOffers = new Map();

    if (userId) {
      const profileResult = await pool.query(
        `SELECT class, branch, balance, faculty_program_code FROM users WHERE id = $1`,
        [userId]
      );
      userProfile = profileResult.rows[0] || null;

      const payResult = await pool.query(
        `SELECT o.id AS offer_id, ${legacyOfferEntitlement("$1","o.id")} AS legacy,
           EXISTS (SELECT 1 FROM offer_access_grants g WHERE g.user_id=$1 AND g.offer_id=o.id
             AND g.revoked_at IS NULL AND g.starts_at<=NOW() AND (g.expires_at>NOW() OR ${renewalGrace("g")}) AND g.access_mode='monthly')
           AND NOT EXISTS (SELECT 1 FROM offer_access_grants g WHERE g.user_id=$1 AND g.offer_id=o.id
             AND g.revoked_at IS NULL AND g.starts_at>NOW()) AS renewable
         FROM offers o WHERE ${offerEntitlement("$1", "o.id")}`,
        [userId]
      );
      purchasedOffers = new Map(payResult.rows.map(row => [row.offer_id, row]));
    }

    const offersResult = await pool.query(
      `SELECT o.*, o.fixed_price <= $1::numeric AS wallet_can_afford,
         EXISTS (SELECT 1 FROM offer_receipt_requests r JOIN transactions t ON t.id=r.transaction_id
           WHERE r.offer_id=o.id AND t.user_id=$2 AND t.status='pending') AS receipt_pending,
         COALESCE(
           json_agg(c.*) FILTER (WHERE c.id IS NOT NULL),
           '[]'
         ) AS courses
       FROM offers o
       LEFT JOIN offer_courses oc ON oc.offer_id = o.id
       LEFT JOIN courses c ON c.id = oc.course_id
      WHERE o.is_active = true
        AND (o.valid_from IS NULL OR o.valid_from <= NOW())
        AND (o.valid_until IS NULL OR o.valid_until > NOW())
       GROUP BY o.id
       ORDER BY o.fixed_price ASC, o.created_at DESC`, [userProfile?.balance ?? "0.00",userId ?? null]
    );

    const offers = offersResult.rows.filter(offer => matchesOfferTarget(offer, userProfile));

    const userBalance = userProfile?.balance || 0;

    const formattedOffers = offers.map((offer) => {
      const price = parseFloat(offer.fixed_price || offer.price || 0);
      const owned = purchasedOffers.get(offer.id);
      const isPurchased = Boolean(owned);
      const canRenew = offer.access_mode === "monthly" && owned?.renewable === true && !owned.legacy;
      return {
        ...offer,
        is_purchased: isPurchased,
        can_renew: canRenew,
        can_purchase: (!isPurchased || canRenew) && (offer.access_mode ? offer.wallet_can_afford : userBalance >= price),
        scheduled_checkout_enabled: process.env.TIMED_OFFER_UPGRADES_ENABLED === "true" && process.env.TIMED_OFFER_SALES_ENABLED === "true",
        timed_sales_enabled: process.env.TIMED_OFFER_SALES_ENABLED === "true",
      };
    });

    res.set("Cache-Control", "private, no-store");
    res.json({ offers: formattedOffers, userBalance });
  } catch (error) {
    console.error("Error fetching offers:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

/** GET /api/offers/renewal — the signed-in student's monthly offer in its 5 extra days, for the home-page pop-up. */
router.get("/renewal", authApiMiddleware, async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  try {
    res.json({ renewal: await renewalPopup(pool, req.user.id) });
  } catch (error) {
    console.error("Offer renewal check failed:", error.code ?? error.name);
    res.status(500).json({ error: "Vérification indisponible." });
  }
});

// GET /api/offers/:offerId was removed on 2026-12-04 (security audit): it was public, unused by any
// page, and returned every column of any offer (inactive ones included) and of its courses
// (unpublished ones included). Offer details reach students only through GET /api/offers above.

export default router;
