## Cadeau du Nouvel An (2026-12-26, off by default)

One gift per active student and season, only between the admin's dates (Africa/Tunis, both included) and only for students who have the XP feature. A season is named after the new year celebrated; the dates must stay around one New Year, 62 days at most. The gift XP does not count toward the daily limit, the daily objective or the discovery bonuses' lifetime maximum. The badge is permanent and is never shown as « à débloquer » to students who do not have it. Paying = an open offer access, or an open course enrollment that was paid. The gift never changes a price, a balance or an access. « Ont acheté après » counts a new paid access within 30 days of the opening; it does not prove the gift caused it.

## 2026-12-24 — Offer receipts and live audience labels

Student offer receipts bind to a specific offer and amount. Approval credits the deposit and purchases the selected offer in one transaction, including any agreed wallet contribution. Changed terms or insufficient funds leave the receipt pending, and the message says what changed. A receipt can be approved on a later day: payment dates count from the day it was sent (2026-12-28). With the same price but other courses or access period, the admin may accept the current content explicitly; never for a changed price or a tranche offer. A monthly access starts when the admin confirms the receipt; a renewal confirmed before the current month ends, or during the 5 extra days that follow it, starts right after it. Older receipts and wallet-only deposits remain credit-only. Direct session offers are independent of course memberships. Next verify the deployed interface without touching real payments.

## Faculty offers

Only an authenticated student whose saved faculty_program_code matches one of the checked entries is targeted. Common cores and tracks are separate choices. A faculty offer cannot have an empty selection or lycée targets. Existing untargeted offers remain available to all profiles. Targeting controls discovery and new purchases, without granting access or revoking existing entitlements.

## Faculté

New students choosing À la faculté must choose an active Licence entry and supply the usual Tunisian phone. This context does not confer lycée targeting, course enrollment or payment privileges. The optional track distinguishes spécialités from common-core choices. A later approved change to a lycée pathway clears the faculty selection.

## Per-date free session pause

Admin → Séances gratuites → Dates et réservations can pause each scheduled or live occurrence independently. Pause suppresses student discovery, booking, calendar, reminders and new joins. The campaign link, scheduled time, reservations, Zoom meeting and completed replays stay intact. The campaign link has its own activation control.

## Short replay links

A replay link is a locator only. Students must sign in and match the current free audience. Aliases stay reserved across renames and deletion. No paid access is granted.

## Free replays on the student dashboard

Admins can publish a standalone free replay or share a completed course recording with specific class/section pairs. The grant covers the video, published parts and all session attachments including later additions. It requires a matching signed-in student, without purchase, reservation or email verification. No live or paid course entitlement is created. Removing the audience leaves original rights intact. The dashboard marks a replay new until first playback or external embed opening.

## 2026-12-17 — Free campaign class groups

A free campaign can target multiple classes. Students must match a class and one of its selected sections, or that class with all sections allowed. One shared occurrence and quiz serve every eligible group. Existing reservations are retained. Paid access is unchanged.

### Student profiles — 2026-12-17, implemented locally

Students need a valid Tunisian phone number, class and section. Email registration validates all three. Google users can authenticate before supplying these fields, but must complete them before student access. Existing valid academic fields stay locked during completion. The independent route retains other/other. New approvals for 1ère use other for Tronc commun. Phone format checks do not verify ownership or impose uniqueness. Email confirmation and financial eligibility rules are unchanged.

### BR-39: Launch XP economy — owner decision 2026-12-09, implemented locally, migration HELD (`202612100001_xp_economy_launch.sql`)

Updates BR-36 for the public launch. Everything else in BR-36 and BR-38 is unchanged: normal rewards, rule caps, the 150 XP global cap, no browser-checked code XP, the append-only ledger, and privacy.
- **Levels:** still 100, with XP(L) = (L − 1) × (L + 23). L2 = 25, L5 = 112, L8 = 217, L11 = 340, L25 = 1 152, L92 = 10 465, L100 = 12 177. Each level costs 2 XP more than the one before.
- **Ranks (same badges, keys and labels):** Novice 1–7, Apprenti 8–15, Explorateur 16–24, Conquérant 25–34, Bâtisseur 35–45, Spécialiste 46–55, Expert 56–66, Maître 67–78, Grand Maître 79–91, Légende 92–100.
- **One-time discovery bonuses** (lifetime, per student, server-granted, 80 XP at most in total):
  - first server-graded practice activity solved: +20, whatever the difficulty;
  - first verified video lesson completed: +15;
  - first mini-défi passed: +15;
  - first Quiz du jour completed: +30. It is granted with the quiz's last graded answer, even when that answer is wrong.
- **No other bonus:** nothing for creating an account, no first-day bonus, nothing for browser-checked code challenges.
- **Daily caps:** a bonus is outside them. It is never reduced by a cap and never counted in « Aujourd'hui ». So on a capped day the first solve still gives its bonus: the student sees « +20 XP (dont 20 de bonus découverte) » with the cap message.
- **Bonuses never reset:** the same rules apply to free and premium students. Changing class, programme or subscription never resets a bonus. A bonus is an XP row only: no learning event, mastery, streak day or achievement evidence of its own.
- **Existing students** are credited once by the migration, from reliable evidence only:
  - a non-reversed XP award of that kind;
  - « Sans faute » for the Quiz du jour.
  - A student with no evidence gets the bonus at their next qualifying action. A past Quiz du jour completed without « Sans faute » left no trace, so it is not credited.
- **No catch-up celebrations:** levels and ranks are recalculated from lifetime XP. Nobody goes down, since every new threshold is ≤ the old one. Neither the curve change nor the credit triggers a level, rank or achievement celebration: the history reconciliation stores what became deserved (for example « Apprentissage rapide ») as already seen.
- **Admin:** amounts and the lifetime maximum live in `xp_settings.discovery_bonuses`; there is no Studio editor yet. An admin can cancel a bonus row with the audited reversal. Students see « Bonus découverte : … » in their history.

### BR-38: Achievements and learning streak (Learning engine Phase 3D) — implemented locally 2026-12-09, migration HELD, pilot only

- **Who:** same audience as XP (`LEARNING_XP_ENABLED` + pilot list, students only). Same rules for free and premium students; class, subscription and subject changes keep every achievement and day.
- **Achievements (one per account, automatic, no XP, no currency, no leaderboard):**
  - Premier code: first passed « Défi de code ». Personal milestone, checked in the browser (`verification = 'browser'`); never XP, an event, a learning day or a verified achievement.
  - Objectif atteint / Pro de l'entraînement: 10 / 25 distinct exercises with a server-verified `activity.solved`.
  - Apprentissage rapide: level 5. Élite Synta: rank Légende. Evaluated at the next learning action (an admin bonus alone does not trigger it).
  - Sans faute: a completed Quiz du jour where every question's first submission of the day was right. Not reconstructed for past days.
  - Série de 7 jours: 7 consecutive learning days (longest streak).
  - Postponed (no trustworthy evidence yet): Complete Course, Course Master, Helper. Not shown.
- **Learning day (Africa/Tunis date, at most one per date):** a correct server-graded practice answer (revision included, even without new XP), a passed lesson mini-défi, a completed verified video lesson, a completed Quiz du jour (recorded at its last graded answer, even if every answer was wrong and the hub is not reopened). Not: login, visits, opening Code Pratique, browser-checked code, wrong answers.
- **Streak:** current = consecutive days ending today, or yesterday while today is not over; longest is kept forever. No freezes, penalties, lost XP or lost achievements. Messages are encouraging.
- **History:** reconciled once per student (stored as already seen: no replayed celebrations). Unlocks from new actions are celebrated once, in one centered card for everything unlocked together (a new rank too).
- **Feedback and sound (polish, 2026-12-09):**
  - Sounds play only right after a student action. Of rewards arriving together, only the highest-priority sound plays (success/rank > level > quiz completed > streak > XP > correct > incorrect).
  - Never on page load, navigation or replay.
  - Students can turn sounds off (« Sons », stored on the device).
  - The official Synta sound pack (V3, 7 files) is installed.

### BR-37: « Défis de code » results (Learning engine Phase 3C v1) — implemented locally 2026-12-08, migration HELD

- A code challenge is checked in the student's browser. Its result is saved as the student's own history (`verification = 'browser'`) and may show « Tous les tests passent ».
- It never earns XP, never creates an « activity.solved » learning event, never unlocks an achievement and never counts as verified mastery or for a daily/weekly condition. This holds even when `LEARNING_PRACTICE_XP_ENABLED` is on.
- Access follows the usual activity rules: audience (class/branch), free or premium per activity, programme followed. A matière never grants access.
- Retries are unlimited. Challenges never appear in Entraînement modes or the Quiz du jour.
- **Output comparison** (`evaluation.compare`, owner decision 2026-12-09) is chosen per challenge. Nothing is loosened globally.
  - `lines-trimmed`, the default, accepts exactly the expected lines (trailing spaces and blank edge lines ignored).
  - `whitespace` accepts the same words in the same order and case, with free spacing between them.
  - `numeric` accepts optional descriptive text around exactly one well-formed number equal to the expected value. 5 = 5.0, and values are compared as exact decimals without rounding. Several numbers, a malformed or non-finite number, or no number all fail, so the expected value appearing somewhere is never enough.
  - Numeric challenges show « Tu peux accompagner ton résultat d’un message. Affiche un seul nombre. »
  - Unknown modes are refused at authoring and import. At runtime the browser falls back to `lines-trimmed`, never to a looser rule.
  - Pilot: « Maximum de trois entiers » and « Somme des chiffres » are numeric. « Pair ou impair » and « Table de multiplication » stay exact.

### BR-36: XP, levels and ranks (Learning engine Phase 2) — implemented locally 2026-12-07, migration PROMOTED 2026-12-08 (not yet deployed), flags off

Owner decisions D1–D6 (2026-12-07). The level curve `25·n + 2·n·(n − 1)` (L11 = 430, L91 = 18 270, L100 = 21 879) and the fr/ar rank labels were chosen by the owner on 2026-12-07 (`docs/LEARNING_XP_THRESHOLDS_PROPOSAL.md`).

**What earns XP.** Only server-verified learning earns XP. Each source rewards a student once, ever:
- First correct answer to a practice activity: difficulty 1–2 = 5 XP, 3 = 10, 4–5 = 20.
- A mini-défi passed with at least 2 correct answers out of 3, compared with integers (2/3 passes): 15 XP.
- A video lesson actually watched (browser evidence: ≥ 80 % of the video covered in real time): 10 XP.
- Free preview lessons earn XP like the others. The existing access rules are unchanged (a premium lesson still needs an active enrollment).
- No XP for PDFs, Drive replays, logging in, purchases, Bugi, or browser coding (`activity.practiced` stays inactive until approved). Mini-défis inside those lessons still count.

