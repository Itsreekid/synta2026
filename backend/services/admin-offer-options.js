import { matchesOfferTarget } from "../utils/offerAccess.js";

// Which payment path an admin uses to give an offer to a student. Every active offer gets either a
// path or a French reason, so an offer can never silently disappear from the student popup.
//   scheduled → annual offer with configured payments (services/offer-upgrades.js)
//   timed     → monthly, or annual without configured payments (services/timed-offers.js)
//   legacy    → offer without a duration (POST /api/admin/student/:id/enroll-partial)
function targetReason(offer, student) {
  if (offer.target_classes?.includes("faculty")) return "Réservée à la faculté";
  const targets = [offer.target_classes, offer.target_branches]
    .filter(list => list?.length).map(list => list.join(", ")).join(" · ");
  const missing = (offer.target_classes?.length && !student.class) || (offer.target_branches?.length && !student.branch);
  return "Réservée à : " + targets + (missing ? " (classe ou section de l’élève non renseignée)" : "");
}

function blockedReason(offer, student, owned, flow, { timedSales, upgrades }) {
  if (offer.ended) return "Période de vente terminée";
  if (offer.upcoming) return "Vente pas encore ouverte";
  if (!matchesOfferTarget(offer, student)) return targetReason(offer, student);
  // A monthly offer stays selectable: a past month can still be recorded.
  if (owned && offer.access_mode !== "monthly") return "L’élève a déjà accès";
  if (!offer.has_linked_courses) return "Aucun cours associé à cette offre";
  if (!(Number(offer.fixed_price) > 0)) return "Prix non défini";
  if (flow !== "legacy" && !timedSales) return "Ventes à durée limitée désactivées";
  if (flow === "scheduled" && !upgrades) return "Paiement par tranches désactivé";
  return null;
}

export function adminOfferOptions(offers, student, ownedIds, settings) {
  const eligible = [];
  const unavailable = [];
  for (const offer of offers) {
    const flow = !offer.access_mode ? "legacy"
      : offer.access_mode === "academic_year" && (offer.installment_max != null || offer.upgrades_enabled) ? "scheduled"
        : "timed";
    const owned = ownedIds.has(offer.id);
    const reason = blockedReason(offer, student, owned, flow, settings);
    if (reason) unavailable.push({ id: offer.id, title: offer.title, reason });
    else eligible.push({ ...offer, flow, owned, full_payment_only: offer.installment_max === 1 });
  }
  return { eligible, unavailable };
}