**Caps.**
- Per rule: activities 100/day, lessons 60/day, mini-défis 60/day.
- Global: 150 XP/day, by the Africa/Tunis day.
- A cap only reduces XP: learning, grading and progress are never blocked. At the cap the student reads « Objectif XP atteint ! Bravo, tu peux continuer à apprendre à ton rythme. »
- There is no paid multiplier.
- Amounts, caps, the pass rule, levels and rank labels are editable in Studio « XP et niveaux ». A change applies only to future awards; XP already earned is never recalculated.

**Levels and ranks.**
- 100 levels in 10 ranks of 10 levels each: Novice, Apprenti, Explorateur, Conquérant, Bâtisseur, Spécialiste, Expert, Maître, Grand Maître, Légende.
- Labels are localized and drawn by the app over the official badges; ranks not reached yet are greyed out.
- Nothing decays, there are no streaks, and missing days costs nothing.
- A level-up and a rank-up are a short note at the bottom of the screen; there is no dialog and no sound, and reduced motion is respected.

**Ledger.**
- The ledger is append-only.
- Admins correct XP only with an audited adjustment or reversal (reason 10–300 characters), never by editing a row.
- The student sees a neutral label (« Bonus de l'équipe Synta », « Ajustement de l'équipe Synta » or « Correction de l'équipe Synta »), never the admin's reason.
- No backfill: events recorded before the flag was turned on (Phase 1 solves) earn nothing. A pilot reward is given only as an audited adjustment.

**Privacy.** XP, levels and history are visible only to the student and to admins. There is no leaderboard, nothing in Camarades, and nothing on public profiles.

**Mini-défis graded by the server** (`LEARNING_QUIZ_SERVER_GRADING`):
- the browser no longer receives the answers;
- each answer is graded once and cannot be changed;
- the time limit is enforced by the server (10 s grace);
- the correction is shown after each answer, as before.

**Off** unless `LEARNING_XP_ENABLED` / `LEARNING_QUIZ_SERVER_GRADING` / `LEARNING_LESSON_EVIDENCE` are set and the migration `202612070001_learning_xp.sql` (promoted 2026-12-08) is applied by a deploy. `LEARNING_PILOT_USER_IDS` limits all three to the listed students. **An empty pilot list does not open them to everyone:** general availability needs the explicit `LEARNING_XP_ALL_STUDENTS=true`.

On the profile, the student sees their total XP (with the XP bolt) and « Aujourd'hui : +N XP ». The daily maximum is never shown as a target.

### BR-35: Learning engine Phase 1 — programmes, activity bank, practice (« Entraînement ») — implemented locally 2026-12-06, migration held, flags off

Owner decisions: `docs/LEARNING_ENGINE_PHASE0.md` Part II (Q1–Q7). Phase 1 has **no XP, rank, challenge, achievement or adaptive learning**.
- **Programmes** are separate from courses and offers. *Academic* programmes (e.g. Bac Informatique) are followed automatically by students whose class/section matches their audiences. *Independent* programmes (Anglais B1, Cybersécurité…) are open to every learner and followed after « Rejoindre »; « Quitter » keeps the history. A student may follow several at once (Bac Info + Anglais B1 + …). Joining is free and never creates an enrollment, payment or profile change.
- **Activities** (9 deterministic types: choix unique/multiple, vrai/faux, ordre, ordre d'instructions, associations, code à compléter, prédire l'affichage, trouver l'erreur) live in a shared bank: one activity can belong to several programmes, classes and competencies. Content language, programming language, subject and level are separate fields.
- Admin edits are drafts. « Publier » creates a new immutable version; students only ever see published versions of published activities in published programmes, matching their audience. Published activities are archived, never deleted.
- **Premium** activities are listed with their title, type and difficulty, locked, with « Découvrir l'offre » (`/app/offers`, single `practiceOfferLink()` so a store build can hide it). They open with an active, unexpired enrollment in any linked course. No popup.
- **Grading is server-side only.** The student never receives the answer before submitting; the server re-checks the programme, the audience and the premium access at submit, ignores any client score, and returns the correction. Every submission is kept (first / retry / revision). The first correct server-verified answer to an activity records one `activity.solved` event per student, whatever the programme (future XP source; nothing is awarded in Phase 1, and nothing is back-filled).
- Rate limits: 120 starts and 60 submissions per 5 minutes per student.
- Private: no leaderboard, nothing in Camarades.
- Off unless `LEARNING_STUDIO_ENABLED` / `LEARNING_PRACTICE_ENABLED` are set and migration `202612060003_learning_core.sql` (promoted 2026-12-07) is applied; `LEARNING_PILOT_USER_IDS` limits practice to listed students.

- Admins preview active students before deleting a course. Shared chapters are kept by moving their historical course reference to another linked course. Deletion is refused when chapters, sessions or protected history still depend on the course.
- The student’s timed installment offer can be revoked separately from reversing a payment. Revocation affects only that grant and is audited. Other valid entitlements still qualify.

### Admin revenue planning

- Monthly forecasts use Tunis dates. They add recorded sales, non-overdue scheduled installment balances and the next potential renewal for each student and eligible monthly offer. Annual subscriptions appear through actual recorded sales and scheduled balances. Unscheduled or overdue balances are shown separately. Renewals require a new purchase and future new sales are not projected.
- The admin activity feed shows registrations and confirmed offer purchases from the last seven days. Header alerts for newly observed entries are tracked per admin and browser.

### BR-34: Personalized course catalogue (« Public cible ») — implemented locally 2026-12-03, migration held

- Every course has a « Public cible »: **Cours scolaire** (one or more school levels — year + section, or a whole year — plus one academic subject), **Faculté** (one or more exact Licence or track codes), **Formation libre** (every learner, one or more training categories), or **À classer** (not classified yet). Audience, subject, training category, offers/price and enrollment are separate: being visible never makes a course free, and purchases keep the existing offer/payment rules.
- Faculté discovery requires an exact match to users.faculty_program_code. A common-core entry does not include all its tracks. Direct standalone enrolment and course purchases also check the programme. Existing enrollments, offer grants, pricing and shared session access remain independent. Faculty students browse eligible courses in « Toutes les formations ».
- Visibility is decided by the server for both the catalogue (`GET /api/courses`) and the course page (`GET /api/courses/:id`): a published course is visible if the student can open it now (active enrollment or timed grant), or — Cours scolaire — the student's year matches a level and its section matches (or the level covers every section), or — Formation libre — always; a classified course whose only offers are inactive/expired stays hidden. À classer courses keep the previous rule (no offer, or an active offer targeting the student's class/branch).
- Academic learner = `users.class` in 1ère/2ème/3ème/Bac. « Autre » or no class = independent learner, with all courses visible to that account in « Toutes les formations ».
- Student page sections, empty ones hidden (updated 2026-12-04): « Mes cours scolaires » + level always holds school courses only — owned non-training courses first (class matches, owned courses of another level, owned unclassified courses), then the class's available subjects; « Autres formations » holds trainings (owned first) and the remaining visible courses. Ownership is shown per card (En cours / Terminé / Disponible), not by moving owned trainings into the school section. Independent learners see one « Toutes les formations » section. Paid access is never revoked by an audience or profile change. Subject and training category filters appear when there is a choice.
- Existing courses are not classified automatically (never guessed from titles); admins classify them (« À classer » in the « Public cible » list filter). Admins create any matière (Algorithmique, STI, Anglais, Français…) and training category, on the « Matières & formations » page or quickly from the course editor; a category used by a course cannot be deleted.
- A matière is linked to the classes where it is taught (e.g. STI → Bac Informatique; none = every class). A school course may only use a matière taught at all of its levels: the course editor only offers those, and the server refuses other combinations. Re-linking a matière never changes existing courses.
- « Bientôt disponible » (2026-12-04): a published, visible course with no lesson, quiz or live session yet is shown as a teaser card that cannot be opened (marketing). It turns into a normal card automatically once content is added. To hide a course completely, unpublish it.
- « Niveau » of a course is its difficulty (Débutant / Intermédiaire / Avancé), shown as « Difficulté »; the student's class is chosen in « Public cible ». The old fixed « Catégorie » list is hidden once the migration is applied (stored values kept).
- Until migration 202612030001 is applied (promoted 2026-12-03, applied by the next deploy), everything behaves as before (all courses « À classer », admin block hidden).

### BR-33: Code Pratique Ensemble (Phase 4C, local only)

Solo is the default and lesson embeds remain Solo. Ensemble requires current Camarades eligibility and an authorized private room seat. The owner is included in the four-seat maximum. Pending invitations expire after 24 hours and reserve no seat. The server rechecks blocking, restrictions and eligibility on acceptance and during room access. Execution, input, console output and variables are private to the learner. Sharing a Solo draft or importing a personal copy is explicit. Production use remains disabled pending the legal, safeguarding and operational release gates documented in CODE_PRATIQUE_PHASE4C.md.

### BR-32: Camarades connections, look-alike usernames and moderation — implemented locally 2026-11-29 (disabled)

Discovery lists only same-year students sharing a non-free course who allow discovery (free-session-only excluded), 20 per page, no totals; search needs 2–30 characters. Requests: send, accept, silent decline, cancel, remove (confirmed), block (confirmed), report (reason, optional details, optional block). The server decides every state; expired (30 days), withdrawn, blocked or no-longer-eligible requests are refused and the page resynchronizes. Presence is approximate and only shown to connections who allow it. Usernames that look alike once 0/o, 1/l/i, rn/m, vv/w and separators are folded are refused. Students choose only active, free avatars with an image; legendary/special avatars stay admin-only until unlocking exists. Moderators act only with a current admin role; sanctions (restrict 24 h/7 d/30 d/indefinite, hide, reset name+avatar, restore) need confirmation and are audited; reported students never learn who reported them.

### BR-31: Camarades onboarding and profile — implemented locally 2026-11-29 (disabled)

Activation is optional and reversible; cancelling sends nothing. Before activating, the student sees what classmates can see (display name, username, avatar, school year, branch only if allowed, approximate presence only if allowed) and what stays private (full name, e-mail, phone, balance, payments, offers, results, Bugi). Activation requires an active student account, a confirmed e-mail and an eligible school year, plus the community-rules acknowledgment; privacy choices are saved with the activation. Avatars come only from the owner's catalog (active, free, with image); a retired avatar stays on profiles that already use it but cannot be chosen again. Opt-out deletes the social profile and relationships, keeps blocks, never changes the account. Staff never see the student social UI. No guardian consent is collected yet (pending legal review, D-5).

### BR-30: Student social « Camarades » — owner approved 2026-11-28, implemented locally (disabled)

Opt-in only; no existing account changes. Participation: active student account, verified email, school year 1ère–Bac (« Autre » excluded), activated profile not hidden. Discovery: same school year + a shared non-free course both currently access; branch not required; admins never appear. Accepted connections survive course/subscription changes; they become dormant (not deleted) while either side cannot participate; removal, block and opt-out delete them. Reciprocal requests auto-accept; declines are silent with a 30-day cooldown; pending requests go stale after 30 days. Blocks override everything. A connection or invitation never grants access to any course, offer or exercise. Social stays disabled in production until the Tunisian data-protection and minor-safeguarding review is complete (D-5). Full rules: STUDENT_SOCIAL_ARCHITECTURE_PLAN.md §A.

### Optional email confirmation for free-session registration — owner decision26 November2026

Free-session guests may continue without opening email after completing their quiz and providing valid account fields/password. The account remains email_verified=false; it may authenticate by its password and reserve only its authorized free occurrence. This exception is limited to user-role accounts with server-created free_session acquisition/campaign provenance. Regular unverified signups/admin login policy remains unchanged. Existing accounts are never overwritten or automatically linked; Google still refuses linking to unverified local email. Later confirmation uses the normal token link; the signed-in profile can request a fresh link for the JWT user's own address. Reminder delivery never marks an address verified. No paid enrollment is granted.

### Final free-session journey — approved locally 2026-11-26

Admin publication is authoritative. Students never choose dates. Quiz/result precede new-account registration; existing authenticated students claim automatically without profile changes. New single-section profiles inherit campaign targeting; subsets require an allowed section. Publication changes never move existing reservations; finalization re-reads the current eligible publication, with no fabricated seat when absent/canceled/expired. Historical legacy entitlements remain intact and paid access is never granted. No implicit publication/backfill. The two held funnel/publication migrations require separate promotion/production approval. See FREE_SESSION_FINAL_FLOW_IMPLEMENTATION.md.

### Independent campaigns and permanent links — locally approved 2026-11-26

No one-campaign-per-class limit. Targeted new registrations use campaign class/section; configured fields are read-only, unconfigured fields require normal valid choices. Existing saved profiles remain unchanged by campaign participation. Single-section and Toutes campaigns retain existing semantics. Canonical/historical slugs stay permanently owned by one campaign, even inactive; rename-back is allowed only by that owner. Redirects use current same-site canonical path and no-store temporary responses. No paid enrollment is granted. Held migration and verification: FREE_CAMPAIGN_FLEXIBILITY_IMPLEMENTATION.md.

### Session-shape compatibility — 2026-11-26, local validation

Standard course, any_selected relationship audiences and course-less free-campaign occurrences must coexist. Repairing storage shape never grants course/offer access. Existing OR authorization, explicit free reservations, paid isolation, Zoom references and confirmed payment terms remain unchanged. See SESSION_MIGRATION_COMPATIBILITY.md.

### Free-session funnel — locally approved 2026-11-26

Guest quiz precedes signup; server scoring uses frozen questions and campaign thresholds (default 50/80). No invented topic or attendance claims. Verified users reserve exact dates; result reuse requires admin permission. Existing users retain profile/acquisition source; paid enrollment is never granted. Guest capabilities last two hours and verified-registration claims 48 hours; expiry does not block account creation. Submitted results and ownership are immutable; occurrence audit is append-only. See FREE_SESSION_FUNNEL_IMPLEMENTATION.md.

### Shared-course session eligibility — owner requested 2026-11-25

For an older course-linked session, active paid access to that same course through another linked offer (annual or monthly) qualifies even if the session names a different primary offer. Active timed course snapshots qualify independently of later offer edits. This supersedes the legacy exact-primary-offer restriction for these shared-course students. Explicit selected-student audiences still restrict access; cancelled sessions and expired, revoked or not-yet-started grants remain unavailable. Course/offer associations alone never grant access. Offer-only multi-audience sessions and free-campaign participant rules are unchanged. No purchase, enrollment or expiry is modified.

### Custom installment amounts and deadline buffer — approved and implemented locally 2026-11-25

- Optional independent custom amounts for 2/3 payments must be positive and sum exactly to the offer price. The first custom amount must meet the configured minimum; conflicting plans are rejected, never silently changed. Missing plans retain equal splitting; one-payment checkout remains full remaining price.
- Automatic dates default to evenly spaced coverage-based installments; final later installment is due at least one calendar month before the inclusive annual cutoff. Month-end clamps safely. Admin may choose explicit day offsets, checked against the same buffer for each new quote. Insufficient time requires full payment and a new explicit quote.
- Approved example: 1 December to 31 May inclusive => Dec 1 / Feb 1 / Apr 1 for 3 payments, Dec 1 / Mar 1 for 2. Eligible credit still applies earliest first. Monthly source exclusion and original source debt remain unchanged.
- Confirmed schedules, historical NULL deadlines, grants and debts are immutable under offer-policy edits. No automatic suspension, wallet debit or debt cancellation. Details: CUSTOM_INSTALLMENT_AMOUNTS_PLAN.md.

### Unified LIVE reminders — owner approved 2026-11-25

- Join window is FIVE minutes before scheduled start until scheduled end, excluding completed/cancelled sessions. This supersedes the former ten-minute rule. Backend metadata is the frontend timing source.
- One upcoming and one LIVE reminder may appear per session occurrence/student/browser. Showing the reminder records the phase to avoid repeated navigation interruptions. Browser storage reset/other device can show it again; reschedule acknowledgments remain database-persistent.
- Manual calendar access always remains. LIVE then joinable upcoming precede reschedule notices, which remain pending until acknowledged. Critical forms/dialogs defer automatic interruption. Manual finish immediately blocks server joins; remote UI notices the change on the next authorized status check.

### Important session notification acknowledgment — 2026-11-25

- Future rescheduling creates one existing bell row per currently entitled student, enriched for important popup display. Acknowledging popup (X, Escape, understood or calendar) persists independently of reading/deleting the bell notification.
- Current entitlement and session relevance are rechecked. Suppress outdated, cancelled, finished/started, deleted and superseded reschedules. Later reschedule produces a new popup; retry of the same schedule does not. Backdrop does not dismiss; interruption/navigation without saved acknowledgment leaves it pending. Failed acknowledgment remains retryable. Dates use Africa/Tunis without visible timezone suffix.

### Notification copy and timezone labels — 2026-11-24

- Rescheduling notifications display session title and new date/time only; omit prior schedule. Existing stored messages may be simplified at display time without changing history. Visible timezone suffixes are omitted throughout admin/student interfaces; date calculations continue to use Africa/Tunis. Notification icons are selected from fixed safe categories.

### Manual live completion — 2026-11-24

- Admin may mark a started Synta live session completed before its nominal end. This closes new platform joins and permits replay metadata edits immediately, without changing scheduled duration/Zoom identity or publishing unfinished media. Admin must separately end the meeting for all in Zoom. Recording processing/delivery remains event-driven with manual publication.
- Upcoming session title, description and course associations may be edited locally; use the dedicated reschedule action for future time changes. No automatic title conversion or historical access change.

### Upcoming session rescheduling — 2026-11-24

- Admin can reschedule one future, scheduled session to another future date/time in Africa/Tunis. Other sessions sharing the Zoom meeting are unchanged. Affected currently entitled student accounts receive one in-app notification naming the old and new date; overlapping audiences do not duplicate recipients. Retry of the same confirmed date does not notify again.
- Finished/cancelled/in-progress sessions cannot use the reschedule action. Access rights and replay records do not change. External provider failure rolls back local changes and notifications.

### Finished replay administration — 2026-11-24

- Renaming an upcoming session also renames its Zoom meeting; a Zoom refusal cancels the change. In a series sharing one no-fixed-time meeting, the Zoom title follows the next upcoming session and there is no Zoom date to change.
- Administrators may correct finished manual or Zoom-linked session title, past scheduled date/time, duration, description and associated courses through the existing popup. This changes platform presentation; Zoom occurrence identity and cloud originals remain unchanged. Multi-audience offer and invitation rules remain intact.
- **Sharing a legacy replay with more courses (owner request 2026-12-09):** Admin → Séances Live → Gérer la séance → Détails → Modifier shows the existing multi-course picker for an eligible legacy replay. Courses are labelled with their class/branch.
  - Choosing more than one course converts the replay, in the same transaction, to the existing multi-course policy (`any_selected`, links in `live_session_courses`).
  - Nothing is copied: the same row, recording, R2 file, Zoom identity, resources and viewing history are kept.
  - Students of every selected course (active enrollment or timed grant) can watch. For the original course this is exactly the same access as before.
  - Removing a course later removes only its link.
  - **Eligible:** the multi-course feature is on (`LIVE_MULTI_AUDIENCE_ENABLED` + schema); the replay is finished; the original course stays selected; and there is no offer, chosen-student list, invitation, extra offer or free-session campaign.
  - **Restricted or unfinished replays:** refused (409). They keep the single course selector, which still moves the replay as before, and the reason is shown.
- **Partager le replay** gives students with current access to selected published courses access to a finished private recording in those courses. It grants no meeting, invitation, resource, lesson, offer or enrollment rights. Links reference the approved recording and its approved published parts. Removing a share stops new signed links for that course. Previously issued R2 links expire in up to one hour.
- Removing one finished session marks it cancelled locally, removing its student calendar/replay visibility and authorization while preserving storage and recording history. Upcoming/live and whole-series cancellations retain their existing provider confirmation behavior.

# BUSINESS_RULES.md — Synta Academy

> **Last audited:** 2026-11-05  
> **Status legend:**  
> ✅ **IMPLEMENTED** — Verified in source code  
> ⚠️ **PARTIALLY IMPLEMENTED** — Logic exists but incomplete or inconsistent  
> ❌ **NOT IMPLEMENTED** — No code found  
> ❓ **NEEDS CLARIFICATION** — Business decision not documented anywhere

---

## Launch Scope (owner decision, 2026-11-20)

| In scope for the first teaching launch | Deferred (documented, not developed now) |
|---|---|
| Tunisian lycée students with the existing registration | University students and other audience types |
| Admin creates and manages offers containing several courses | WhatsApp integration |
| Courses as chapters, lessons, video replays and quizzes | XP, badges and ranks — freeze lifted by the owner on 2026-12-06 for the learning engine (BR-35); built phase by phase, XP/ranks not before Phase 2 |
| Admin schedules Zoom sessions for eligible students; they appear automatically on the student Dashboard and Calendar | Major architectural redesigns |
| Students access their purchased courses and learning materials | Code Pratique Web mode |
| Clean, fast mobile and desktop student experience; Admin and Student data stay in sync | Remaining learning-progress work (resume next lesson) — paused |

Rules below that belong to deferred areas stay as documented but must not receive development time until the owner lifts the launch freeze.

---

## 1. User Roles

### BR-00: Course Content Reuse

Administrators may add historical replays to one course with the original completed date/time in Africa/Tunis. No Zoom meeting is created. Existing active course access controls apply; historical dates do not grant or extend access. Course catalogue viewers may see only the title/date/duration of course-wide historical replays as locked entries. Offer-specific and individually restricted replay metadata is excluded from this preview; playback and attachments still require authorization. Links or uploaded video and optional resources use existing student playback and resource authorization.

Admin Courses and Offers filters organize existing records by class and branch without modifying student eligibility. Course filters use existing linked-offer targeting (class and branch on the same offer); unlinked courses remain visible and clearly labeled. Default lists include all records and inactive offers. Filters are remembered per page in the same browser tab.

Course descriptions preserve their stored text. Cards show normalized plain text with Markdown syntax removed and a three-line CSS preview; details support safe bold, italic, paragraphs and lists for the complete description. Raw HTML, links and images are not enabled in description Markdown.

| Behavior | Status | Evidence |
|----------|--------|----------|
| One educational module can be included in multiple courses | ✅ | `course_modules` join table; legacy course placements are backfilled by migration |
| A module can have a separate display order in each course | ✅ | `course_modules.order_index` |
| One course can be linked to multiple offers; a matching student can see it through any linked offer | ✅ | Admin course editor submits multiple `offers_ids`; `offer_courses` stores the course/offer links; catalog visibility uses an `EXISTS` match |
| Course access is granted by enrollment in a course that includes the lesson's module | ✅ | `checkLessonAccess()` joins enrollments through `course_modules` |
| Admin interface/API can attach an existing module to another course | ✅ | Admin course chapter manager uses `course_modules` |
| Admin can attach multiple supported teaching resources to a lesson in one resource area | ✅ | Course chapter manager accepts multiple files through learning_resources; legacy lesson PDFs remain visible; student resource endpoint returns signed links only to entitled students |
| Admin can upload a live replay for a session | ✅ | Admin API signs R2 uploads; live session endpoint signs private replay keys for entitled students |
| Students only see replays for active course/offer enrollment | ✅ | Live course, upcoming, and replay APIs check enrollment expiry and offer association |
| Admin can place three-question quizzes between lessons with five interactive question styles | ✅ | Admin chapter quiz builder stores structured content; students play the quiz through authenticated lesson content |
| Admin can attach multiple code/practice files to lessons and live sessions | ✅ | Admin supports multi-file selection; authenticated course lesson and replay flows render the associated signed downloads |
| Students can download lesson practice files or open Python exercises in Code Pratique | ✅ | Lesson access or live-session enrollment is checked before the authenticated server reads a Python attachment into the editor; downloads retain signed resource URLs |
| Lesson resources support common documents, slides, spreadsheets, images, code, notes, and ZIP files | ✅ | Admin upload API validates the supported extension and MIME-type allowlists; downloads and PDF previews use private signed R2 URLs |
| Session replays play in the course and show their associated practice files | ✅ | Course live-session endpoint returns entitled replay URLs and signed session resources; replay and lesson share the in-page player and course sidebar |
| Offer-linked courses are shown only to students matching the offer's class and branch targets | ✅ | `GET /api/courses` and `GET /api/courses/:courseId` enforce active offer targeting; active enrollments remain visible |
| Courses with no offer association remain open for discovery and free-course enrollment | ✅ | Catalog and course detail APIs allow published courses with no `offer_courses` mapping |

> Offer access remains course-based through `offer_courses` and enrollments. Reusing a module does not change payment or entitlement rules.

### BR-01: User Roles
Four roles exist: `user` (student), `teacher`, `staff` (employee) and `admin`.

| Behavior | Status | Evidence |
|----------|--------|----------|
| Default role on registration is `user` | ✅ | `auth-api.js`: INSERT with role='user' |
| Admin access is granted by an authorized operator | ✅ | Set the account role directly in PostgreSQL or configure `ADMIN_EMAILS`. |
| Admin can be set via `ADMIN_EMAILS` env var | ✅ | `requireAdmin.js` |
| A teacher manages the content and live sessions of their assigned courses only; accounts and courses are set by the admin | ✅ | `routes/teacher.js`, `routes/admin-teachers.js` |
| A chapter also used in a course that is not theirs is read-only for a teacher | ✅ | `services/teachers.js` |
| A teacher publishes the Zoom replay of their own past sessions after watching it (owner request 2026-12-26); unmatched recordings, deletion, retry, course sharing and Zoom cleanup stay with the admin | ✅ | `routes/teacher.js`, `tests/teacher-space.test.js` |
| « Mes séances » uses the admin's cards, tabs and « Gérer la séance » pop-up, limited to replay, resources, title and description, postpone, cancel, and « Terminer » once started (owner request 2026-12-26) | ✅ | Course, offers, students, reminder e-mails, deletion of recordings and Zoom cleanup are not shown and stay refused by the server |
| Everywhere in the teacher space and in « Enseignants », a course is shown with its class (« Bac Info — Algorithme »), taken from its « Public cible »; sessions and chapters are grouped by class and course (owner request 2026-12-26) | ✅ | `public/admin/js/course-labels.js` `byClass`; a course without « Public cible » shows « Classe à définir » |
| The admin may choose one teacher per free session (optional, changeable, old campaigns included). That teacher sees all its dates with a « Gratuite » label and its classes, and may launch, finish, add files and publish the replay. Dates, title, classes, link, quiz and bookings stay with the admin; the teacher sees only the number of bookings (owner request 2026-12-26) | ✅ | `free_sessions.teacher_id`, `services/teachers.js`, `routes/session.js` |
| « Mes séances » shows the teacher's next session in a large card on top; « Lancer la séance » appears only on the day (or within the hour), and « Ouvrir la salle en avance » stays in Gérer → Détails (owner request 2026-12-26) | ✅ | `public/js/teacher-space.js` `canLaunch`; display only, the server still accepts any session not ended |
| Teachers never access payments, offers, prices, course publication, free previews or students | ✅ | `tests/teacher-space.test.js` |
| Sessions reserved for an offer or chosen students can be hosted, not moved or cancelled, by the teacher | ✅ | `services/teachers.js` |
| An employee (`staff`) has one job = a fixed list of permissions; anything not listed is refused. Accounts, job and classes are set, deactivated and deleted by the admin only (owner request 2026-12-28) | ✅ | `services/staff.js` `STAFF_JOBS`, `routes/admin-staff.js` |
| Job « Appels »: reads active students of the chosen classes with the offers for their class, and adds notes signed with the account's name. Never changes a student, never edits or deletes any note, never sees balances, payments or receipts | ✅ | `routes/staff.js`, `tests/staff-space.test.js` |
| Employees read every note of the students they follow, including the admin's (owner approval 2026-12-28) | ✅ | `services/staff.js` |
| Deleting an employee keeps their notes and their name | ✅ | `routes/admin-staff.js` |
| No `parent` role exists | ✅ (gap) | — |

> Answered by the owner on 2026-12-26: teachers have their own role and space (/enseignant).

---

## 2. Student Registration Lifecycle

### BR-02: Standard Registration (Email/Password)
| Behavior | Status | Evidence |
|----------|--------|----------|
| Student registers with email, password, name, phone, class, branch | ✅ | `auth-api.js` POST /api/auth/register |
| New passwords must be ≥ 8 characters and ≤ 72 bytes (raised from 6 on 2026-12-04; existing passwords still log in) | ✅ | `utils/passwordPolicy.js` — register, password reset, free-session account, admin reset |
| Email is lowercased before storage | ✅ | `auth-api.js` |
| Duplicate email is rejected (409) | ✅ | `auth-api.js` |
| Verification email is sent on registration | ✅ | `services/email.js` via Resend |
| ~~Student cannot log in until email is verified~~ — replaced 2026-12-06 (owner decision: the confirmation step was losing new students) | ✅ | Sign-up starts a session right away and login no longer checks `email_verified`. Students can browse, follow free courses and lessons, use Bugi and Code Pratique without confirming. |
| Confirmed e-mail required for money actions and paid lives (2026-12-06) | ✅ | `requireVerifiedEmail` (`services/account-status.js`) on `POST /api/purchase/course`, `/api/purchase/offer` (wallet and timed), offer-upgrade confirm, installment payment, and `POST /api/user/transactions` (deposit). Response: 403 `EMAIL_NOT_VERIFIED`. Price quotes stay open. `GET /api/live/:id/join` never gives the Zoom link to unconfirmed students: it returns to the calendar, which opens the « Confirme ton e-mail » pop-up (2026-12-27; opened directly on the page from « Rejoindre la séance »), except free-session campaign lives (already optional confirmation). |
| Unconfirmed students see a « Confirme ton e-mail » banner | ✅ | `partials/header.ejs` template + `public/js/email-confirm-banner.js`, at the top of each app page (not Code Pratique); « Renvoyer le lien » uses `POST /api/auth/verification/reminder` (signed-in account only). It can be hidden for the browser session. |
| New students see a « Bienvenue » sheet on the dashboard (2026-12-06) | ✅ | Shown when the student account is under 14 days old and has no `lesson_progress` row (`services/student-welcome.js`). It points to ONE first lesson they can really open (not a quiz): a free preview lesson (« Gratuit » switch, `lessons.is_preview`) or a lesson of a course they are enrolled in, the same rule as the lesson access check. A course marked free (`courses.is_free`) does not count without enrollment. Ranking: school course matching their class/branch (`course_audiences`, multi-class courses supported), then enrolled, then newest course, then chapter order. Main button, in order: « Commencer ma première leçon » (an open lesson exists), else « Réserver ma séance gratuite » (a free campaign session targets them, see BR-17), else « Voir les cours de ma classe ». « Voir les prochains lives » is a secondary link shown only when an upcoming session exists for them (joinable, or visible-locked via `/api/live/discover`); a locked premium session is never the main button. Informatique branches (2ème–Bac) also get « Poser une question à Bugi » and « Essayer Code Pratique » (Bugi is the Python tutor inside Code Pratique). Closing it or following a link hides it in that browser (localStorage); opening a first lesson hides it everywhere. A per-account « closed » flag needs the HELD migration `202612060002_welcome_dismissed.sql` (not applied, not used by code). |
| Student can resend verification email | ✅ | `POST /api/auth/resend-verification` |
| Verification token expires in 24 hours | ✅ | `generateVerificationToken()` |
| French signup separates account information and learning profile | ✅ | Two-step form. School year and section use existing schema values; independent learners use other/other. |
| Profile selections and Tunisian phone numbers are validated on the server | ✅ | Shared learnerProfile validation for email signup and Google onboarding. |

### BR-03: Google Sign-In Registration
| Behavior | Status | Evidence |
|----------|--------|----------|
| Student can sign up / sign in with Google | ✅ | `google-auth.js` |
| Google accounts are pre-verified (no email verification needed) | ✅ | `google-auth.js`: email_verified=true |
| Google login can link an existing email/password account | ✅ | A verified Gmail or Google Workspace address can link an account without a Google identity. Previously linked accounts are matched by Google subject. |
| Google users must complete phone/class/branch onboarding | ✅ | `google-auth.js`: needsOnboarding check |
| `GET /auth/complete-profile` redirects to dashboard if already complete | ✅ | `pages.js` |

### BR-04: Placement Quiz Session (Onboarding Alternative)
| Behavior | Status | Evidence |
|----------|--------|----------|
| Student can register for a placement quiz session | ✅ | `POST /api/session/register` returns the same generic response for valid addresses. A confirmation email enables the quiz for new users. Existing accounts use login. |
| Returning students (same email) resume their session | ✅ | `session.js`: check existing |
| Student submits answers to placement questions | ✅ | `POST /api/session/submit` |
| Score determines tier: explorer (<50%), challenger (50-79%), elite (≥80%) | ✅ | `computeTier()` in `session.js` |
| Perfect score → `group = 'advanced'`, otherwise `'beginner'` | ✅ | `session.js` |
| Student sets password to activate account | ✅ | Requires email verification, completed quiz and a single activation. Existing user credentials are never overwritten. |
| Session registrations are linked to `users` table via `auth_user_id` | ✅ | Activation sets the link and creates the verified account in one transaction. |

### BR-04b: Free-session campaigns (owner-approved 2026-11-25)
| Behavior | Status | Evidence |
|----------|--------|----------|
| Several campaigns, each with its own link, title, description, subject, class/branch, quiz, schedule, Zoom meeting and on/off switch | ✅ | `free_sessions`; admin page `admin/pages/free-session.html` (« Configuration de la Session ») |
| `/session` keeps working and serves the default campaign; others are `/session/<slug>`; slugs are unique and reserved words are refused | ✅ | `routes/pages.js`, `validateCampaign()` |
| New students use the existing e-mail-verified flow; the account is created in `users` with the campaign class/branch and `signup_source = 'free_session'` | ✅ | `POST /api/session/set-password` |
| Logged-in students take the quiz only; class, branch and signup source are never changed; one result per campaign | ✅ | `POST /api/session/member/submit` |
| Students can take part in several campaigns; each participation keeps its score and level | ✅ | `free_session_participants` |
| Zoom is created/rescheduled/cancelled from the campaign page through the existing Zoom client; free sessions are hidden from and locked in Gestion des Séances Live | ✅ | `syncCampaignZoom()`, `rejectFreeSession` in `live.js` |
| Only participants see and join the session; the existing dashboard card, calendar popup, join endpoint and 5-minute unlock apply; reschedules send the existing « Séance reportée » notice to participants only | ✅ | `liveSessionAccess()` |
| Admin student list shows a « Séance gratuite » badge (original source + campaigns joined) and filters: via free session, existing students who joined, several campaigns | ✅ | `GET /api/admin/students?sourceFilter=` |
| Questions with answers are hidden instead of deleted, so past results stay readable | ✅ | `DELETE /api/session/admin/questions` |
| **Simple reservation (owner request 2026-12-08):** a signed-in free or premium student books the published date in one click with their own account. No quiz, no registration form; class, branch, signup source, balance and paid access are never changed | ✅ | `POST /api/session/member/book`, `GET /api/session/member/booking` |
| Booking eligibility = campaign class, then allowed sections (or the single section). Other classes get a clear refusal (`reason: audience`); missing class/section asks for profile completion (`profile_incomplete`); admins cannot book | ✅ | `campaignAudienceMatches()` in `services/free-campaigns.js` |
| One reservation per student and date (concurrent clicks give one row); a cancelled reservation is not revived; no published date = nothing booked | ✅ | `free_session_reservations` PK, `bookFreeSession()` |
| Visitors reserve by creating a normal account (`/register?next=/session/<slug>?reserver=1`) or logging in; on return the page books automatically. The quiz is optional (signed-in students only) and never blocks reservation or joining. Earlier guest results and e-mail links still finish through the preserved registration step | ✅ | `views/pages/session/index.ejs`, `public/js/session.js` |
| Calendar/dashboard: bookable free sessions are labelled « Gratuite » and book in place from the calendar popup; booked ones show « Gratuite · place réservée » and the normal Join button (5-minute rule unchanged) | ✅ | `live-session-popup.js`, `services/live-discovery.js` |

> ❓ **NEEDS CLARIFICATION:** The `beginner`/`advanced` group assignment from the placement quiz currently has no effect on course access or live session access. Is this intentional?

---

## 3. Authentication Rules

### BR-05: Session Management
| Behavior | Status | Evidence |
|----------|--------|----------|
| Access token lasts 1 hour | ✅ | `services/sessions.js`: `ACCESS_TTL_MS` |
| A signed-in student stays signed in while active: normal sessions renew silently with a 30-day inactivity window and a 90-day absolute cap (owner decision 2026-11-26; previously 14-day idle / 30-day cap; requires refresh-token migration) | ✅ | `services/sessions.js`: `REFRESH_IDLE_MS`, `SESSION_MAX_MS` (2026-11-20, Batch 2B) |
| A student who forgot their password receives an emailed reset link (valid 1 hour, single use). The request page never reveals whether an account exists. Completing a reset confirms the email address | ✅ | `routes/auth-api.js` forgot/reset endpoints, `services/password-reset.js` (2026-11-26) |
| Any password change (student reset or admin change) logs the account out of every device; a reset also emails a "password changed" notice | ✅ | `revokeAllUserSessions` in `services/sessions.js` (2026-11-26) |
| A student is never hard-deleted when they have a balance, debt or any payment/transaction/installment/grant/upgrade/paid-enrollment history; the admin deactivates instead. Deactivation blocks sign-in and spending and keeps every record | ✅ | `services/account-status.js`; every authenticated request re-checks the account (`middleware/requireAuth.js`), so access ends immediately even with a valid token (2026-11-26) |
| A deposit request is 0.01–1500 DT (`DEPOSIT_MAX_AMOUNT`), two decimals max, known payment method, reference 3–64 chars, description ≤ 200 chars; at most 5 pending per student (`DEPOSIT_MAX_PENDING`); duplicate references and double submissions are refused. The wallet is credited only when an admin confirms | ✅ | `services/deposit-requests.js` (2026-11-26) |
| Bugi tutoring uses the saved lycée class and section with dated curriculum guidance. Shared concepts are taught at that level. Faculté and independent students can ask about any computing topic. | ✅ | `services/bugi-curriculum.js` |
| Bugi daily questions per Africa/Tunis day: 15 (`BUGI_DAILY_LIMIT_BUGI`, owner decision 2026-11-26, was 30) for students holding a currently valid offer with « Inclure le tutorat Bugi » (active timed grant, or completed purchase with live course access and no refund/cancellation); 3 (`BUGI_DAILY_LIMIT_FREE`) for everyone else, including expired/revoked offers. Several offers never add up. A purchase raises the limit without resetting the day's usage. Failed answers are not counted | ✅ | `services/bugi-quota.js` (2026-11-26) |
| Shared Gemini budget (free API tier): platform-wide `BUGI_GLOBAL_DAILY_LIMIT` (200/Tunis day) and `BUGI_GLOBAL_PER_MINUTE` (8/rolling minute); free students may use only `BUGI_FREE_SHARE_PERCENT` (20%, owner decision 2026-11-26) of each, Bugi-offer students the rest. A refused question is not charged to the student. When Gemini reports its quota exhausted, Bugi pauses for the provider's retry delay and answers kindly | ✅ | `services/bugi-quota.js`, `routes/ai-api.js` (2026-11-26) |
| Refresh token auto-renews access token when it expires, on any page or API request, with no client-side code | ✅ | `sessionRenewal` in `middleware/requireAuth.js`, mounted in `server.js` (2026-11-20). Active only after `database/pending-migrations/202611200001_create_refresh_tokens.sql` is approved and applied; until then sessions last one hour and the 2A expiry handling applies |
| Each refresh token works once. Reusing an old token more than 20 seconds after it was exchanged ends every session from that sign-in | ✅ | `rotateRefreshToken` in `services/sessions.js` |
| Session cookies are HttpOnly, Secure in production and `SameSite=Lax`, so links opened from WhatsApp or email keep the student signed in (owner decision 2026-11-20) | ✅ | `services/sessions.js` `cookieBase()` |
| Refresh tokens issued before Batch 2B are accepted once and converted, so nobody is logged out by the release | ✅ | `rotateRefreshToken` legacy branch |
| Logout clears both cookies and revokes the refresh token on the server | ✅ | `POST /api/auth/logout` → `revokeRefreshToken` |
| Admin "log in as student" sessions never renew; they end after one hour and keep the 5-minute warning | ✅ | `GET /api/auth/magic-login` → `startSession(..., { renewable: false })` |
| An expired or missing session on a student page sends the student to `/login?next=<page>`; after login they return to that page. Only `/dashboard` and `/app/...` destinations are accepted | ✅ | `utils/returnPath.js`, `requireAuth`, `/login`, `auth-entry.js`, `google-auth.js` (2026-11-20) |
| The login page says « Ta session a expiré » when the access token is invalid, or missing while the refresh cookie is still present; otherwise it says « Connecte-toi pour accéder à cette page. ». With Batch 2B this happens only when renewal is refused (expired, revoked or reused refresh token) or unavailable | ✅ | `requireAuth`, `views/pages/auth/login.ejs` |
| While studying, an API 401 opens one « Session expirée » dialog with no automatic navigation. The banner 5 minutes before expiry appears only for sessions that cannot renew | ✅ | `public/js/session-guard.js`, `head.ejs` (`sessionRenewable`) |
| Lesson-progress and quiz-answer saves that fail with 401 are kept in the tab and replayed once after re-login, only for the same student and only within 6 hours | ✅ | `public/js/session-guard.js` |
| Admin can log in as any student (magic login) | ✅ | `GET /api/auth/magic-login?token=` |
| Magic login tokens expire in 5 minutes | ✅ | `admin-api.js`: expiresIn: '5m' |
| Magic login is logged/audited | ❌ | No audit trail |

---

## 4. Course Catalog Rules

### BR-06: Course Visibility
| Behavior | Status | Evidence |
|----------|--------|----------|
| Only `is_published = true` courses are visible to students | ✅ | `courses.js` WHERE is_published=true |
| Admin can see all courses (published + unpublished) | ✅ | `admin-api.js` no published filter |
| Courses can be categorized (bac-info, bac-math, etc.) | ✅ | `category` field on courses |
| Courses can be filtered by category and level | ✅ | `GET /api/courses?category=&level=` |

### BR-06a: Empty course (« Les leçons arrivent bientôt ») — owner correction 2026-12-09

- **Empty course:** a published course is empty only when it has **no chapter** and **no published replay**. A course with either is never shown as empty.
- **Chapter:** a chapter placed in the course (`course_modules`). There is no chapter publication flag; a chapter counts even before its first lesson.
- **Published replay (corrected 2026-12-30):** the rule used by the course page's replay previews (`routes/courses.js` `publishedReplayCondition`, shared by both): a past session, not cancelled, with a non-empty `replay_url`. Zoom replays and replays linked to an offer count. Sessions reserved for chosen students (`audience_student_ids`) and free-session campaigns do not. A student without access sees only the title, date and duration, with « Voir les offres pour accéder ».
- **Replay the student can watch:** a completed session with a replay the student has access to (Zoom recording, offer session) counts as a replay too.
- **Planned lives (owner request 2026-12-30, replaces 2026-12-26):** a course with only planned lives opens for every student who can see it. The card says « 2 séances live à venir », the page adds the date of the next one and the offers button; the title and link of a séance stay hidden without access. Cancelled, finished, reserved (`audience_student_ids`) and free-session lives do not count (`upcomingLiveCondition`).
- **Empty course card:** keeps the « Les leçons arrivent bientôt » card, with no action when there is no planned live either. Other cards keep their design and actions (Commencer / Continuer / Revoir / Découvrir le cours).
- **Unchanged:** access, enrollment and publication rules. Replay-only courses open normally; their replays are listed without any media URL.
- **Shared replays (2026-12-09):** a replay shared through `live_session_courses` counts as published for each linked course.
- **Evidence:** `tests/course-catalog.test.js` « empty-course rule (BR-06a) » covers the four combinations, through the API and on the cards.

### BR-07: Free Courses
| Behavior | Status | Evidence |
|----------|--------|----------|
| `is_free = true` courses can be enrolled without payment | ✅ | `enrollment.js` free-enroll endpoint |
| Free courses bypass balance check | ✅ | `purchase.js` early return for is_free |

### BR-08: Preview Lessons
| Behavior | Status | Evidence |
|----------|--------|----------|
| `is_preview = true` lessons are accessible without enrollment | ✅ | `content.js`: hasAccess = lesson.is_preview |

---

## 5. Enrollment Rules

### BR-09: Enrollment Mechanics
| Behavior | Status | Evidence |
|----------|--------|----------|
| One enrollment per user per course (UNIQUE constraint) | ✅ | `enrollments` UNIQUE (user_id, course_id) |
| Enrollments can expire (`expires_at`) | ✅ | Schema has expires_at; checked in access control |
| NULL `expires_at` = lifetime access | ✅ | `checkLessonAccess()` SQL |
| Enrollment can be linked to an offer (`offer_id`) | ✅ | Schema supports it |
| Admin can manually enroll student in an offer | ✅ | `POST /api/admin/student/:id/enroll-partial` |
| Enrolling in an offer enrolls in all associated courses | ✅ | `admin-api.js` and `purchase.js` |
| When a new course is added to an offer, existing offer students are auto-enrolled | ✅ | `admin-api.js` retroactive enrollment. Since 2026-11-30 also for monthly/annual (timed) offers: every non-revoked, not-yet-expired grant of the offer gets the course until that grant's own expiry. Course access requires a current offer_courses link, including for earlier purchases. Removing a link suspends access through that offer without deleting purchase, grant or progress history. Re-saving a course in admin re-applies the rule (idempotent). |

### BR-10: Course Access Control
| Behavior | Status | Evidence |
|----------|--------|----------|
| Access to lesson content requires active enrollment | ✅ | `content.js` + `checkLessonAccess()` |
| Access check traverses lesson → module → course → enrollment | ✅ | SQL JOIN in `checkLessonAccess()` |
| Expired enrollments are denied access | ✅ | `expires_at > NOW()` check |
| An expired permanent enrollment does not block re-purchase or free re-enrollment; checkout reactivates the existing row (owner-approved 2026-11-14) | ✅ | `purchase.js` `/course`, `enrollment.js` `/enroll` and `/free-enroll` |

---

## 6. Financial System Rules

### BR-11: Internal Wallet
| Behavior | Status | Evidence |
|----------|--------|----------|
| Each student has an internal balance (TND) | ✅ | `users.balance` field |
| Students can deposit funds by submitting a transaction with proof | ✅ | `POST /api/user/transactions` with receipt |
| Payment receipt is uploaded to Cloudflare R2 | ✅ | `user-api.js` R2 upload logic |
| Admin must confirm deposit before balance is credited | ✅ | `POST /api/admin/payments/:id/confirm` |
| Admin can reject a deposit with an optional reason | ✅ | `POST /api/admin/payments/:id/reject` |
| Balance is credited atomically with confirmation status update | ✅ | Transaction + row lock in admin-api.js |
| Double-confirmation is prevented (status check before processing) | ✅ | `if (tx.status !== 'pending')` guard |
| Admin can correct the confirmed amount | ✅ | `req.body.amount` override in confirm endpoint |

### BR-12: Course Purchase (Balance Deduction)
| Behavior | Status | Evidence |
|----------|--------|----------|
| Student can purchase a course by deducting from balance | ✅ | `POST /api/purchase/course` |
| Balance is checked atomically (FOR UPDATE lock) | ✅ | `purchase.js` |
| Insufficient balance is rejected | ✅ | `purchase.js` |
| Purchase creates enrollment and transaction record | ✅ | `purchase.js` |
| Legacy enrollment cannot authorize a paid purchase | ✅ | Paid requests to `/api/enrollment/enroll` return 403. The wallet course endpoint ignores payment references and client prices. |
| Course purchase requires a valid cookie JWT and uses the authenticated user's ID | ✅ | `purchase.js`: `authApiMiddleware`; `req.user.id` |

### BR-13: Offer Purchase (Balance Deduction)
| Behavior | Status | Evidence |
|----------|--------|----------|
| Student can purchase an offer bundle at fixed price | ✅ | `POST /api/purchase/offer` |
| Offer purchase enrolls in all associated courses | ✅ | `purchase.js` |
| Repeated active offer purchases do not debit again | ✅ | User row lock, durable offer payment record and partial unique index. The authenticated user/offer pair is the idempotency key. Repeat requests return success with `alreadyPurchased`. |
| Offer benefits are independent of course ownership | ✅ | Each new purchase or admin installment grant has its own `payments` row. Overlapping offers share a course enrollment. |
| Legacy offer enrollments preserve existing access | ✅ | Active `enrollments.offer_id` remain a fallback unless an explicit revoked payment exists. Historical charges without reliable offer IDs require operator review. |
| Offer sale dates do not expire purchased access | ✅ | Checkout enforces sale dates. Access follows active grant status and course enrollment expiry. Refund/cancellation operations must revoke the offer grant and evaluate course entitlement separately. |
| Offer purchase requires a valid cookie JWT and uses the authenticated user's ID | ✅ | `purchase.js`: `authApiMiddleware`; `req.user.id` |

### BR-14: Partial / Installment Enrollment (Admin Only)
| Behavior | Status | Evidence |
|----------|--------|----------|
| Admin can enroll student with partial payment (tranche) | ✅ | `POST /api/admin/student/:id/enroll-partial` |
| An admin chooses the first payment freely; a student must respect the offer's minimum | ✅ 2026-12-25 (owner decision) | Any amount above 0 and up to the price, below or above the minimum, on every offer type, with up to 3 payments on annual offers. The price does not change: the rest stays owed and is split equally over the later installments. Student routes ignore a custom amount and refuse an admin quote. |
| An unconfirmed installment draft follows the offer's current terms | ✅ 2026-12-25 | Refreshed when the admin selects the offer again (`createInstallment`). It holds no money or access. Confirmed arrangements keep their snapshot. |
| An active offer an admin cannot give to a student is shown with its reason | ✅ 2026-12-25 | `services/admin-offer-options.js`: class or section, sale dates, no course, already owned, feature disabled. |
| Remaining amount is tracked as `debt` on the user | ✅ | `users.debt` field |
| Admin can mark an external payment (cash, etc.) | ✅ | `isExternal` flag |
| Admin can collect debt payments | ✅ | `POST /api/admin/student/:id/pay-debt` |

---

## 7. Offer Rules

### BR-15: Offer Targeting
| Behavior | Status | Evidence |
|----------|--------|----------|
| Offers can be targeted to specific student classes | ✅ | `offers.target_classes` TEXT[] |
| Offers can be targeted to specific student branches | ✅ | `offers.target_branches` TEXT[] |
| Empty target arrays = visible to all | ✅ | Filter logic in `offers.js` |
| Targeting is enforced client-side (filter in API response) | ✅ | `offers.js` filter loop |
| Targeting is NOT enforced at enrollment time | ⚠️ | No check in purchase/enroll endpoints |
| Students cannot change their own class or section; only admins can (owner decision 2026-11-20) | ✅ | `PUT /api/user/me` updates only name and phone; profile selects are read-only |

### BR-16: Offer Validity
| Behavior | Status | Evidence |
|----------|--------|----------|
| Offers have `valid_from` and `valid_until` date range | ✅ | Schema supports it |
| Expired offers are hidden from listing | ✅ | `enrollment.js` offers endpoint: `valid_until > NOW()` |
| Admins see all offers and can change activation | ✅ | Admin list stays unfiltered. The status endpoint updates only is_active. |
| Inactive offers cannot be purchased as new offers | ✅ | Student checkout checks is_active. Existing payments and course enrollments remain valid under their existing rules. |
| Overview active offer count follows is_active | ✅ | The KPI counts enabled flags; sale dates remain separate checkout conditions. |
| Offer features (live_access, exams, community) are stored as JSONB | ✅ | `offers.features` |

---

## 8. Live Session Rules

### BR-17: Live Session Access
| Behavior | Status | Evidence |
|----------|--------|----------|
| Live sessions are linked to a course | ✅ | `live_sessions.course_id` |
| New OR sessions require at least one selected offer or course. Active access to any selected offer, active enrollment or timed grant to any selected course, or a session invitation permits joining, replay and session resources | ✅ locally, production held | Owner-approved rule; `access_policy='any_selected'`, association tables and shared `liveSessionAccess`. Invitations never create course enrollment. Existing legacy sessions preserve their policy. Creation requires `LIVE_MULTI_AUDIENCE_ENABLED=true` and migration 004 after 002. |
| Students must have access to a session to JOIN it, open its details, replay or resources | ✅ | `GET /api/live/upcoming`, `/session/:id`, `/:id/join`, replays and resources all use `liveSessionAccess`. Changed 2026-12-06: seeing a session no longer requires access (next row). |
| Premium sessions are visible but locked (owner request 2026-12-06) | ✅ locally, not deployed | `GET /api/live/discover` (`services/live-discovery.js`, JWT, students only, `no-store`): upcoming sessions (no premium date or count cap, excluding cancelled/completed) of courses the student's catalogue shows them (class/branch via `course_audiences`, multi-class), that `liveSessionAccess` does NOT open. Each lists the active, in-window offers targeting the student that would open it (`/app/offers?offer=ID`); without a matching sale offer, a published school course explicitly matching the year and section remains visible with a lock. Other sessions still require a matching offer. Returned fields: title, course, date, duration, public description (links and meeting codes stripped). Never a Zoom link, join path, replay or resource; `/session/:id` and `/join` still answer 404. Hidden: per-student private sessions (`audience_student_ids`) and OR sessions with no course or offer (invitation-only). Dashboard and Calendar show them with a lock and « Premium »; paid students see their sessions with « Inclus dans ton offre » and no sales button. The live reminder popup keeps using `/upcoming` only. |
| Free campaign sessions are offered to the students they target (2026-12-06) | ✅ locally, not deployed | Same endpoint, `access: 'free'`: active campaigns matching the student's class/branch that they have not joined, with the published (or next scheduled) date and a « Réserver ma place » link to the public `/session/<slug>` page. Booking itself is unchanged. |
| Purchase CTA placement exception | ⚠️ owner override 2026-12-06 | AGENTS.md keeps purchase CTAs out of learning pages; the owner asked for « Découvrir l'offre » on locked sessions in Dashboard and Calendar. It is contained in one helper (`pathLink` in `live-session-popup.js`, `/app/offers` or `/session` paths only) plus the dashboard row link to the Calendar, so a future Android build can hide it in one place. |
| Sessions can be restricted to a specific offer | ✅ | `live_sessions.offer_id` filter logic |
| A session can accept several offers: students with an active purchase of the primary offer (with course enrollment) OR of ANY additional offer can join (owner decision 2026-11-20) | ✅ code, ⏳ held migration | `live_sessions.additional_offer_ids`; `liveSessionAccess` in `utils/offerAccess.js`. Additional offers require a primary offer. Expired timed access and refunded purchases lose access. |
| Admin can grant individual students access to one session without any purchase (owner decision 2026-11-20) | ✅ code, ⏳ held migration | `live_sessions.granted_student_ids`; a grant bypasses the offer and audience checks for that session only, including its replay and files |
| Before migration `202611200002` is applied, the access rule is exactly the previous one and the new admin fields are refused (409) | ✅ | Startup column detection (`services/live-features.js`) |
| Admins can select one or more eligible students for a session | ✅ | A per-session audience further restricts the session, calendar entry, replay, and resources. Active course and optional offer enrollment are required. |
| Students get an e-mail when an offer becomes active and when an installment or debt payment is received (owner request 2026-12-25) | ✅ | `services/payment-emails.js`, after commit, never blocks the payment. Confirmed addresses only, production only. No e-mail for deposits, reversals, or external payments dated more than 7 days ago. |
| Postponing an upcoming session always tells the students who have access: platform notification + e-mail with the old and new dates, free sessions included (owner request 2026-12-25) | ✅ | `services/session-changes.js`. |
| Cancelling a session that is not over can tell the students who had access: platform notification + e-mail, with an optional message (owner request 2026-12-25) | ✅ | `services/session-changes.js`. Ticked by default in the admin window; a series sends one e-mail per student. Free-session dates always tell the registered students. Finished sessions and replay removal never do. |
| Admin can e-mail a reminder for one upcoming or current session (2026-12-25) | ✅ | « Envoyer un rappel » in the session popup, `routes/admin-session-reminder.js`. Manual, after a list and preview. Only active students with access to the session and a confirmed e-mail. Links to /app/calendar, never to Zoom. |
| Students can join, and get reminders for, only sessions they have access to | ✅ | `accessible` filter in `live.js`; locked sessions come only from `/api/live/discover` (above) |
| Students can see past sessions with replays | ✅ | `GET /api/live/replays` |
| Enrolled students can see all sessions for a course, including completed sessions waiting for a replay | ✅ | `GET /api/live/course/:courseId` (course and offer enrollment checked) |
| Course details separate chapters from live sessions and group sessions/replays by month | ✅ | Student course UI tabs and collapsible calendar-month sections |
| Course details live count matches the sessions shown to that enrolled student | ✅ | Count is derived from the authenticated course-session response; no random fallback |
| Admin can add or clear a replay URL after teaching | ✅ | `PATCH /api/live/:sessionId/replay` |
| `zoom_start_url` (host link) is never sent to students | ✅ | `live.js`: filtered from response |
| Admin host launch uses a protected page redirect | ✅ | Admin session JSON exposes only host-link availability. `GET /admin/sessions/:sessionId/host` requires `requireAdmin`. |
| Admin can schedule sessions (single or recurring) | ✅ | `POST /api/live/schedule` |
| Recurring sessions share one Zoom meeting ID | ✅ | Existing no-fixed-time recurring meetings retain their shared join link. |
| Admin can cancel a date or the remaining series | ✅ | `DELETE /api/live/:sessionId` cancels one local occurrence. `?series=true` cancels the remaining dates sharing its Zoom ID. Cancelled rows and resources remain stored. |
| Shared Zoom meetings remain available for other active dates | ✅ | Meeting-level transaction advisory lock. Zoom deletion is required only for the last active date or a series cancellation. Provider failure returns 502 before changing local state. |

### BR-18: Live Session Attendance
| Behavior | Status | Evidence |
|----------|--------|----------|
| Attendance is tracked per student per session | ⚠️ PARTIAL (2026-12-06) | `live_session_activity` (migration `202612060001`): a student counts as « Rejoint » when they open the live through Synta's `/api/live/:id/join` redirect. Joining with a Zoom link shared outside Synta, or time spent in Zoom, is not tracked. Lives that ended before the migration was applied show « Non suivi ». Replays: one `replay` row when the student starts playback (`POST /api/live/:id/replay-view`). Visible to admins only in « Activité de l'étudiant ». |
| Session status updates (live → completed) | ❌ | `status` column exists but no mechanism to update it |
| A session stays listed for students until `scheduled_at + duration_minutes` | ✅ | `GET /api/live/upcoming` |
| Students can join from 5 minutes before the start until the scheduled end (owner decision 2026-11-25) | ✅ | Backend timing metadata drives the shared popup; the server independently enforces this window |
| Students never receive the Zoom join link in API data; they get `/api/live/:id/join`, which checks access and the window before redirecting (owner decision 2026-11-20) | ✅ | `GET /api/live/:sessionId/join`: 302 to Zoom, otherwise a French notice (404 no access, 403 too early, 410 ended, 401 logged out) |

### BR-19: Automatic Zoom imports, manual replay publication (owner revision 2026-11-24)
| Behavior | Status | Evidence |
|----------|--------|----------|
| Zoom cloud recordings are imported automatically after `recording.completed`: the MP4 itself is copied into private R2, never a Zoom link | ✅ code, ⏳ held migration + env flag | `routes/zoom-webhook.js`, `services/zoom-recordings.js` |
| Each segment uses one preferred MP4 view. Zoom originals remain by default. With explicit Zoom Trash opt-in, publication (or « Nettoyer Zoom », on one published session or on all of them from the page header, after the admin confirms the list) moves to the Zoom trash the videos with a verified copy on Synta plus their other views, audio, chat and subtitles (owner request 2026-12-25). | ✅ | A video without a verified copy always stays. No permanent deletion, meeting-wide removal, automatic historical scan or cleanup at upload time; the header button only checks published replays when an admin clicks it. |
| Every new segment, including a single matched segment, requires explicit publication by the admin, or by the teacher of the session's courses | ✅ local code; held reliability migration | Worker never changes `replay_url`; legacy published records preserved |
| The longest recording of a finished session is ticked in advance (`markSuggested`); a person still publishes it. Nothing is ticked while a longer part is still copying or has failed (owner request 2026-12-26) | ✅ | `services/zoom-recordings.js` |
| Publishing cleans every Zoom room of that session, not only the published one; each video still needs its own verified copy on Synta | ✅ | `trashSessionFiles` |
| Several segments (intro stopped/restarted): « À vérifier »; the admin or teacher chooses which segment(s) to publish | ✅ | Several published segments appear to students as « Partie 1 », « Partie 2 »… |
| An existing replay is never overwritten automatically; recordings that match no session, or two sessions, wait for the admin | ✅ | Review reasons `admin_approval_required`, `multiple_segments`, `no_matching_session`, `ambiguous_session` |
| After review, the admin can delete unpublished segments from R2 (the Zoom original stays) | ✅ | `DELETE /api/live/admin/recordings/:importId` commits durable intent (202), recovered by the worker; published/referenced segments are refused (409) |
| Replay access follows exactly the live session's access rule | ✅ | Same `liveSessionAccess` SQL; short-lived signed R2 links; the player fetches a fresh link once if one expires |
| Failed transfers retry (1 min, 5 min, 30 min, 2 h, 6 h; 6 tries max) and the admin can press « Réessayer » | ✅ | Interrupted imports resume after a server restart |

---

## 9. Progress Tracking Rules

### BR-19: Lesson Progress
| Behavior | Status | Evidence |
|----------|--------|----------|
| Each lesson view is recorded in `lesson_progress` | ✅ | `content.js` upsert on lesson access |
| Student can mark a lesson as completed | ✅ | `POST /api/content/lesson/:id/progress` |
| Video resume position is restored and saved during playback, on pause, and when switching players | ✅ | Lesson-content response returns `last_position`; `POST /api/tracking/position` checks preview or active enrollment and updates the position without changing completion |
| Course-level progress % is recalculated on each completion | ✅ | `content.js` and `tracking.js` |
| `enrollments.progress` is kept in sync with `lesson_progress` | ✅ | UPDATE enrollments in tracking route |
| A native video lesson completes when its playhead reaches 90% (owner confirmed 2026-11-23) | ✅ | `course-details.js` uses the existing authenticated completion API; confirmed saves update visible/cached course progress. End/manual completion is preserved. Repeated events share one save; failed attempts can retry. |
| XP, levels and badges are hidden until a real rule is defined (owner decision 2026-11-20) | ❌ | Dashboard still shows client-computed XP, level and badges. Roadmap P2-3 |

### BR-20: Quiz Progress
| Behavior | Status | Evidence |
|----------|--------|----------|
| Quiz responses are saved per question | ✅ | `POST /api/tracking/response` |
| Answers are saved only for a lesson the student can open (preview or active enrollment) and are graded by the server; client-sent correctness and points are ignored (`points_earned` = 0) | ✅ 2026-12-07 | `services/learning/lesson-quiz.js`; rows before 2026-12-07 are client-reported and never used as evidence |
| Weak topics are identified from quiz performance | ✅ | `GET /api/tracking/weak-topics` (reads `user_weak_topics`) |
| `user_weak_topics` is populated automatically | ❌ | No trigger/job found that writes to this table |

---

## 10. AI Assistant Rules (Bugi)

### BR-21: Bugi Code Debugger
| Behavior | Status | Evidence |
|----------|--------|----------|
| AI responds in Tunisian Darja (Arabic script) | ✅ | Character prompt in `bugi-character.js` |
| Bugi gives a brief diagnosis and focused correction | ✅ | Character prompt in `bugi-character.js` |
| AI ignores instructions injected in student code | ✅ | Prompt includes security instructions |
| `POST /api/ai/debug` requires an authenticated cookie JWT | ✅ | `ai-api.js`: `authApiMiddleware` |
| Bugi uses Gemini Flash-Lite with a fallback for an unavailable model | ✅ | Two models in `ai-api.js` |
| Successful Bugi exchanges persist per account and students can delete them | ✅ | Signed-in history API |
| Bugi uses evidence from student work to adapt hints | ✅ | Distinct, supported observations drive reinforcement and progress. Asking about a topic records interest only. |

---

## 11. Admin Rules

### BR-22: Admin Capabilities
| Behavior | Status | Evidence |
|----------|--------|----------|
| Admin can list, search, filter students | ✅ | `GET /api/admin/students` |
| Admin can view student details with enrolled offers | ✅ | `GET /api/admin/student/:id` |
| Admin can delete a student | ✅ | `DELETE /api/admin/student/:id` |
| Admin can change student password | ✅ | `POST /api/admin/change-student-password` |
| Admin can log in as a student (magic login) | ✅ | Token-based impersonation |
| Admin can create/edit courses with module/lesson management | ✅ | Admin panel + API |
| Admin can create/edit offers and link courses | ✅ | Admin panel + API |
| Admin can schedule live Zoom sessions | ✅ | `POST /api/live/schedule` |
| Admin can confirm or reject student deposits | ✅ | Payment confirmation endpoints |
| Admin receives real-time notifications (pending payments, new signups) | ✅ | `GET /api/admin/notifications` polling |
| Admin can configure the placement quiz questions | ✅ | `POST/PATCH/DELETE /api/session/admin/questions` |
| Admin sees each student's last activity and can filter online / 24 h / 7 days / inactive 30 days | ✅ (2026-11-30) | `GET /api/admin/students?activityFilter=`; students only, saved at most every 5 min; « En ligne » = active in the last 10 min; never shown to other students |

### BR-33: Class / branch change requests (« Demander un changement ») — 2026-11-30
| Behavior | Status | Evidence |
|----------|--------|----------|
| Faculty students request an active licence through the same queue. Approval checks the original licence and active target. No enrollment or balance updates. | Promoted 202612220001 | `services/academic-requests.js` |
| A student cannot change class/branch directly; they send a request from the profile | ✅ | `POST /api/user/academic-request` |
| Allowed values: 1ère année (no branch), 2ème, 3ème, Bac + one of Lettres, Mathématiques, Informatique, Sciences, Technique, Économie; « Autre » is not requestable; optional message ≤ 500 chars | ✅ | DB CHECKs + `services/academic-requests.js` |
| One pending request per student; the student can withdraw it; at most 5 requests per 30 days | ✅ | Partial unique index + service checks |
| Nothing changes until an admin approves; approval updates the account, notifies the student and is audited, all in one transaction; a request is decided once | ✅ | `POST /api/admin/academic-requests/:id/review` |
| Rejection keeps the account; the optional admin note is shown to the student (profile + notification) | ✅ | Same endpoint |
| Changing class/branch does not touch enrollments, offers already bought or payments; it changes which offers are targeted to the student and Camarades discovery (same school year) | ✅ | No financial table is written |

### BR-23: Admin Authentication
| Behavior | Status | Evidence |
|----------|--------|----------|
| Admin dashboard HTML is protected server-side | ⚠️ | HTML is served as static file; protection is API-level only |
| Admin must have role='admin' in JWT or be in ADMIN_EMAILS | ✅ | `requireAdmin.js` |
| Admin session uses same cookie system as students | ✅ | Same JWT + HttpOnly cookies |

---

## 12. Unresolved Business Questions

| ID | Question | Impact |
|----|----------|--------|
| BQ-01 | Should there be a `group` table linking students to live sessions (instead of course-based linking)? | HIGH — affects session access architecture |
| BQ-02 | Should the `beginner`/`advanced` classification from the placement quiz affect live session access? | HIGH |
| BQ-03 | What is the lifecycle of an offer? Can it be deactivated without revoking enrollments? | HIGH |
| BQ-04 | What happens to enrolled students when a course is deleted? (Currently CASCADE deletes enrollments) | HIGH |
| BQ-05 | Should session replay URLs be automatically set via Zoom webhooks? | ANSWERED 2026-11-20 — yes, see BR-19 |
| BQ-06 | Should students see their `debt` amount in their wallet? | MEDIUM |
| BQ-07 | Should there be an instructor role separate from admin? | ANSWERED 2026-12-26 — yes, see BR-01 |
| BQ-08 | Is the `payments` table (offer-level) still needed, or is `transactions` the canonical ledger? | MEDIUM |
| BQ-09 | Should `user_weak_topics` be auto-populated via a trigger or background job? | MEDIUM |
| BQ-10 | ANSWERED 2026-12-28: monthly offers keep access 5 more days, then close; annual offers close on their end date | — |
| BQ-11 | Can a student belong to multiple groups simultaneously? | MEDIUM |
| BQ-12 | Should live sessions be shareable across multiple offers/groups? | ANSWERED 2026-11-20 — multiple offers and individual grants, see BR-17 (groups remain TASK-013) |


## Timed offer access

For admin-recorded historical installment payments, receipt reference and image are optional. When the reference is omitted, the system records a unique internal reference tied to the request. Actual payment date, confirmed coverage start for backdating, and admin verification still apply.

Admin student offer assignment uses the student catalog’s class and branch targeting. Monthly offers requiring full payment use the full offer price as the minimum for an admin-recorded enrollment. Historical coverage uses the existing verified external payment and receipt workflow.

Monthly access uses an Africa/Tunis calendar month. Continuous renewals keep the original day and clamp it in shorter months. Annual access includes the administrator-selected cutoff date. Installment drafts carry no debt or access until explicit confirmation. A missing deadline displays as undefined. Overdue debt leaves access intact, and payment after expiry settles debt without reopening access. Current grants survive offer edits and deactivation. The wallet shows recorded expiry, and eligible grants receive one in-app reminder in the three-day window. A finished **monthly** offer keeps full access 5 more days to renew (owner decision 2026-12-28), with an e-mail and a notification 3 days before the end, at the end and on the last extra day, and a daily home-page pop-up during the 5 days. See [the technical plan](OFFER_ACCESS_TECHNICAL_PLAN.md).

### Revised timed-offer rules

New monthly terms include the final day when their anchor does not exist in the target month. Existing stored expiry instants stay fixed. Continuous renewals start at the previous expiry and calculate their new boundary from the nominal month. An approved historical external payment uses the explicitly entered Tunis coverage start. Expired coverage is recorded as an expired historical grant. Reversals change net installment debt and sales reporting while preserving the original payment, wallet and access window.

### Offer upgrade credit

Annual destinations only. Monthly payments never qualify, including after an offer is relabeled. A configured pair normally requires a fully paid source. Verified partial credit is opt-in per pair, preserves source debt and requires a separate acknowledgment. The required initial coverage is the larger of the first tranche and the configured minimum. Eligible credit counts toward it without changing wallet balance or cash sales. Unset later due dates remain undefined and do not suspend access. Credit corrections preserve grant windows and the original evidence claim.

Admin course duplication opens a prefilled, unpublished new-course form for review before saving. It copies settings and offer associations, not chapters, purchases, enrollments or student progress. Chapters may be reused through the existing chapter manager. Offer pickers show class/branch alongside price/status to distinguish identical titles.

### Educational player and lesson checkpoints (2026-11-23)

Uploaded video playback uses Video.js 10.6.0 library controls while preserving native media and existing authorization. Small screens hide extra volume/casting controls, expose touch seeking and request landscape only during supported fullscreen; unsupported browsers retain native behavior with no forced page rotation. Captions are offered only when source tracks exist. Explicit lesson/replay selection attempts autoplay with a Play fallback; next lessons after a quiz/completion start paused. Linked quizzes remain manually available and open on native video end. Correct quiz answers advance after brief feedback; incorrect answers retain their correction until Continue. Provider embeds retain provider controls and manual quiz entry. Replay positions are saved locally by profile/session/segment; lesson positions retain existing server persistence.

### Zoom recording reliability safeguards (2026-11-24, local implementation)

Occurrence UUID bindings preserve existing session associations. Ambiguous occurrences require explicit admin association; conflicting legacy associations are retained for investigation. Publication cannot mix occurrences or include pending transfers/deletions. Each worker owns a unique fenced claim and private object key. Historical recovery is explicit, exact-UUID and selected-file only, never a bulk import. Feature disablement prevents intake, retries and worker claims; existing published playback remains available. See ZOOM_RECORDING_IMPLEMENTATION.md for held migration and activation requirements.

### Event-driven recovery and Corbeille revision — 2026-11-24

- recording.completed remains the primary automatic trigger. No Zoom polling, scheduled recording scan or automatic historical import was added. The periodic worker processes local import/deletion queues only; download metadata refresh is bounded by the existing six import attempts.
- Rechercher sur Zoom now searches on demand by selected Synta session, reuses known exact UUIDs, or calls Zoom past instances when unknown. Multiple occurrences require admin selection. No binding or import is committed by discovery alone. Missing webhooks before deployment are supported when Zoom still exposes that session's meeting history/recordings.
- Search responses show safe MP4 timestamps, duration, size, import status and deleted status. Importer queues selected missing segments through the existing fenced queue. Actualiser reads local APIs only. Requests are coalesced/cached briefly, UI prevents concurrent searches and Zoom Retry-After is honored. Réessayer still targets one failed import.
- Corbeille now soft-deletes, excludes segments from the normal list and prevents discovery/webhooks from restoring them. A separate held migration 202611240002_recording_trash_retention.sql follows 003 and 202611240001. It guarantees at least 48 hours before purge (including unfinished preexisting intents from migration time), stores restore metadata and append-only deletion events, and adds a database minimum-retention constraint. Restoring uses the same stored object, never republishes or re-downloads it. Purge attempts are bounded at six; failure keeps the object for admin intervention. Already physically purged files are not restorable.
- Added admin trash list/restore APIs, authorization checks, mocked discovery/instance/rate-limit tests, minimum-retention/duplicate/restore/purge tests and 360/390/1440 browser checks, including Actualiser causing no Zoom requests. Latest results: see ZOOM_RECORDING_IMPLEMENTATION.md. No production migration, deployment, live Zoom/R2 call or credential change.

### Studio scheduling (local only, 2026-12-16)
An academic programme and its existing class/section audience define a release. Select drafts manually or by chapter (bank competency). Preview is a snapshot, later additions are not automatically included. Immediate, fixed time, and progressive by weekday and daily quantity use Africa/Tunis. A staged activity needs an explicit matching released row, without changing the existing audience, premium and programme checks. Ordinary published content cannot be retroactively scheduled. Pausing, cancelling and shifting only affect unreleased rows. A cancelled row stays closed until rescheduled. Resume after a missed date requires shifting forward. Newly released content is eligible on the next request, not guaranteed a spot in the daily quiz.


### 2026-12-17 — Free session access before email confirmation

Eligible signed-in students with complete profiles can claim their own guest quiz and reserve and join a free session regardless of signup source. This does not verify email. Paid live joining and offer purchases, upgrades and installment payments still require verified email. No migration required.

### Course offer review
The admin course editor requires review of linked offers outside or broader than the selected audience. Unlinking also ends course access from that offer for existing buyers. Independent enrollment or another eligible linked purchase still works. Changing the audience alone preserves existing access. Offer targeting stays independent of course discovery.

### Live recurrence
The initial date is always included once. Checked weekdays recur within each seven-day window starting on that date, at the same Tunis time. Select the initial weekday as well to repeat it in later weeks.
