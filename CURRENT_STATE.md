## 2026-12-30 — Code Pratique opens inside the site, with the menu

- Owner request: Code Pratique hid the whole site, so students could not go easily from a course to their code and back. It now opens like the dashboard or the calendar: menu and top bar stay, the Studio (same look, same buttons) fills the rest. On phones the menu button stays at the top; while the keyboard is open the top bar gives its place to the code.
- The arrow beside « Code Pratique » and « Ouvrir dans un nouvel onglet » open the full-screen Studio in a new tab (`?plein=1`). « Ensemble » and the full-screen button still take the whole screen.
- The code (Python, Algorithme, C, and the language shown) was already kept on the device; tested now through the menu, there and back twice, and after closing. One case lost it: opening a course file replaced the student's program. It is now put aside (`synta:code-pratique:draft:avant`): « Reprendre mon code » beside the file name, and in the « ⋯ » menu later.
- Limit: the code is kept per browser and device, not per account; a student does not find on a computer what they wrote on a phone.
- `css/code-studio.css` (`cp-in-site`), `js/code-studio.js`, `js/code-challenges.js`, `views/pages/code/index.ejs`, `routes/pages.js`, `partials/sidebar.ejs`. Tests in `code-studio-browser`. No migration. Simulated phones only, not a real one.

## 2026-12-30 — « Mes cours » loads again for logged-in students

- After `25f553b` / `f102707`, `GET /api/courses` failed for every logged-in student (« Impossible de charger les cours »). Most likely cause: the séance access check ran for every course × every séance, which put the query's estimated cost at about 1 000 000, where PostgreSQL's JIT compilation takes seconds and the page gives up after 12 s. Not reproduced locally (the test PostgreSQL has no JIT); confirm on the live site after the deploy.
- The access check now runs once per séance (`viewer_sessions`, `viewer_shares` in `routes/courses.js`): estimated cost about 25 000, same counts, same access rules, no database change. Guard: `tests/course-catalog-cost.test.js` (every live feature on, cost under 100 000, counts compared with the access rules).

## 2026-12-30 — A course with only planned lives opens for everyone

- Owner request: before its first replay, a new course was closed for students who had not paid. It now opens: the card says « 2 séances live à venir », the page gives the date of the next one and the offers button. The live link and title stay reserved to students with access. `routes/courses.js` `upcomingLiveCondition`, BR-06a. Test in `course-catalog`. No migration.

## 2026-12-30 — A course with replays opens for new students

- Owner report: « Les leçons arrivent bientôt » on a closed card although the course had replays. The empty-course rule ignored replays coming from Zoom, linked to an offer, or whose séance was never marked finished, so only students who already had access saw the course open.
- Now any published replay of the course opens the card, which says « 3 replays » instead of « 0 leçon », and the course page lists the replays locked (title and date) with « Voir les offres pour accéder ». Who can watch is unchanged; séances reserved for chosen students stay hidden. `routes/courses.js` `publishedReplayCondition`, BR-06a. Test in `course-catalog`. No migration.

## 2026-12-30 — « Duo » is Algorithme and C for faculty students

- Owner's request: students who have « C » in Code Pratique now get Algorithme and C side by side in « Duo », both ways and live; Exécuter compiles and runs that C. Lycée students keep Algorithme and Python and load nothing more. « Python » stays available alone for faculty.
- Translator `js/algo-c.js` (same tree as the Python one); rules and limits in `docs/ALGO_PYTHON.md`. What has no equivalent (struct, malloc, matrices…) is named with its line and nothing is replaced. The student's own `%.2f`, `double` and text sizes stay when the algorithm changes.
- Linking two different programs asks first; a former faculty Duo with Python opens as Python alone, with both programs kept. An algorithm alone still runs through Python.
- Tests: `algo-c` (new), `code-algo-browser` (new test: programs really compiled), `code-studio-browser` adapted. No migration, no new package or setting.

## 2026-12-30 — Code Pratique opens in the same tab; the arrow beside it opens a new one

- Owner's choice after trying it live: « Code Pratique » (sidebar, « Accès rapide », welcome sheet) opens Synta Studio in place of the page on computers too, like the rest of the menu. The small arrow beside it in the sidebar is now its own button and opens a new tab (computers with the full menu only). Back arrow and draft protection unchanged. Test updated in `code-studio-browser`. No migration.

## 2026-12-29 — Backspace goes back a whole level on Android too

- In the empty start of a line, one Backspace returns the cursor to the previous level (the start of the line after a single « for » or « Si ») instead of erasing the spaces one by one. It already did on a computer; most Android keyboards erase without a Backspace key the page can see, so the editor now recognises the erased space itself (`indentPhoneEnter` in `pages/code/index.ejs`: Python, Algorithme, C, and the editor inside lessons). Test in `code-studio-browser`. No migration.

## 2026-12-29 — Synta Studio opens in a new tab on a computer

- On a computer, « Code Pratique » in the sidebar (small new-tab icon), « Code » in « Accès rapide » and the two Studio links of the welcome sheet open the Studio in a new tab (`target="_blank"`, `rel="noopener"`, no pop-up window); the page behind stays open. Phones and tablets keep the same tab. Links marked `data-studio`, rule in `partials/sidebar.ejs`. Lesson files, « Entraînement » and invitations are unchanged.
- The Studio's back arrow, « Retour à la plateforme », goes to the last page seen in that tab, else the dashboard.
- Nothing lost when leaving: the last characters (algorithm, phone keyboard) are saved at once, and if the browser refuses to save, the student is asked before leaving. A « Défi » open in two tabs takes the newer program, as the normal one already did.
- Tests: new one in `code-studio-browser`, one more check in `learning-code-challenges`. The look of the Studio is unchanged. No migration, no new package or setting.

## 2026-12-29 — Code Pratique becomes « Synta Studio »: full-screen workspace, phone first

- `/app/code-pratique` (Solo, « Défis », Ensemble; not the editor inside a lesson) has no site header or sidebar any more: back arrow, « Algorithme / Python / C » and « Duo » (both linked), Exécuter, Bugi, full screen, and a « ⋯ » menu (copy, paste, download, new tab, course file, clear with a question). The sidebar label stays « Code Pratique ».
- Phones: the code takes the screen (first line at about 95 px), symbols for the language above the keyboard, « Code / Résultats » and a large Exécuter at the bottom. With the keyboard open everything stays in the visible part, and the question of an `input()` too. Computers: console under the code, dividers to resize it and the two sides of Duo.
- Enter after « : » (or after Faire, Alors, Début) goes one level in, « else » / « Fin Pour » go back, Backspace leaves one level, Tab writes spaces; same in Ensemble (4 spaces).
- Fixed: a word being typed on Android was lost when tapping a button; after answering `input()` the cursor stayed in the hidden box (Ctrl + Entrée did nothing); two quick runs left « ✓ » on the button; `>=` was drawn as « ≥ ».
- Several tabs: a tab takes the newer saved program instead of writing its old one over it.
- Files: `css/code-studio.css`, `js/code-studio.js` (new), `code-workspace`, `algo-mode`, `c-mode`. Tests: `code-studio-browser` (new), updated `code-algo-browser`, `code-workspace-browser`, `phase4c`. Simulated phones only, not a real one. No migration, no new package or setting.

## 2026-12-29 — Code Pratique: « Algo » ↔ Python live, and C for faculty

- Header switch « Python / Algo » (Solo, not in lessons). « Python » and « Algo » are each alone on screen, each with its own program (an algorithm alone runs through its translation and never changes the Python). « Algo + Python » shows both, linked: typing on either side rewrites the other, following the owner's Tunisian table (`docs/ALGO_PYTHON.md`). Phone: one side at a time.
- While the side being typed has a mistake, the line is named in French and the other side waits, read-only. Linking two different programs asks before replacing one. Python without an equivalent still runs. Not translated: matrices, enregistrements, fichiers, dictionaries, f-strings.
- « C » button for faculty students only (saved licence): starts on `int main()`, « Vider » goes back to it. Real Clang in a worker (`js/c-worker.js`, pinned on jsDelivr, about 20 MB on the first run only), scanf questions, common errors in French with the line, endless loops stopped after 10 s. Copy, export (.c), draft and Bugi use the C program. No Algo ↔ C translation, no files.
- Python `input()` in the full engine now shows the question printed just before it.
- Tests: `algo-python`, `code-algo-browser` (needs Chrome and network), access checked in `code-workspace-browser`. No migration.

## 2026-12-28 — « Mes appels »: opening a student fixed, same look as the admin

- Fixed « Action impossible » when opening a student: the query read `offers.price`, a column the live database does not have. Only `offers.fixed_price` is used now, and `tests/staff-space.test.js` runs without that column.
- `/equipe` uses the admin dashboard's shell: side menu (Tous les étudiants, À rappeler, Jamais appelés, Intéressés), students table with pages, then the student on a full page. Phone: menu button and cards. Access is unchanged. No migration.

## 2026-12-28 — « Équipe »: employee accounts, starting with « Appels »

- Admin page « Équipe »: create an account (name, e-mail, password, job, classes), change it, deactivate it, delete it. New role `staff`; a job is a list of permissions in `services/staff.js` (only `sales_calls` for now), everything else is refused.
- The person signs in on the admin login page and lands on `/equipe` « Mes appels »: active students of their classes (read only, no balance or payment), call / WhatsApp, the offers for the student's class (same rule as the student's page) with « Copier l'offre », and signed notes.
- Notes can have a result and a day to call back; students due that day come first. No edit or delete exists for employees: only the admin deletes a note. The admin sees the author, result and day in « Notes d'appel ».
- « Équipe » shows each person's calls of the last 30 days and how many of those students bought afterwards.
- Deleting an account closes the login and frees the e-mail; the name stays on past notes.
- Migration `202612280002_staff_members.sql` (additive, approved by the owner): 503 and hidden until applied.

Next: after the deploy, the owner creates the first account in « Équipe ». A new job (finance…) = an entry in `STAFF_JOBS` + routes asking for its permission + its page.

## 2026-12-28 — End of a monthly offer: 5 extra days, reminders and one-tap renewal

- A finished monthly offer keeps its courses, lives, replays and Bugi for 5 more days (`renewalGrace()` in `utils/offerAccess.js`). Annual offers are unchanged.
- Renewing (or having the receipt confirmed) during those days continues from the old end date. After them, the month starts at confirmation.
- Notification + e-mail 3 days before the end, on the day after the last day, and on the last extra day; sent between 9:00 and 21:00, once each (`offer_renewal_reminders`), never while a receipt is waiting. Needs `TIMED_OFFER_REMINDERS_ENABLED=true`.
- Home page: « Ton offre est terminée » pop-up once a day during the 5 days. « Renouveler mon offre » opens the payment window of that offer (`/app/offers?offer=<id>&renew=1`).
- Migration `202612280001_offer_renewal_reminders.sql` (additive, approved by the owner).

## 2026-12-28 — A month starts when the admin confirms

Monthly offers bought with a receipt count from the admin's « Confirmer », for a full month (already the case for a first purchase, now tested). A renewal whose current month ended while the receipt was waiting is no longer refused: it also starts at confirmation. A renewal confirmed while the month is still running keeps starting right after it, so no paid day is lost. No migration.

## 2026-12-28 — Confirm a receipt after the offer's courses changed

When the price is the same but the offer's courses or access period changed since the receipt was sent, « Confirmer » now shows the current courses and access and asks the admin once. The student is charged the same amount and gets the offer as shown (that exact version; recorded in the audit log). Not offered for a changed price or for tranche offers, which stay refused with the reason. No migration.

## 2026-12-28 — Receipts for tranche offers can be approved on another day

Bug fixed: the saved request of an offer with payment dates included « today » as first date, so a receipt sent one day and approved another was always refused (« Conditions ou solde modifiés »). Approval now rebuilds the dates from the day of the request, which also repairs requests already waiting; the student keeps the dates they accepted. Every refusal now says what changed (old and new price, courses, dates, class, balance). Changed prices are still refused. No migration.

## 2026-12-27 — « Confirme ton e-mail » is a pop-up

A student with an unconfirmed address who clicks « Rejoindre la séance » now gets a pop-up on the same page instead of a plain page in a new tab: one thing to do per screen (send the link, three mailbox steps, join). It moves on by itself once the address is confirmed. A join link opened directly returns to the calendar with the same pop-up. The rule itself is unchanged and still checked by the server; free sessions still need no confirmation. No migration.

## 2026-12-26 — Replay ready after « Terminer »

One click on « Terminer »; when Zoom has sent the recordings, the session waits in « À traiter » (« Replays à publier » for the teacher) with its longest recording already ticked. Resources can be added next to the publish button. Nothing is published without a click. Publishing now moves every Zoom room of the session to the Zoom trash (same verified-copy rule), when ZOOM_TRASH_AFTER_PUBLISH_ENABLED and the Zoom delete scope are active. No migration. Tested with a fake Zoom only.

## 2026-12-26 — Simpler teacher space

Next session in a large card on top; « Lancer » only on the day; tabs « À venir », « Replays à publier », « Publiés » hidden when empty; compact phone header; no repeated title for free sessions. « Mes cours » opens the first chapter on wide screens, with « Ajouter une leçon » and « Ajouter un fichier » as the main actions. The page refreshes itself when a session's day comes, starts or ends. Display only, no migration.

## 2026-12-26 — A teacher for a free session

« Nouvelle séance gratuite » and « Modifier » have an optional « Enseignant » menu, also for old campaigns. The chosen teacher gets every date of the campaign in « Mes séances », labelled « Gratuite » with its classes. Migration `202612260003_free_session_teacher.sql` (one nullable column), approved by the owner; applied by the next deploy. Until then the menu stays hidden.

## 2026-12-26 — Teacher sessions look like the admin's

« Mes séances »: cards with status, tabs À venir / À traiter / Replays publiés, and one « Gérer la séance » pop-up (Replays, Ressources, Détails). New for teachers: change the title and description of their own sessions (`PATCH /api/live/:id/details`, time and course always taken from the database) and download a PDF (`?download`). « Terminer » on a started session marks it finished on Synta (`PATCH /api/live/:id/finish`); the Zoom meeting is ended in Zoom. Sessions and chapters are grouped by class and course, with a course filter. No migration.

## 2026-12-26 — « Les leçons arrivent bientôt » also with a planned live

Catalogue card (BR-06a): no chapter and no replay always shows the message, even when a live is planned; that card stays clickable. A replay the student can watch counts as a replay. No migration.

## 2026-12-26 — Teachers publish their own replays

« Mes séances » shows « Publier le replay » once a Zoom recording of the teacher's past session is on Synta: watch it, tick the parts, publish. Same handler as the admin (`POST /api/live/admin/recordings/publish`), so the replay keeps the session's access rule and the usual Zoom trash step (when that flag is on). Not tried with a real Zoom recording. Recordings that match no session, deletion, retry, sharing and Zoom cleanup stay admin only. No migration.

## 2026-12-26 — Espace enseignant (migration approved)

A teacher account (`users.role = 'teacher'`) has its own space at /enseignant with two tabs. « Mes séances »: next session, list, create (single or weekly, Zoom room created automatically), start as host, postpone, cancel, files, replay. « Mes cours »: Synta Studio in teacher mode (chapters and their order, lessons, videos, mini-défis, files). The admin creates the account and ticks its courses in the new page Étudiants et enseignants → Enseignants (password, deactivation, audit log).

A teacher reaches only the courses ticked for them. Payments, offers, prices, publication, « aperçu gratuit », students, recordings and settings stay closed. A chapter also used in another course is read-only.

- `database/migrations/202612260002_teacher_courses.sql` (one new table), approved by the owner on 2026-12-26; applied by the next deploy. Before it, the menu item is hidden and every teacher endpoint is closed.
- Synta has one Zoom account: the teacher starts the room as that account's host, and Zoom cannot run two rooms at once. A teacher cannot pick a time already taken by another Synta session.
- Tests: `teacher-space.test.js` 10/10 on disposable PostgreSQL with a fake Zoom (screens at 360 and 1440 px). Not tried with a real Zoom room, a real R2 upload or a real phone.
- Known older failures, unchanged: course-catalog, production-readiness (3), session-manager (1).
- Next: owner creates the algorithm course and the teacher's account.

## 2026-12-26 — « Nettoyer Zoom » for every live at once (committed, not deployed)

Gestion des Séances Live has a « Nettoyer Zoom » button left of « Nouvelle Séance ». It checks every published Zoom replay (read-only), lists what is still on Zoom, and moves the ticked replays' files to the recoverable Zoom trash after one confirmation. Same per-file rules as before; unpublished lives are never touched. New `public/admin/js/zoom-cleanup.js`; it uses the two existing zoom-cleanup endpoints, which now also return `permitted` and `problem`.

« 0 sur 7 fichiers » came from the Zoom app: its token has no `cloud_recording:delete:recording_file:admin` scope (checked with the local credentials). The site now says so, with the steps, and stops at the first refusal. A scope added on Zoom works without a redeploy.

- Owner to do: add that scope in the Zoom Marketplace app. Until then nothing can be moved, from the button or at publication.
- Tests: session-manager (12/13, the legacy course picker failure is older), recording-reliability 22/22, live-multi-audience 27/27, zoom-recordings 15/15. No real Zoom file was moved.

## 2026-12-26 — Cadeau du Nouvel An (migration approved, off by default)

A yearly pop-up on /dashboard: Bugi, fireworks drawing the year, a box to open. Each student opens it once per season and gets XP (100 by default) and a permanent badge « Nouvel An 2027 » in Mes succès. Paying students read a thank-you; free students get « Voir les offres ». No discount and no free session (owner decision). Closed without opening, it stays as a button on the dashboard until the end date. Admin → Gamification → Cadeau du Nouvel An: on/off, dates, XP and message per class and status, preview, results.

Same day, second commit, visuals only: a winter-night scene (new-year-gift.css/js). The year is made of light, streams into the gift and comes out as the badge; one achievement sound (learning-sounds.js, the student's choice respected); final actions « Merci Bugi ! » and « Découvrir les offres » (« Voir mon badge » for paying students). Default message is now « إن شاء الله عامك الجديد يكون مليان نجاحات! », still editable in the admin.

- Migration `202612260001_new_year_gift.sql` was approved by the owner on 2026-12-26 and moved to `database/migrations/`; it runs at the next deploy (not verified on the live site here).
- The owner then turns the gift on in the admin (it is off by default).
- It follows the XP feature: with `LEARNING_XP_ENABLED` off, or limited to pilot students, the others do not see it. The admin page says so.
- Tests: `tests/new-year-gift.test.js` (9/9, browser included).
- Next year: change the two dates. Without `achievement-new-year-<year>-96/192/320.webp` and the year in `YEAR_ART` (services/learning/achievements.js), the generic badge drawing is used. Same for the pop-up: `source/bugi-new-year-<year>.webp`, `achievement-new-year-<year>-512.webp` and `YEAR_ART` in public/js/new-year-gift.js, otherwise the usual Bugi with a drawn hat.
- The opening is one sequence split between LID/BADGE/WORDS in new-year-gift.js and the keyframes of new-year-gift.css: change both together. The composition is 351 × 650 units scaled by `--u`. The student still opens the box (that call credits the gift); with reduced motion the final state then shows at once.

## 2026-12-25 — Postponed sessions also send an e-mail

« Reporter la séance » and « Reporter et notifier » (free sessions) now e-mail the students who have access, with the new and old dates, besides the existing notification. Sent after commit, once per change; a mail outage never undoes it. `services/session-cancellation.js` is now `services/session-changes.js` and covers both changes. No migration. Tested with a fake sender only.

## 2026-12-25 — Cancelled sessions tell the students

Cancelling a session or series that is not over opens a window with « Prévenir les élèves » ticked and an optional message: students who had access get a platform notification, and an e-mail (shared Synta design) if their address is confirmed. `DELETE /api/live/:id` accepts `{ notify, note }`. Free-session dates cancelled in « Configuration de la Session » always tell the registered students. New `services/session-changes.js` (first named session-cancellation.js). A mail outage never undoes a cancellation. No migration. Tested with a fake sender only.

## 2026-12-25 — Payment e-mails and reminder button on each session row

New offers (wallet, approved receipt, first installment, upgrade, admin sale) and later installments or debt payments now send the student a confirmation in the shared Synta e-mail design (amount, rest to pay, next installment, access end). Called after commit from purchase.js, timed-offers.js and admin-api.js; payment logic unchanged. Production only, confirmed addresses only. The quiz confirmation e-mail now uses the same design. Each session row that is not over has an envelope button that opens the reminder. No migration. Tested with a fake sender only.

## 2026-12-25 — Reminder e-mail for a live session

« Envoyer un rappel » in the admin session popup e-mails every active student who can open the session and has confirmed their e-mail: title, course, date, Tunis time, optional message, Bugi, button to the calendar. The admin sees the student list and the e-mail first. Sent through Resend in groups of 100; each sending is recorded in admin_audit_log, and one stopped by the quota resumes with the remaining students. No migration, no new environment variable. Tested with a fake sender only. Manual only: nothing is sent when a session is created. Next: send one real reminder to a test account and check the Resend plan's daily limit.

## 2026-12-25 — Zoom cleanup covers every file of a published session

With ZOOM_TRASH_AFTER_PUBLISH_ENABLED=true, publishing now also moves other views, audio, chat and subtitles to the Zoom trash, not only the chosen video. « Nettoyer Zoom » in the session popup does the same for one already published Zoom replay: it lists the files first and moves only the confirmed ones. A video without a verified copy on Synta always stays on Zoom. Still off by default, no migration, tested with a fake Zoom only. Next: enable it on one disposable recording and check the Zoom trash.

## 2026-12-25 — Session title and date changes reach Zoom

Renaming an upcoming session now renames its Zoom meeting, and rescheduling sends the date and current title. If Zoom refuses, nothing is saved on Synta. Sessions created together share one Zoom meeting without a fixed date: rescheduling one changes nothing on Zoom, and the Zoom title follows the next upcoming session only. The admin message states which case applied. Single-date free-session campaigns also send a new title. Finished sessions never change Zoom. No migration.

## 2026-12-25 — Student popup, offer picker and visible installments

« Fiche élève » replaces « Détails de l'étudiant » (`public/admin/js/student-details.js`, `public/admin/css/student-details.css`). It shows the wallet, one total still owed (old debt plus installments), each tranche with its state, and a single offer dropdown. Unconfirmed drafts are no longer listed. Every active offer is either selectable or listed with the reason it is not (`services/admin-offer-options.js`). Cause of the missing offers: editing an offer stores `installment_max = 1`, which none of the old lists accepted. The sign-in link is created and copied in one click. The student wallet shows every tranche, and opens the top-up form with the missing amount when the balance is too low. The admin can agree any first payment with a family; students keep the offer's minimum. On « Mon portefeuille », each offer now shows the amount left, a progress bar per tranche, dated steps and an in-card payment confirmation.

Payment behavior changed, owner review needed before deploy: (1) Owner decision: the admin can record any first payment, below or above the minimum, including on full-payment-only offers; the rest stays owed. Students keep the minimum (`agreedBreakdown` in `services/offer-upgrades.js`). (2) Reopening an unconfirmed installment draft takes the offer's current price and terms; confirmed arrangements never change. (3) An annual offer without a configured first payment can be recorded at full price. (4) The admin can charge the first annual payment to the student's wallet. No migration. Local tests: `tests/student-details.test.js`, `tests/timed-offers.test.js`, `tests/security.test.js`. Failing before this work too: `course-catalog`, `shared-course-live-access` and `sidebar-rail-browser`. Next: owner review, then check the popup on the deployed admin with a real annual student.

## 2026-12-24 — Offer status colors

Owned offers use pale blue with dark blue text. Purchase actions stay green. CSS only, no checkout changes. Check the refreshed offers page on mobile and desktop.

## 2026-12-24 — Offer receipts and live audience labels

Student offer receipts bind to a specific offer and amount. Approval credits the deposit and purchases the selected offer in one transaction, including any agreed wallet contribution. Changed terms or insufficient funds leave the receipt pending. Older receipts and wallet-only deposits remain credit-only. Direct session offers are independent of course memberships. Next verify the deployed interface without touching real payments.

## Admin session calendar — 2026-12-24

Week, day and month views show upcoming Tunis times and explicitly linked offers. Six days of padding cover adjacent months. No access changes or migration. Next check the deployed calendar with multi-offer sessions.

## Admin section reload and scientific call lists

Restore admin navigation on browser reload including available optional pages after feature checks. Students supports multiple classes and sections, and combinable Bac and 3ème scientific shortcuts. Tested locally with Chrome and PostgreSQL (15/15 including page 2, filtering and Courses reload). No migration. Next check optional pages in the configured admin environment.

## Student list refresh

Actualiser reloads the list with the current controls. Browser reload restores Étudiants, search, filters and pagination using history state. Local Chrome and PostgreSQL tests passed 15/15 including page 2 inside the admin dashboard. No migration. Next verify on a physical phone.

## Admin student search

Name and email search now also matches partial and formatted phone numbers. En ligne toggles the existing 10-minute activity filter. Tested locally in Chrome and PostgreSQL (14 passed). No migration. Next review on a physical phone.

## Calendar course visibility

Public upcoming sessions of published school courses matching year and section are discoverable even without a matching sale offer. Removed premium discovery date and count caps. Course accents, checkmarks and locks distinguish access. Join permissions unchanged. Local Chrome and PostgreSQL suites passed 36/36. Next monitor response size for large calendars.

## Recurring live sessions

The admin form includes the starting date once and adds checked weekdays over 1–12 seven-day windows at Tunis time. Preview dates before submission. Verified Monday and Sunday on student calendars in Chrome at 390 and 1440 px with mocked Zoom and disposable PostgreSQL (23 tests passed). Existing series unchanged. Check stored dates before adding any missing occurrences.

## Course access follows current offer links

Supersedes prior additive-only course access. Legacy and timed offer purchases now require a current link. An independent enrollment or another valid linked purchase preserves access. No history deleted. Before rollout review historical missing links, which will also stop granting access. Previously issued signed URLs can remain usable until expiry. No migration.

## Course audience and offer edits

Course editor flags selected offers outside or broader than the audience. Remove or explicitly retain them. Save audience, links and existing grant updates atomically. No migration. Catalogue suite passed 14/14 locally. Next review existing associations in the editor. No automatic retroactive cleanup.

## Shared mobile licence picker

Registration and Google profile completion now reuse the profile picker at widths up to 768px. Desktop search and native select preserved. No schema changes. All 40 local profile and funnel tests passed. Next check keyboard behaviour on a physical phone.

## Mobile profile licence picker

Searchable inline choices with wrapped tracks on phones. Desktop and review rules unchanged. Local Chrome and PostgreSQL checks passed (14 tests). Next check the keyboard on a real phone.

## Faculté profile requests — local only

Promoted 202612220001_faculty_change_requests.sql (requires 202611300002 and 202612210001) enables licence selection in the existing approval queue. No production change. Existing lycée controls hidden for faculty except explicit switch to lycée. 14/14 academic-request tests passed on disposable PostgreSQL with Chrome. Next review before promotion. Avoid old review handlers once licence requests exist.

## Course editor offer filtering — local

Offres associées respects selected class/section pairs and faculty licences. Search now hides excluded rows even under flex styling. Existing links outside the selected audience are retained and flagged. Local catalog tests passed. No schema or student access changes.

## Offer checkout and Arabic popup typography — local

The offers page reuses wallet-accounts.ejs for D17, E-Dinar and bank transfer details. Low balances prompt for the difference, including scheduled payments after a quote. A receipt requests a deposit only. Admin verification and a separate student purchase are still required. E-Dinar uses the default pending method with the channel in the description. No migration or payment API changes. Cairo Arabic subset and OFL license in public/vendor/cairo. Check real-device file selection before release.

## Bugi school references — local

Bugi now selects a short lycée reference by saved class and section. Sources and PDF pages in backend/services/bugi-curriculum.js are from Ministry guides mirrored for 2024–2025. No newer full edition confirmed. Faculty and independent accounts stay open across computing topics. 26/26 Bugi and account tests passed locally with disposable PostgreSQL and mocked Gemini. Next validate real model replies and review updates to the guides. No deployment.

## Bugi tutoring — local

Bugi now defaults to 1–3 short Darja sentences, one relevant example and occasional gentle humor. Removed the stock proverb and rigid example format. The tutor uses saved class and branch, three recent exchanges and existing learning evidence for questions and code reviews. Class guidance is model-based. Verify Darja, example variety and class redirects with live Gemini before release. Local Bugi and account tests passed 25/25 with mock providers and disposable PostgreSQL. No schema or quota changes.

## Bugi offer label — local

Student cards show مساعدك الذكي Bugi last among included benefits when the admin Bugi checkbox is enabled. Legacy keyed offers use the same display without a backfill. Local save, ordering and duplicate checks passed. No quota changes. Next review alongside the local winter UI.

## Faculty course targeting — local

The course editor supports Faculté on creation, editing and duplication, sharing the offer picker. Migration 202612210002_faculty_course_audiences.sql is in database/migrations, tested on disposable PostgreSQL only. It adds course_faculty_programs and expands the course audience check. No backfill. Active enrollments remain visible. Course catalog, free funnel, security, live discovery, welcome and timed offer tests passed (120/120), including Chrome checks at 360, 390 and 1440px. Use matching offers when selling a targeted course because offer grants remain separate. Next review before release. No push or deployment.

## Faculty offer targeting — local

Admin offers can target one or multiple exact Licence entries, independent of lycée targeting. Uses the existing faculty registration migration 202612210001 and offer arrays, with no new migration. The same matcher covers student offers, admin student eligibility, live suggestions, wallet purchases and timed sales. Unclassified course visibility and renewal forecasts mirror it in SQL. Existing audience rules on explicitly classified courses remain authoritative.
Local checks covered 110 tests across free-session-funnel, security, course-catalog, live-discovery and timed-offers, including Chrome. The timed checkout suite passed separately after updating its outdated finance dashboard selector. Local unrelated non-timed offer edits remain in this working tree. No deployment. Next check actual institutional syllabi before including less technical tracks in programming offers.

## Faculté registration — local

202612210001_faculty_programs.sql is in database/migrations and has only run on disposable PostgreSQL. Signup and Google profile completion support 32 catalog choices, including Licence appliquée en informatique de gestion. No existing profile backfill. Profile and admin student list show the Licence. Targeted regression run passed 92 tests including Chrome signup and mobile layout checks. The calendar popup test waits for entrance animation before measuring touch targets. Next review catalog labels against the intended institutions before release. This is a curated set of pathways, not a nationwide curriculum certification. No deployment.

## Per-date free session pause

Admin → Séances gratuites → Dates et réservations can pause each scheduled or live occurrence independently. Pause suppresses student discovery, booking, calendar, reminders and new joins. The campaign link, scheduled time, reservations, Zoom meeting and completed replays stay intact. Local only. Migration 202612200001_free_session_pause.sql defaults to visible. Check a reserved student after refresh.

## 2026-12-20 — Fix: « Montant invalide. » when saving a non-timed offer

Editing an offer with « Conditions existantes » (no access mode) failed whenever the « Tranches et surclassements » panel had loaded. The page sends that offer's price as a number and an empty custom-plan object `{}`. `customInstallmentPlans` (`services/offer-upgrades.js`) parsed the price before looking at the plan, and `amount()` only accepts strings. It now returns `null` for an empty plan before reading the price. Annual offers with real custom amounts are validated exactly as before. Regression tests in `timed-offers.test.js` cover the unit case and the HTTP route with the page's request body; they fail without the fix. 18/18 pass on a throwaway PostgreSQL. No schema change. Not browser-checked.

## Winter visual identity — local

Admin → Configuration → Hiver now covers the dashboard, welcome dialog, course catalog and their top bars via the existing active_theme setting. The scarf is a separate vector layer aligned to the waving 511 × 480 Bugi. Original assets are unchanged. No new migration. Local Chrome and disposable PostgreSQL checks passed (48/48 across free-session-funnel, course-catalog and student-welcome). Next, review with hosted fonts and icons and a physical phone. No deployment.

## Short free replay links

Local only. Migration 202612180002_replay_links.sql reserves aliases for existing and future free shares. Admin edits and copies the link under Replays. Students share through the player. Verify clipboard and native sharing on a phone before rollout. No production changes.

## Free replay navigation

Dashboard cards open the course player for a published, visible linked course. Standalone recordings keep a widescreen dialog. Course previews allow only server-authorized free recordings alongside locked previews. No schema or entitlement changes. Local only. Next check a shared recording on a real phone.

## Free replays on the student dashboard

Local implementation. Approved feature migration 202612180001_free_replay_targets.sql is in database/migrations for startup. No deployment. Test a sample replay and attached files with matching and nonmatching profiles before sharing real content. External links remain shareable outside the site.

## External session replays — YouTube

Admin forms accept public or unlisted YouTube video links alongside Drive. The player recognizes watch, short links, Shorts, Live and embedded links. YouTube must allow embedding. Unlisted URLs can be shared. Local checks use synthetic links, with real playback still to check. The separate archive width test expects a 66rem cap while the page uses 100% width.

## 2026-12-17 — Free campaign class groups

Local multi-class free campaigns use 202612170001_free_campaign_class_groups.sql. Existing campaigns retain NULL groups. Next verify the intended audience in the admin popup before sharing the public link. No deployment.

## 2026-12-17 — Optional Zoom source cleanup

Local only. Explicit admin publication can move verified MP4 originals to Zoom Trash after commit. Disabled by default. No schema change. 99 tests passed across recording reliability, Zoom, live audiences and security with disposable PostgreSQL and mocked providers. Next verify Zoom Trash retention, OAuth permissions and recovery with a disposable recording before real use. No old recordings processed. See ARCHITECTURE.md.

### 2026-12-17 — Mandatory student profiles, local only

Email registration requires a Tunisian phone, class and section. Incomplete Google and returning students go to /auth/complete-profile, preserving valid fields and safe return paths. Protected student APIs and live joining check the current account. The admin list marks incomplete students. No migration, backfill or production change. Local PostgreSQL and browser coverage includes returning students on mobile and desktop. Google credentials are mocked. Next step is owner review and real Google sign-in validation before release.

### Free-session admin scrolling — local

The free-session admin page overrides the shared fixed-height body. Both lists scroll independently with sticky headings, counts and a roster shortcut. Chrome checks used 60 synthetic rows per list at 360, 390 and 1440px. A guest-login reservation check timed out once, then all 30 checks passed on rerun. Next step is owner review before release. No API or database changes.

### 2026-12-16 — Free campaign section picker

Local only. Create/edit supports explicit all, one or multiple sections using existing fields in the same transaction. Bac scientifique preselects three editable choices. Existing reservations stay intact. Next step is owner review and saving the desired audience on the existing campaign. No new migration.

### 2026-12-16 — Scheduling migration promoted locally and Entraînement restored

Only database/migrations/202612160001_learning_releases.sql was promoted, byte-for-byte. Its original local-only comment predates approval. Docker runs migrate before startup. Tests now simulate upgrading from the preceding inventory and restarting. Passed 59 migration/learning/catalogue checks, 52 practice/XP checks and 7 hosted-mode collaboration checks locally (overlapping suites). Restored the personalised greeting, class, teal palette and original solved count. Both local QA accounts received the rank panel with XP enabled. Next step is owner release review, including all new untracked files. No production deployment or live environment verification. Enable scheduling only once every reader is upgraded. Hosted Ensemble requires separate relay and runner services and the production social gate.

### 2026-12-16 — Local regression review

Studio refreshes the chapter list before scheduling and clears selections after saving. Both local QA students could open six current activities and were denied direct starts for all five future activities. Free-session admin ignores outdated successful campaign loads. Browser checks now follow the booking confirmation to the dashboard and await initial calendar sync before moving the test session. Daily quiz tests cover the two-question time-budget case. Local runs passed 121 learning/welcome checks, 21 free-session checks and relay crash recovery. Next step is owner review of the pending learning releases migration before release. Keep older application versions away from scheduled material because they lack the visibility gate. No production change.

### 2026-12-16 — Ensemble checkpoint regression resolved locally

The old synthetic room-load-50 produced PostgreSQL 22P02 on the generated UUID column. Local fixtures now use UUID-backed practice_rooms with independent synthetic owners. No changes to application persistence, authorization or migrations. Relay regression passed including offline merge, two forced relay restarts, fresh second-client exact text recovery, stale writers, outage/retry and 10/25/50 rooms. Both Chrome tests passed including four-client convergence and Pyodide. PostgreSQL 18.6 restart preserved revision 12 and the snapshot SHA-256. Next step is separate hosted validation and safeguarding review before activation.

### 2026-12-11 (later) — Free sessions: accounts created from the campaign link count as « new sign-up » — no database change

- Before: a visitor who clicked « Réserver ma place gratuite » (`/register?next=/session/<slug>?reserver=1`) got a normal account with `signup_source = NULL`, so their booking was recorded as `existing_student` and the « Inscrits via séance gratuite » filter missed them. Booking itself already worked (no quiz needed).
- Now `attributeCampaignSignup(db, userId, returnPath)` (`services/free-campaigns.js`) sets `users.signup_source='free_session'` + `signup_free_session_id` when the return path is a valid `/session/<slug>` of an **active** campaign (aliases included), only if `signup_source` is still NULL. Called right after account creation by `POST /api/auth/register` (body `next`, sent by `authentication.js` v4 from `syntaReturnPath()`) and by Google sign-in (`/api/auth/google` body `next` from `google-auth.js` v8; iPhone callback uses the existing `synta_next` cookie) **only when Google created a new row** (`xmax = 0`), never when an existing account is linked. Statistics only: no access, class or balance change; errors are logged and never block sign-up. Same `signup_source` value the guest-quiz sign-up already sets for unverified accounts, so no new rule is opened.
- Tests: `free-session-funnel.test.js` « simple booking » now covers link sign-up → `new_signup`, rejected return paths (unknown slug, foreign URL, `//host`, `/dashboard`, `/session`, non-string) and Google new vs. existing account. Full `npm test` on a throwaway PostgreSQL: 350 pass, 24 skipped, 2 fail = the pre-existing `zoom-recordings` webhook test (`replayCourseSharing` key) only. Not browser-checked (server change + one body field).
- Accounts created from the link before this deploy stay unlabelled (no back-fill).

### 2026-12-11 — Admin students: « Avec offre / Sans offre » + « Notes d'appel » (migration 202612110001, owner-approved)

- **Offer badge + filter (no schema change).** `GET /api/admin/students` (requireAdmin) now returns `offer_titles` (JSON array) per row and accepts `offerFilter=with|without` (400 otherwise), combined with every other filter, search and pagination (count uses the same condition). Rule: a student « has an offer » when `offerEntitlement(u.id, o.id)` is true for at least one offer — the same rule as « Offres / Abonnements » in the details popup and the purchase check: a `wallet_completed`/`admin_authorized` payment, or an unexpired non-timed enrollment from the offer without a refunded/cancelled/expired payment, or a current non-revoked timed access grant. A refunded-only student is « Sans offre ». Computed in the list query with correlated subqueries (no per-row requests).
- `admin/pages/students.html`: green « Abonné · <offre> (+n) » or orange « Sans offre » chip under the name; new select « Toutes les offres / Avec offre / Sans offre (à appeler) »; the number is a bold `tel:` link (44px tall, tabular digits, select-all). `admin-dashboard.js` v5 passes `offerFilter`.
- **Notes d'appel (owner request: remember what was said on each call).** New table `student_call_notes` (id, student_id → users ON DELETE CASCADE, author_id → users ON DELETE SET NULL, note 1–2000 chars, created_at) in **`database/migrations/202612110001_student_call_notes.sql`** — owner approved it on 2026-12-11 ("test it after the next deploy with the note ready"), so the next deploy applies it (sha256 `d7f03aa0…32ec52`). It is additive only (CREATE TABLE/INDEX IF NOT EXISTS, no DELETE/DROP). Do not edit it after commit. New router `routes/admin-student-notes.js` (mounted in `server.js`), all requireAdmin: `GET/POST /api/admin/students/:id/call-notes`, `DELETE /api/admin/students/:id/call-notes/:noteId`; 503 until the table exists (`services/student-call-notes.js` `callNotesReady`, to_regclass, cached once true). The students list adds `call_notes_count` + `last_call_note` and `callNotes: true|false`; the page shows the notes button, count badge and latest note under the phone only when `callNotes` is true. Notes are never exposed to students.
- Tests: `tests/student-call-notes.test.js` (new, in `npm test`: 503 before migration, migration via the real runner, auth 401/403, validation, CRUD, list fields, cascades), `academic-requests.test.js` (offer filter + combination + 400 + 403), `security.test.js` (escaping of the new chip/phone/note; dependency double for the new service). Ran on a throwaway local PostgreSQL 18: those 4 files 106 pass / 1 skip. Browser-checked on a local server with synthetic data (filters combined, popup add/delete, 375px).
- Full `npm test` on that DB: only remaining failure is **pre-existing** `zoom-recordings.test.js` « webhook route » expecting `liveFeatures` without `replayCourseSharing` (added with 202612100002). `student-social` « look-alike usernames » failed once in the full parallel run and passed alone.
- **Next:** commit + push + deploy, then on production open Liste des Étudiants: check the « Sans offre » filter and badges, open « Notes d'appel » on a student, add and delete a test note. If the notes button is missing after deploy, the migration did not run (list returns `callNotes: false`).

### 2026-12-10 (later) — Mini-défis: optional code block per question — no database change

- Each mini-défi question may carry `code` (string ≤ 4000 chars, kept exactly as typed) inside `lessons.content.questions[]`. Builder field « Code affiché (facultatif) » in `admin/js/lesson-tools.js`; `isValidInteractiveQuiz` accepts it; `publicLessonQuestion` passes it to students in server-graded mode.
- Student player (`public/js/course-details.js`): the code appears in a dark `pre.quiz-code-block` under the question. For « Mot à glisser dans le code », the ___ gap may now be in the code (else in the text, as before for older mini-défis).
- Still exactly 3 questions per mini-défi (the XP pass rule is 2/3, BR-34) and the same 5 question types.
- Builder: QCM and « Mot à glisser » choices are one field each (A–F, 2 to 6, Enter adds the next) and « Bonne réponse » is a dropdown of those choices; the pick follows its row when choices are edited, added or removed. Errors name the question (missing answer, duplicate choices, fewer than 2). Saved data shape unchanged (`options[]`, `answer`).
- « Mot à glisser dans le code »: the code box becomes « Code à compléter »; selecting a command and clicking « Faire un trou » replaces it with ___, adds it to the choices and picks it as the answer. One gap per question (the player fills the first ___); a status shows whether the gap is placed. lesson-tools v4.
- Mini-défi « Associer les éléments »: the builder has one row per pair (Élément → Bonne réponse, 2 to 6, Enter moves left → right → next pair) instead of the « a | b » textarea, plus optional « Réponses en trop » (0 to 4 wrong answers). Stored as optional `distractors: string[]` in the quiz JSON (no schema change); `isValidInteractiveQuiz` accepts up to 4 non-empty strings (≤300 chars) that are not a right answer. Students get the right answers and the distractors mixed in one shuffled list (`publicLessonQuestion` → `rights`; client mode in `course-details.js`); grading is unchanged (each element must get its own right answer). Errors name the question (half-filled pair, fewer than 2 pairs, duplicate element, distractor duplicated or equal to a right answer). lesson-tools v5, course-details.js v42.
- Mini-défi code uses the **Synta Code Palette** (`highlightQuizCode` in `public/js/course-details.js`, shared `.quiz-code-block` / `.quiz-code-prompt` rules and `.qc-*` in `course-details.css`), same meaning in Python and algo: background `#102B39`, default text `#F1F5F9` (variables, numbers, operators, punctuation, ←), keywords `#FFB36B` (if/Si, for/Pour, while/Tant que, Répéter, Jusqu'à, def, return, and/or/not, Algorithme, Début, Fin…), functions `#7DD3FC` (print/Écrire, input/Lire, len/Long, range, int, Arrondi, Convch…), strings `#86D9AE`, comments `#94A3B8` (# in Python, // in algo). Font weight 500, line-height 1.65, `white-space: pre` (indentation kept; long lines scroll sideways on mobile), smaller type under 560px. Algo is detected from the code (← or French keywords). Display only, every token escaped; the ___ gap becomes the drop zone as before. Older mini-défis with the gap in the question text are not coloured. The admin builder's « Code à compléter » box stays a plain textarea. course-details.js v41, css `20261210-code-palette`.
- Assets: course-details.js v36, course-details.css `20261210-quiz-code`, lesson-tools v2. Quiz-related tests 69 pass / 14 skipped (DB). Player checked with a static preview only, not a real lesson page.

### 2026-12-10 (later) — Synta Studio: edit lessons in place (lesson popup with upload progress) — no database change

- « Contenu du chapitre » is now the chapter's lesson list. Each video/document lesson shows its mini-défis and its files (« Documents et séries »), with move up/down, Modifier, delete, « + Mini-défi », « + Fichiers ».
- Mini-défis per lesson without schema change: a quiz lesson belongs to the lesson it follows in `order_index`. Adding a mini-défi or moving a lesson rewrites `order_index` of the chapter's lessons (PATCH `/api/admin/lessons/:id`). Quizzes before the first lesson are listed in a « Mini-défis avant la première leçon » block. Deleting a lesson also deletes its mini-défis (confirmed).
- « Fiches de révision » and « Séries d'exercices et fichiers » were the same thing for students (lesson `pdf_key` + `learning_resources` are served together by `GET /api/content/lesson/:id/resources`), so Studio shows one « Documents et séries » list per lesson.
- Lesson popup (create and edit): title, description, type, duration (minutes), « Aperçu gratuit », a video drop zone and a multi-file drop zone; each upload row shows its own progress bar and percentage (XHR to the signed R2 URL), can be cancelled, files over 25 MB are refused before upload.
- Shared `public/admin/js/lesson-tools.js` + `css/lesson-tools.css` (`LessonTools`): file and video uploads with progress, thumbnails, and the 3-question mini-défi builder (now a `<dialog>`). `pages/courses.html` uses it instead of its own copies (same behaviour; its quiz modal markup/CSS removed). `studioChapter` now also returns lesson `description` and quiz `content`.
- Tests: admin-studio 6/6, security 42/42; course-page tests are skipped without DB. Browser-checked with mocked APIs only: real R2 uploads (progress, CORS) not exercised.

### 2026-12-10 (later) — Synta Studio: separate « Cours » / « Formation » pickers with class labels — no database change

- New chapter and « Associer » forms have two selects: Cours (school courses) and Formation (`audience_type = 'general'`). One or both may be picked; picking both links the chapter to each.
- Every course label in Studio shows its class (« Info Progress — Bac Math + Bac Sciences »), using the course's own « Public cible », else the classes of its offers (same rule as the live sessions page). Shared helper `public/admin/js/course-labels.js` (`CourseLabels.describe`). A course with no audience and no classed offer is listed under Formation as « (public à classer) »; a classified school course with no levels shows « classe à définir ».
- Browser-checked with mocked APIs only.

### 2026-12-10 (later) — Synta Studio: edit activities in place, rename/delete chapters — no database change

- Each chapter row (and the chapter header) has « Renommer » and « Supprimer ». Delete: `DELETE /api/admin/studio/chapters/:id` (requireAdmin), one transaction with an `admin_audit_log` entry `chapter.delete`. Existing cascades remove lessons, their `learning_resources` rows, course placements and student progress on those lessons; R2 objects are not removed (same as lesson deletion). A FK that blocks (student answers without cascade) returns 409. The browser asks for confirmation naming the affected courses.
- Entraînement / Défis de code: « Nouvelle activité », « Nouveau défi de code » and a click on an activity open the Banque d'activités editor in a dialog (`learning-bank.html?embed=1&edit=<id>` or `&new=<type>&courses=<ids>`). New activities are prefilled Premium with the chapter's courses checked (that course link is how they appear in Studio). `learning-studio.js` embed mode shows only the editor and posts `saved` / `closed` to the parent; asset versions bumped (js v2, css v4 on all three learning pages).
- « Nouveau défi de code » is disabled when `code_challenge` is not in `/api/admin/learning/meta` types (held migration 202612080001).
- Tests: `tests/admin-studio.test.js` 6/6, `security.test.js` 42/42; `learning-engine.test.js` skipped (needs DB). Browser-checked with mocked APIs. Still NOT run against PostgreSQL.

### 2026-12-10 — Synta Studio (chapter workspace) and grouped admin sidebar — no database change

- Sidebar (`admin/dashboard.html`, `admin/admin.css`): Vue d'ensemble, then collapsible groups Pédagogie (Synta Studio, Gestion des cours, Matières & formations, Programmes & compétences, Banque d'activités), Séances (Séances Live, Séance gratuite), Étudiants (Liste, Modération Camarades), Commercial (Offres, Paiements), Gamification (XP et niveaux, Avatars). Same page ids and feature-flag probes; a group hides while all its pages are hidden; open groups are remembered in localStorage; the group of the open page expands.
- Synta Studio: see ARCHITECTURE.md. Chapter sections: Cours et notions, Fiches de révision, Mini-défis, Séries d'exercices et fichiers (readiness x/4). Course sections: Entraînement, Défis de code, Replays et séances, shown for the chapter's linked courses.
- Limits that would need a schema change (not done, owner asked for none): Banque d'activités items and replays cannot be attached to one chapter, only to a course; no chapter draft/published state (each course keeps its own publish state); lessons are still edited in « Gestion des cours ».
- Tests: `tests/admin-studio.test.js` (4, fake DB). `security.test.js` 42/42 (`--experimental-vm-modules`). Checked in the browser with mocked APIs at 1600px and 375px (list → chapter → back). NOT run against PostgreSQL: no local DB was up — open Studio once on a real database before relying on it.

### 2026-12-09 — Admin dashboard and live page layout polish

- `admin/pages/overview.html`, `js/overview.js`, `css/overview.css` (asset `?v=2`): Inter font (the page fell back to a serif), full-width layout up to 120rem, month arrows and « Ce mois-ci » reset. Each forecast card has a stacked bar of its three parts; the following month is the highlighted card. « Paiements à suivre » (en retard / sans échéance) is its own card. The calendar shows session time and title in each day on desktop and a count badge on phones; the selected day lists start–end times. Activity entries keep Arabic names left-aligned. Same API, no backend change.
- `admin/pages/sessions.html`: the replay archive is no longer capped at 66rem; courses of a level sit in a responsive grid. Header buttons are grouped on the right; phones get a two-column stat grid and full-width view tabs. The pressed view tab keeps its colour on hover.
- Checked in the browser against mocked APIs at 1456px and 375px; no local database was running. `session-manager.test.js` browser cases skipped (no browser/DB).
- Known stale test: `tests/timed-offers.test.js:654` still waits for `#finance-breakdown`, which the planning dashboard removed earlier on 2026-12-09.

### 2026-12-09 — Admin planning dashboard

- Added monthly gross sales forecasts, an upcoming-session calendar in Tunis time, and registration and purchase activity with a header badge. Reports are read-only and require the admin role.
- Revenue uses the completed transaction ledger, due installments, and the next possible renewal per monthly offer and student. Wallet funding is excluded to avoid double-counting. No migration.

### 2026-12-09 — Replay archive layout

- Published replays are ordered by the target course’s earliest level in the 2ème, 3ème and Bac sequence. Other courses follow, with training categories used for sorting when available.
- The archive column is width-limited, with level shortcuts, course counts and expandable months.

### 2026-12-09 — Admin replay archive by course

- Séances Live separates upcoming sessions, sessions to process, and published replays. The published archive groups by linked course and month, with title search and class-aware course filters.
- This is an admin display change. A replay can appear in its original and shared course groups without creating another recording.

### 2026-12-09 — Replay-only sharing for finished sessions

- The admin can choose or remove target courses independently of the Zoom session audience. One private R2 recording is reused. The new association migration is additive.
- Production verification is pending. No production shares or files were changed.

### 2026-12-09 — Admin course deletion and timed offer access

- Added an active-student preview, confirmed course deletion with shared-chapter preservation, and a red access-removal action for timed installments that preserves payment history.
- No migration. Production deployment and use on real accounts are pending.

### 2026-12-09 — Entraînement session lifecycle fix + « Défis de code » gap (local commit, approved under the freeze)

- **Reproduced (headless Chrome, before any change):**
  1. After « Terminer » the finished session is cleared, but the `?session=rapide` history entry stays. Going forward onto it made `enterSession` silently build a new session with 0 answers and open exercise 1. After a back, the hero showed « Continuer mon entraînement · 0 sur 6 fait ».
  2. Closing the sheet (X or Android back) after the last answer, before « Voir mon bilan », left an unfinished stored session with every answer recorded. The hero offered « Continuer … 6 sur 6 faits ».
- **Fix (`public/js/practice-player.js`, v8):**
  - `popstate` calls `route(true)`. On history navigation, a session URL with nothing stored for it returns to the hub instead of creating a session. A fresh page load of the URL still builds it, as before.
  - New `allAnswered(session)`: `renderHero` and `leaveSession` clear a session whose every step has a result.
  - No server, XP, attempt or schema change.
- **« Défis de code »:** `.px-code-entry` margin `0 0 24px` → `16px 0 24px` (practice.css `?v=20261209-code-gap`). Measured 16 px at 1280 and 375 px.
- **Tests:**
  - New `learning-practice-hub` browser subtest « session lifecycle »: summary and Terminer, forward, reload, explicit revision without XP, genuine resume after reload, close after the last answer, Android back.
  - Against the unfixed player it fails on the forward step.
  - `learning-code-challenges` asserts the 16 px gap on desktop and mobile.
  - Results: practice-hub 8/8 (in one of three runs the existing walkthrough failed on « 2 nouveaux succès », the known user- and date-dependent intermittent failure; the new subtest passed every time). code-challenges 10/10, daily-quiz 7/7, achievements 17/17, player 1/1, practice-subjects 6/6, xp-economy 11/11, profile-menu 12/12.

### 2026-12-09 — Production dependency security remediation (lockfile only, local commit)

- **Change:** `backend/package-lock.json` only, through `npm audit fix --omit=dev --package-lock-only` (no `--force`). `package.json` is unchanged and dev dependencies are untouched. 14 production packages, all patch or minor updates (see CHANGELOG); Express stays 4.x.
- **Audit (`npm audit --omit=dev`):** 8 → 0 after a clean `npm ci`.
  - The full audit still reports 3 high findings in dev-only build tools (picomatch, minimatch, brace-expansion, under nodemon/tailwindcss). They are not in the production image and were not changed.
- **Other manifests:**
  - `collaboration/` (relay): 0 findings.
  - `collaboration/Dockerfile.runner`: no npm dependencies.
  - The relay image also installs the backend's production dependencies, which are now clean.
  - `onboarding/` (Next.js; next, sharp, source-map-js) and the root `package.json` (ws via @google/genai) have findings but are not deployed by any Coolify Dockerfile. Not changed.
- **Compatibility:**
  - Every updated package declares Node ≥ 20 or lower, and the lockfile stays version 3.
  - Smoke test on Node 26 and Node 24 passed: bcrypt, R2 presigned URLs and the XML body of `DeleteObjects`, `trust proxy` 1 hop, JSON/urlencoded/qs parsing, the 413 body limit, and a ws round-trip.
  - Node 20 (production image) was not run locally: neither Node 20 nor Docker is installed here.
- **Regression (sequential):** 22 backend suites, 262/262: security, session renewal, CSP, deposits, timed offers, R2/Zoom recordings, replays, multi-audience live, free session, social/avatars, Code Pratique, Bugi, catalogue, homepage, Video.js. `npm run build:css` builds.
- **Relay `relay.test.mjs`:** fails on « durable ack » (`checkpoint_unavailable`), identically on the **old** lockfile (A/B run), so the failure is not caused by this change. Ensemble is off in production (`PRACTICE_ENSEMBLE_ENABLED=false`). Not investigated (freeze).

### 2026-12-09 — Final security and production readiness audit (release candidate `11abab2`)

- **Verdict:** CONDITIONAL GO. No confirmed security vulnerability and no P0/P1 blocker.
- **Full regression:** sequential run on `11abab2`, clean tree, nothing else using the test database. 52 files, 505 tests.
  - 47 files green.
  - `session-migration-compatibility` 0/14: stale inventory in the test (the three newest learning migrations were not listed as post-snapshot files). Fixed in this commit, test only; 14/14 after.
  - `learning-daily-quiz` and `learning-xp-economy` « Quiz du jour »: the tests assume ≥ 3 questions, but the planner's documented minimum is 2 (`QUIZ_MIN_ITEMS`, 5-minute budget). The order is seeded per user and day, so the result depends on the random test user. Not a product defect; green on rerun. Test assumption left unchanged (no assertion weakened); to align later.
  - `free-session-funnel` booking popup: a race in the test. The popup's background refresh can bring back the session time from before the test's database update, and the popup correctly re-renders from server data (`live-session-popup.js` l. 229). One rerun also failed « published occurrence migration… » without captured details. 21/21 in three later runs.
  - `sidebar-rail-browser` 2/5: the known tooltip and CodeMirror failures, which also fail on unchanged commits.
- **Security checks:** `zoom_start_url` is written only server-side and read only by the `requireAdmin` host redirect. `password_hash` is never returned. No secret literals in tracked code. Every API route has auth (router-level `use` or guard spreads); public routes are limited to safe data. No request value is concatenated into SQL. CORS denies by default; helmet is on; the CSP is report-only (known). The Docker image runs as non-root.
- **Not run:** `npm audit` (no npm on this machine). The owner should run `npm audit --omit=dev` in `backend/`.
- **Known HIGH items (BUG-004/005/007) are not release blockers:** they are pre-existing and functional, not security issues. BUG-009 is partly addressed by `authRateLimit` on the auth routes.
- **Recommended public-release flags:**
  - `LEARNING_PILOT_USER_IDS` empty, with `LEARNING_XP_ALL_STUDENTS=true`.
  - Studio, practice, XP and quiz server grading on.
  - `LEARNING_LESSON_EVIDENCE=false` until the video-XP pilot check is recorded.
  - `LEARNING_PRACTICE_XP_ENABLED=false`.
  - Social, Ensemble, timed offers and multi-audience unchanged.

### 2026-12-09 — Corrected XP economy migration promoted (`afa44ac`); test setups adapted (`3f87ea1`)

- **Promotion:** `database/migrations/202612100001_xp_economy_launch.sql`, unchanged, SHA-256 `b29ca4716aa3f567ea3ca60bd87ce44deb03a502ad16ef4f752f2f7c894d471a`.
  - Owner confirmed in production: `202612090001` applied, no `202612100001` row, `xp_levels` = 100 rows (1…100), and a fresh backup.
  - The next deploy applies it, which turns on the launch economy (BR-39).
- **Full active sequence, checked with the real runner (`scripts/migrate.js` via `tests/migration-runner-fixture.js`):** on a fresh database it applies, then a second run reports « already applied ». 100 levels on the new curve, ranks 1/8/16/25/35/46/56/67/79/92.
- **Test setups:**
  - `learning-xp-economy` reads the migration from `migrations/` and applies it last through the runner.
  - `learning-xp`, `learning-achievements` and `learning-engine` leave it out of their earlier-phase scenarios, since it depends on 202612070001 and 202612090001.
  - `learning-practice-hub` now expects the approved economy rather than the old values:
    - the first solve is +5 plus the one-time +20;
    - the answer that completes the day's first Quiz du jour carries +30;
    - Lina reaches level 5, so « Apprentissage rapide » shows once (successes are not deferred by sessions);
    - the level reached before leaving a session shows once on the next page.
  - No assertion was removed or loosened.
- **Results (one after another):**

  | Suite | Result |
  |---|---|
  | `learning-xp-economy` | 10/10 |
  | `learning-xp` | 18/18 |
  | `learning-achievements` | 17/17 |
  | `learning-engine` | 24/24 |
  | `learning-code-challenges` | 10/10 |
  | `learning-daily-quiz` | 7/7, three runs in a row |
  | `learning-practice-subjects` | 6/6 |
  | `learning-practice-hub` | 7/7 |
  | `lesson-completion` | 1/1 |
  | `learning-player` | 1/1 |
  | `academic-requests` | 13/13 |
  | `personal-avatars` | 12/12 |
  | `tracking-response` | 6/6 |
  | `student-social` | 46/46 |
  | `code-workspace-browser` | 1/1 |
  | `profile-menu-browser` | 12/12 |
  | `camarades-browser` | 18/18 |
  | `avatar-admin-browser` | 8/8 |
  | `social-profile-browser` | 17/17 |

- **Failing, NOT caused by this change (not fixed, no scope expansion):**
  - `course-catalog` (setup, test-only): its « before the catalogue » inventory removes the learning core and XP migrations but not the later ones that depend on them (`202612080001`, `202612090001`, now `202612100001`). It fails identically with the economy file removed, so it has been broken since the `202612080001` promotion.
  - `sidebar-rail-browser`: 3 failures (hover tooltip opacity; CodeMirror height after resize). The test sets no learning flags, so no XP code runs; these are unrelated to the economy. Not investigated further.
- **POTENTIAL FLAKY TEST, `learning-practice-hub` (2026-12-09, for the final release audit):**
  - The run after the Mini Bugi change failed 2 of 7 subtests (with Chrome, around 02:00 local time). The failing subtests and messages were not captured, because the output was summarised.
  - The immediate rerun passed 7/7 with no change to code or assertions.
  - Not hidden and not retried away: capture the full output (`--test-reporter=spec`) on the next failure. It may share a cause with the `learning-daily-quiz` note below (day-dependent Quiz du jour / bonus).
- **POTENTIAL FLAKY TEST, `learning-daily-quiz`:** the first post-promotion run reported 3 failures of 7 (with Chrome). The details were not captured, and it then passed in 4 consecutive runs (3 of them with Chrome). Not hidden and not retried away: watch for it in the final release audit.
- **Legacy replay sharing (owner request 2026-12-09; committed locally, NOT pushed; no migration):**
  - `routes/live.js` `PATCH /:sessionId/details`: a legacy replay sent with several `courseIds` is converted to `any_selected` (course_id NULL, links), with the safeguards documented under « Finished replay administration » in BUSINESS_RULES.
  - `routes/courses.js` `publishedReplayCondition` now matches linked courses, so the original course keeps its preview after the conversion.
  - `admin/js/session-manager.js` (v9): the picker for eligible replays, with the new text. `admin/pages/sessions.html` `courseLabel` uses the course's own « Public cible » (class + branch) when set.
  - Tests: `live-multi-audience` 20/20 (new subtest), `session-manager` 6/6 (new browser test at 390 and 1440 px).
  - **Follow-up, picker with 50–100 courses (verified 2026-12-09):**
    - The course list (capped at 12rem, with internal scroll), search and the modal height were already bounded.
    - Confirmed overflow, fixed: the selected-course chips grew without limit (5,189 px on a phone with 100 selected). They now scroll inside `max-height:7.5rem` (`renderAudiencePicker` in `sessions.html`, shared with « Nouvelle Séance »).
    - New test: `session-manager` « bounded with 100 courses » (390 and 1440 px), 7/7.
    - `live-multi-audience` with Chrome: its browser subtest waited for exactly 2 courses, which the replay-sharing subtest (79c78eb) broke by adding a third. It now waits for the database's course count. 21/21.
  - Not checked against production data: run the conversion on one replay in production first and confirm that a student of each course can open it.
- **Profile menu progression (owner request 2026-12-09; pushed in 256b750):**
  - `partials/header.ejs`: the XP row (`[data-xp-menu]`, same `xp.js` filling, no new request) is the last child of `.profile-menu__head`. It is still a `.dropdown-item` (first in arrow-key order) with the accessible name « Ma progression … ».
  - The « Ma progression » section and heading are gone. « Mes succès » is in « Mon espace », after « Mes camarades », with the same flags (`profile.xp && profile.progression`).
  - CSS is in `user.css` (`.profile-menu__xp`, `?v=20261209-menu-progress`).
  - Tests: `learning-achievements` covers it at 1280 / 375 / 320.
- **Mini Bugi hidden in the Entraînement hero (owner request 2026-12-09, temporary):**
  - The `<img class="px-hero-bugi">` is an EJS comment in `pages/practice/index.ejs`, with restore instructions. `/source/study-mini-bugi.webp` is kept, and Mini Bugi is unchanged elsewhere.
  - `practice.css`: two-column hero, card in column 2, no title padding for the illustration (`?v=20261209-no-bugi`).
- **Mini-défi XP, pilot report « no visible XP » (investigated 2026-12-09; no code regression):**
  - Reproduced on a fresh student with `LEARNING_XP_ENABLED` and `LEARNING_QUIZ_SERVER_GRADING` on, all migrations applied (`learning-xp-economy`, new subtest): first pass at 2/3 = +30 (15 + 15 « premier mini-défi »), another Mini-défi +15, a repeat 0. Ledger, bonus, header summary and drift are all consistent.
  - Mini-défi XP exists ONLY when `LEARNING_QUIZ_SERVER_GRADING` is also on for that student (same pilot rules). When it is off, the quiz is graded in the browser through the legacy path, and no event or XP can be created.
  - Likely cause in production: that flag is off. `.env.example` defaults it to `false`, and it is separate from `LEARNING_XP_ENABLED`. The owner can check it in Admin → XP → Statut (« Mini-défis corrigés par le serveur »).
  - Other possible explanations: the student had already passed that same Mini-défi, or did not have course access at the moment of the pass.
- **Empty-course rule corrected (BR-06a, owner request; committed locally, NOT pushed):** empty = no chapter AND no published replay. Live sessions the student can access still keep a course reachable.
  - `routes/courses.js`: one shared `publishedReplayCondition`, used by the course page previews and by the catalogue's new `chapters_count` / `has_published_replays`.
  - `public/js/courses.js` `isComingSoon` uses them (`courses.js?v=16`).
  - The `course-catalog` fixtures cover the four combinations and give the Commencer / Découvrir courses a chapter.
  - Tests: `course-catalog` 12/12 (with Chrome). Focused regressions: `live-multi-audience` 20/20, `security` 41/41, `timed-offers` 18/18, `account-deposit-bugi` 15/15, `content-security-policy` 7/7, `course-markdown` 1/1, `profile-menu-browser` 12/12.
- **`course-catalog` (earlier note, now resolved by the entry above):** the setup now leaves out `202612080001`, `202612090001` and `202612100001` (test-only, local commit, not pushed), and 9 of 10 subtests pass. One browser assertion still fails, and it is not caused by the setup or the economy:
  - expected actions `Commencer`, `Continuer`, `Découvrir le cours`; got only `Continuer`.
  - Only one fixture course has lessons. Since `18bd7f9` (2026-12-04), a course with no lessons, quizzes or live sessions shows « Les leçons arrivent bientôt » without an action button (`public/js/courses.js` `isComingSoon`).
  - The fixture (2026-12-03) predates that rule. The failure was hidden behind the broken setup. Owner decision pending: give the fixture courses content (test data only), or treat it in the release audit.
- **`sidebar-rail-browser`:** left for the final release audit (genuine user-facing bug or unstable browser test).

### 2026-12-09 — P0 fixed locally: XP economy migration refused by the deploy runner; promotion reverted

- **Incident:** the promoted `202612100001` (commit `3818e1c`) contained `DELETE FROM xp_levels`. `scripts/migrate.js` refuses any migration containing `DELETE FROM`, `TRUNCATE`, `DROP TABLE/SCHEMA/DATABASE` or `DROP COLUMN`, before opening its transaction. So a deploy would have stopped before the app started.
  - The economy test had executed the SQL directly and missed it.
  - All 8 learning suites failed at their migration setup step, not on application behaviour.
- **Done:**
  - The promotion was reverted and pushed: `9de4516`, so the file is held again in `pending-migrations/`. The code commit `ff19d85` stays; it grants nothing until the migration runs.
  - The held file now updates the 100 `xp_levels` rows in place, in two stages (shift levels > 1 by +1 000 000 000, then set the final values). This keeps UNIQUE, `threshold >= 0` and the « level 1 = 0 » rule valid; the largest intermediate value is 1.1 × 10⁹, below the INTEGER maximum. No other change.
  - New sha256 `b29ca4716aa3f567ea3ca60bd87ce44deb03a502ad16ef4f752f2f7c894d471a`.
  - The runner guard is untouched.
- **Tests (all run one after another):**
  - `learning-xp-economy` 10/10 now goes through the production runner. It checks a forced late failure (nothing kept, not recorded), the real run, the recorded checksum, a re-run (« already applied ») and the upgrade from the seed curve with existing students.
  - A scratch fresh-database run of the full sequence, with the file in its sorted place, applied it and then reported « already applied »: 100 levels, 0 off-curve, ranks 1/8/16/25/35/46/56/67/79/92.
  - Regressions: `learning-xp` 18/18, `learning-achievements` 17/17, `learning-engine` 24/24, `learning-code-challenges` 10/10, `learning-daily-quiz` 7/7, `learning-practice-subjects` 6/6, `learning-practice-hub` 7/7, `lesson-completion` 1/1, `learning-player` 1/1.
- **Before promoting again (owner):**
  - Confirm that production `schema_migrations` has NO row for `202612100001_xp_economy_launch.sql`.
  - Optionally check `SELECT COUNT(*), MIN(level), MAX(level) FROM xp_levels` (expected 100, 1, 100).
  - Promotion needs separate approval. When it is promoted, the tests that replay `migrations/` may need setup updates; to be checked at that time.

### 2026-12-09 — Launch XP economy (BR-39) — code pushed (`ff19d85`); migration HELD

- **Migration (owner approval needed to promote):** `database/pending-migrations/202612100001_xp_economy_launch.sql`, sha256 `b29ca471…471a` (corrected; see the entry above). It changes:
  - the new curve and rank boundaries;
  - the ledger kind 'bonus';
  - `xp_settings.discovery_bonuses`;
  - a fair one-time credit for existing students;
  - silenced catch-up celebrations.
  - Promote it only after `202612090001` is applied in production. Promoting = moving it unchanged to `database/migrations/`.
- **Code (inactive until the migration runs; safe to deploy before it):**
  - `services/learning/xp.js`: discovery bonuses granted inside `awardForEvent` under the totals row lock, outside the daily caps. Also `awardDiscoveryIfEnabled` (Quiz du jour), `mergeAwards`, `publicAward.bonus` and the history label.
  - `services/learning/practice.js`: `recordDailyQuizProgress` grants the Quiz du jour bonus and the completing answer carries it.
  - `services/learning/achievements.js`: `RECONCILE_VERSION` 2, applied only once `discovery_bonuses` exists.
  - Client: `xp.js?v=5` « +N XP (dont B de bonus découverte) »; `practice-player.js?v=7` shows it after a wrong quiz-completing answer.
- **Tests, run one after another on disposable PostgreSQL:**
  - New `tests/learning-xp-economy.test.js` passes 10/10. It covers thresholds and rank boundaries, the migration (idempotent, constraints, ranks unchanged), existing-student credit and silence, live bonuses, caps, concurrency, the lifetime maximum, the Quiz du jour, class change, and no extra events or days.
  - Regressions pass: `learning-xp` 18/18, `learning-achievements` 17/17 (the reconcile-version assertion now expects 1 before this migration), `learning-daily-quiz` 7/7, `learning-engine` 24/24, `learning-practice-hub` 7/7 (Chrome), `learning-code-challenges` 10/10, `lesson-completion`, `learning-player`.
- **Not verified:** the bonus wording was not checked by eye in a browser with the migration applied (no browser test applies it).
- **Known limits:**
  - A past Quiz du jour without « Sans faute » left no evidence, so it is not credited until the next completion.
  - If a student's first action after the deploy itself reaches an achievement, the one-time v2 reconciliation that runs in the same transaction stores it as seen (no popup). This is the same behaviour as v1.
  - Bonus amounts have no Studio editor (SQL in `xp_settings`).
- **Next:** owner review, then push; promote `202612100001` with separate approval.

### 2026-12-09 — Mid-session level-up toast fixed; comparison modes pushed

- **Fix (owner-approved):** in an Entraînement session, `xp.js` `reward()` now refreshes with `deferLevel`. Streak and successes still update and show at once, but the pending level/rank note is left to the session summary, which marks it celebrated.
  - If the session is left before its summary, the level-up stays pending on the server and shows once on the next page.
  - Outside sessions nothing changed. `xp.js?v=4`.
- **Tests, run one after another:**
  - `learning-practice-hub` passes, with new checks: no repeat after the summary, and a pending level-up shown once on the next page.
  - `learning-achievements` 17/17, `learning-xp` 18/18, `learning-daily-quiz` and `learning-practice-subjects` (13 together) pass.
  - `learning-xp.test.js` now leaves `202612090001` out of its Phase 2 scenario, the same test-setup consequence of the promotion as `learning-engine`.
- **Production update for the two numeric challenges:** after the deploy, import `docs/learning-pilot/code-challenges-pilote-maj-numeric.json` (« Vérifier », then « Importer »), then « Publier » both activities.
  - The file contains only these two activities, identical to the pilot file, with `onExisting: "update_draft"`.
  - Each activity gets version N+1, and earlier attempts stay on their version.
- The KNOWN BUG below is fixed by this entry.

### 2026-12-09 — Code challenge output comparison modes — committed locally, not pushed

- **Feature:** `evaluation.compare` = `lines-trimmed` (default, unchanged) | `whitespace` | `numeric` (BR-37, `docs/LEARNING_ACTIVITY_IMPORT_FORMAT.md` §4.1).
  - The comparison code is in one module, `backend/public/js/code-output-compare.js`. The browser loads it with `import()`; `services/learning/types/code.js` imports it for validation.
  - No migration (the field already lived in the `evaluation` JSONB). No server-side runner, no XP change, no new dependency.
- **Pilot content:** `docs/learning-pilot/code-challenges-pilote.json` sets « Maximum de trois entiers » and « Somme des chiffres » to `numeric`.
- **To apply in production (owner, after deploy):**
  - Option 1: in the Studio, add `"compare": "numeric"` to these two activities' `evaluation` and « Publier ».
  - Option 2: re-import a file containing only those two activities with « Mettre à jour le brouillon », then « Publier ».
  - Do not re-import the whole pilot file with « Mettre à jour le brouillon »: it would create needless drafts for « Pair ou impair » and the table.
- **Tests:**
  - `code-output-compare` (new, unit): 12 of 12 pass.
  - `learning-code-challenges` (with Chrome): 10 of 10 pass. This includes the published → draft → version 2 update workflow, the descriptive print accepted in numeric mode, the ambiguous print refused, and exact challenges unchanged.
  - Related regressions, run one after another: `learning-achievements` 17/17, `code-workspace-browser`, `content-security-policy` and `learning-engine` (24/24 after the fix below) pass. `learning-practice-hub` fails one assertion, described below.
- **Test setup after the migration promotion:** `learning-engine.test.js` now also leaves `202612090001` out of its « before Phase 1 » scenario, like the XP and code-challenge migrations. Separate commit.
- **KNOWN BUG, found here and not fixed (Phase 3D frozen, owner decision needed):** `learning-practice-hub` reports « no stacked toasts: the summary is the celebration » (1 toast instead of 0).
  - It shows up now because the promoted achievements migration applies in that test.
  - Likely cause: in an Entraînement session, `practice-player.js` strips `levelUp`/`rankUp` before `SyntaXP.reward()`, but `reward()` then calls `refresh({ fromAction: true })`, which replays the pending `data.celebrate` level note. The result is a « Niveau N atteint » toast during the session, on top of the summary that celebrates it.
  - Proposed fix (small, `xp.js` only): when a session already shows the result inline (`status: 'shown-inline'`), refresh without the level/rank note. Streak and achievements stay unchanged.
  - Production impact: pilot students, once the next deploy applies the migration.

### 2026-12-09 — Phase 3D pushed; migration 202612090001 promoted; profile-menu test fixed (local)

- **Pushed:** the four Phase 3D commits are on `origin/main` (`1318073`).
- **Migration promoted:** owner-approved promotion of `202612090001_learning_achievements_streaks.sql` to `database/migrations/` is pushed as `a46f80d`.
  - Content unchanged, SHA-256 `8b958f1f…f6ae`.
  - It runs at the next deploy, before the app starts. The Phase 3D features stay invisible until it has been applied.
  - Pilot flags are unchanged.
- **Profile menu « focus moves into the menu »:** this was a test-setup problem, not an accessibility bug.
  - The fixture student is new, so `/dashboard` opens the modal « Bienvenue » sheet, and the modal makes the header inert.
  - The test now closes the sheet first, the same way `free-session-funnel` does. No assertion was changed.
  - `profile-menu-browser`: 12 of 12 pass. That covers keyboard navigation, Escape, outside click, the bell and the drawer, and mobile widths.
- **Achievements test:** `learning-achievements.test.js` now reads the promoted migration from `migrations/`. The bulk run leaves it out so the « before the migration » checks still apply, the same pattern as `learning-code-challenges`. 17 of 17 pass.
- **Local only:** these test fixes are committed locally and not pushed.
- **Not rerun after the promotion:** the other suites that apply every file in `migrations/`.

### 2026-12-09 — Phase 3D FROZEN; official sounds installed — committed locally, not pushed; migration still HELD

- **Owner decision:** Phase 3D functionality and UX/UI are approved and frozen. The next priorities are educational content, teacher productivity and the production launch, not more gamification.
- **Sounds:**
  - The 7 MP3s from `Synta_Official_Sounds_V3.zip` (original, synthesized) are in `backend/public/source/sounds/` and registered in `AVAILABLE` (`learning-sounds.js` v2). There are no other changes.
  - Real playback, muting, priority, mobile profile, and no sound on navigation, reconciliation or duplicates were verified in Chrome. No physical device was tested.
- **Migration:** `202612090001` is still HELD; SHA-256 unchanged, `8b958f1ff76229098c469a3f4878cbbb65bd4ff378417e1b9f87b34fba23f6ae`.
- **Tests:** `learning-achievements` 17/17.
  - The affected suites were run sequentially (`--test-concurrency=1`): `learning-xp`, `learning-practice-hub`, `learning-daily-quiz`, `learning-practice-subjects`, `learning-engine`, `learning-code-challenges`, `code-workspace-browser`, `security`, `content-security-policy` and `profile-menu-browser`. Result: 130 pass, 2 fail.
  - The 2 failures are the known `profile-menu-browser` « focus moves into the menu » failure (the subtest and its parent), which already failed before Phase 3D.
- **Next (owner approval required):** push the local Phase 3D commits; promote `202612090001` in its own commit; deploy; run the pilot smoke tests (header, streak, Mes succès, First Code in Code Pratique, sounds on a real phone).

- **Visually approved (unchanged):** the gallery, the centered celebrations and the global header.
- **Streak popover made compact:** about 280 × 150 px on desktop, with the 46 px flame beside the number and record, the week below, one status line and the (i) control. It adapts on phones.
- **Quiz du jour day recorded immediately:**
  - `recordDailyQuizProgress` (`services/learning/practice.js`) runs after each committed server-graded practice answer. It uses the hub's query (now shared as `HUB_ACTIVITIES_SQL` and `hubCard`) and `dailyQuiz`.
  - An imperfect quiz now counts the moment its last answer is graded; reopening the hub is no longer needed. « Sans faute » is unchanged.
- **Tests:** `learning-achievements` 17/17, including a new all-wrong quiz test (no hub revisit, no XP, no « Sans faute ») and size checks on the popover. `learning-practice-hub`, `learning-daily-quiz`, `learning-practice-subjects`, `learning-engine` and `learning-code-challenges` pass.
  - `learning-xp` passes 18/18 alone. It failed once only when run in parallel with the other suites on the same server.
- **Next:** superseded by the entry above.

### 2026-12-09 — Phase 3D UX and sound polish + code-challenge direct-link fix — committed locally, not pushed; migration still HELD

- **Changed:**
  - a centered success/rank card; XP and streak rising from the header (no XP toast);
  - a compact streak popover with the rule behind (i);
  - the « Mes succès » badge gallery with a details dialog;
  - the `learning-sounds.js` service with a « Sons » toggle (profile menu);
  - answer and quiz-completion sound hooks (practice player, lesson mini-défi, Défis de code).
  - Details: the « UX and sound polish » section of `docs/LEARNING_ENGINE_PHASE3D_REPORT.md`, BR-38. Achievement conditions, XP, streak rules, flags, pilot isolation and the migration are unchanged.
- **Sounds — BLOCKED on assets:**
  - No official audio file exists in the repository, and none was downloaded, so every event is silent.
  - To enable them, add `backend/public/source/sounds/{answer-correct,answer-incorrect,xp-gained,streak-extended,quiz-complete,level-up,achievement-unlocked}.mp3` and list them in `AVAILABLE` (`learning-sounds.js`).
- **Fixed — the `learning-code-challenges` « mobile failing » timeout:**
  - It was a genuine bug, not a flaky test.
  - A direct `?defi=` link booted twice (DOMContentLoaded + Turbo's first `turbo:load`). The second load opened a second attempt and re-rendered the challenge mid-verification, silently abandoning « Vérifier ma solution ».
  - `code-challenges.js` v4 loads each challenge once. Test assertions are unchanged, plus a one-attempt check.
- **Tests (local PostgreSQL 18 + Chrome):** `learning-achievements` 16/16 (twice), `learning-code-challenges` 9/9.
  - Also passing: `learning-xp`, `learning-practice-hub`, `learning-daily-quiz`, `learning-practice-subjects`, `learning-engine`, `code-workspace-browser`, `security` and `content-security-policy`.
  - Still failing, as before: `profile-menu-browser` « focus moves into the menu ».
- **Next:** owner review of the polish in the pilot, and delivery of the 7 official sounds. With separate approval: push, then promote `202612090001` in its own commit.

### 2026-12-09 — Phase 3D: achievements, learning streak, header progression — committed locally, not pushed; migration HELD

- **Built:** `services/learning/achievements.js`; hooks in practice submit, lesson mini-défi finish, video lesson evidence and the hub (Quiz du jour). Also: the `/app/succes` page, the header XP and streak buttons with popovers (wallet balance removed from the header for everyone), and the achievement celebration in `public/js/xp.js` v2. Rules: BR-38. Details: `docs/LEARNING_ENGINE_PHASE3D_REPORT.md`. Screenshots: `docs/learning-pilot/phase3d-screenshots/`.
- **Migration:** `database/pending-migrations/202612090001_learning_achievements_streaks.sql`, SHA-256 `8b958f1ff76229098c469a3f4878cbbb65bd4ff378417e1b9f87b34fba23f6ae`. Not promoted. Without it, the only visible change is that the wallet balance leaves the header.
- **Unchanged:** XP amounts, caps, dedupe, levels and ranks; flags (no new one; `LEARNING_PRACTICE_XP_ENABLED` stays false); pilot isolation; wallet page and checkout; Code Pratique, Focus Mode, Ensemble.
- **Tests (2026-12-09, local PostgreSQL 18 + Chrome):** `learning-achievements` 16/16 (Chrome part included).
  - Also passing: `learning-xp` 18/18, `learning-practice-hub` 7/7, `learning-daily-quiz` 7/7, `learning-practice-subjects` 6/6, `learning-engine` 24/24, `learning-types` 9/9, `learning-player`, `security` 41/41, `content-security-policy` 7/7, `live-multi-audience` 20/20, `timed-offers` 18/18 and `code-workspace-browser`.
  - Three test files still read `202612080001` from `pending-migrations/`: `learning-code-challenges`, `code-workspace-browser` and `learning-engine`. Fixed to read it from `migrations/`, where commit 49de645 moved it.
- **Failures not caused by Phase 3D:**
  - `learning-code-challenges`: the browser step « mobile failing » timed out (verification at 375 px). It failed the same way on a clean checkout of 49de645 (with the path fix only) and passed on 2026-12-08. **Resolved by the polish entry above:** it was the direct-link double load.
  - `sidebar-rail-browser`: the tooltip failure, plus the CodeMirror width check that follows from it. `profile-menu-browser`: « focus moves into the menu ». Both are the known earlier failures.
- **Next:** owner review in the pilot. With separate approval: push the code, then promote 202612090001 in its own commit. Investigate the code-challenge mobile verification timeout separately.

### 2026-12-08 — Code Pratique workspace + Focus Mode — committed locally, not pushed

- **Built:**
  - `public/js/code-workspace.js` and `public/css/code-workspace.css`: the Solo split workspace (statement | editor over a Console / Tests / Variables dock), resizers, editor and console expansion, the catalogue drawer, and the phone views Énoncé / Code / Résultats.
  - Focus Mode in every non-embed mode. It uses native fullscreen, with an immersive fallback.
  - `code-challenges.js` (v2) renders the challenge brief and test results into the workspace.
  - Details: `docs/CODE_PRATIQUE_WORKSPACE_REPORT.md`.
- **Unchanged:** Skulpt/Pyodide execution, the verification worker and its limits, drafts, access, the pending migration, XP, Entraînement and the Quiz du jour. Ensemble keeps its own layout; only Focus Mode was added there.
- **Tests:** `code-workspace-browser` passes (Chrome; 1280 / 1440 / 375 / 320 / 390 px). `learning-code-challenges` 9/9. `content-security-policy`, `security`, `learning-types`, `learning-practice-hub`, `learning-daily-quiz` and `learning-player` green.
- **Pre-existing failures (also fail on 2870e60):**
  - `sidebar-rail-browser`: the tooltip fails, and the CodeMirror width check fails because the tooltip failure leaves the rail collapsed.
  - `profile-menu-browser`: the « focus moves into the menu » check on `/dashboard`.
- **Not verified:**
  - real native fullscreen (headless Chrome refuses it; the sync is tested with a Fullscreen API stand-in);
  - a real phone keyboard;
  - a live Ensemble session (only the Ensemble page shell was checked).
- **Next:** owner review on a real phone and desktop, then push with Phase 3C after approval.

### 2026-12-08 — Phase 3C v1 « Défis de code » — committed locally, not pushed; migration HELD

- **Built:** `code_challenge` type, catalogue and challenge mode in Code Pratique Solo, browser verification in a terminable Skulpt worker, Entraînement entry by matière, read-only Studio preview, four free pilot challenges (JSON, not imported anywhere). Details and limitations: `docs/LEARNING_ENGINE_PHASE3C_REPORT.md`.
- **Migration:** `database/pending-migrations/202612080001_learning_code_challenge.sql`, SHA-256 `ec87f17c0777b5ba33e13f998a341210d1fc150fde3a472933c99739f6abd149`. Not promoted. Until it is, the Studio and the importer refuse the type with a clear message, and nothing else changes.
- **Rewards:** browser-checked results never create learning events, XP, achievements or verified mastery. `LEARNING_PRACTICE_XP_ENABLED` stays false.
- **Tests:** `learning-code-challenges` 8/8 (Chrome), plus `learning-types`, `learning-player`, `learning-engine`, `learning-xp`, `learning-practice-hub`, `learning-daily-quiz`, `content-security-policy` green.
  - `sidebar-rail-browser` has 2 failures (tooltip; CodeMirror height). They also fail on the unchanged previous commit `30136f0`.
- **Next:** owner review. Then, with separate approval: promote the migration, push and deploy. After deployment, import `docs/learning-pilot/code-challenges-pilote.json` and publish it for the staff pilot only.

### 2026-12-08 — Free session simplified: reserve with the student account, quiz optional (local, NOT committed/pushed/deployed)

- **Finding:** free-session sign-ups already create normal `users` rows (`signup_source='free_session'`); `session_registrations` is only a pending pre-account record. No duplicate identities, no account merge needed. The real friction was the quiz: every reservation (guest or member) required a submitted quiz attempt.
- **Changed (no migration, no new env var, no XP change, Phase 2 untouched):**
  - `POST /api/session/member/book` + `GET /api/session/member/booking` (`authApiMiddleware`; `bookFreeSession`/`bookingStatus` in `services/free-session-funnel.js`). Books the admin-published date for any signed-in free or premium student whose class/section matches; never edits the profile; idempotent; cancelled reservations not revived.
  - `/session/<slug>` redesigned (`views/pages/session/index.ejs`, `public/css/session.css` v7, `public/js/session.js` v11): ticket card with Mini Bugi, audience line, programme, states (visitor / reserve / reserved / join within 5 min / other class / profile incomplete / no date / admin preview). Visitors: `/register` or `/login` with `next=/session/<slug>?reserver=1` → booked automatically on return.
  - `/register` honours `next` (`routes/pages.js`, `register.ejs`, `login.ejs` tabs).
  - Quiz = optional diagnostic for signed-in students only. Old guest attempts (cookie) and `#placement=` e-mail links still complete through the preserved registration step. Admin quiz editor unchanged.
  - Discovery (`services/live-discovery.js`): a date is hidden only if the student can already open it (past participants now see new dates); `reserve_slug` added. Calendar popup books in place; labels « Gratuite » / « Gratuite · réservée » (calendar.js, dashboard.js, live-session-popup.js, popups.css; asset versions bumped).
- **Tests (disposable PostgreSQL 18.6 on 55434 + headless Chrome, mocked Zoom/e-mail/Google):** `free-session-funnel` 20/20 (new: API booking test + browser booking test at 320–1440 px; legacy quiz-first browser steps adapted to seed guest cookies); regression `live-reminder, calendar-design, security, security-quick-wins, content-security-policy, production-readiness, live-multi-audience, shared-course-live-access, live-discovery, student-welcome, session-migration-compatibility` 111/111. Full `npm test` not rerun.
- **Known caveats:** unverified normal-signup students can book and join free sessions (existing free-session exception in `/join`). The optional diagnostic's result-save still requires a confirmed e-mail for non-free accounts (non-blocking message). Booking-only participants have no score (admin shows « - »).
- **Fix (same day):** a date typed in the campaign form (« Date & heure ») created the Zoom meeting but was never published, so the public page said « Bientôt annoncée ». Saving the form (or « Réessayer Zoom ») now publishes that date when no other valid date is published; an explicitly published date is never replaced. Existing campaigns: open and save once. Test added (free-session-funnel 21/21; one run had the known load-sensitive login-step timeout, rerun green).
- **Register from « Réserver ma place gratuite » (same day):** `/register?next=/session/...` now shows a compact form titled « Réserve ta place gratuite » with the session name; Google moves below the form; on phones name, e-mail, both passwords and Continuer fit without scrolling (checked 320×568 to 390×844; short screens hide the tabs, « Me connecter » stays below). Normal /register unchanged.
- **Free-session popup = special event (same day, committed locally, not pushed):** `live-session-popup.js` `showFreeEventDetails` (only `access==='free'`; `#event-modal.is-free-event` in `popups.css`): orange hero with « Événement spécial », « Prêt à relever le défi ? » and Mini Bugi; title, « 100 % gratuite », date, countdown j/h/min/s; one main action (« Réserver ma place gratuite » → « Ta place est réservée ! » + « Voir mon calendrier »; booked: reserved + 5-minute hint, « Rejoindre la séance » appears when the window opens; ended badge); « Plus tard » text button + ×. Premium/included popups keep their design. All popups now use a shared inline countdown « 02 j 01 h 25 min 04 s » (`countdownDisplay`). Same reservation/join/Zoom rules.
- **Bug fixed with it:** the reminder refresh marked any open popup missing from `/api/live/upcoming` as « Séance terminée »; bookable free and locked premium discovery events are never in that list, so they flipped to « terminée » after 15–60 s. Now only events with a join link are marked. Tests: free-session-funnel, live-discovery, calendar-design, important-popup, live-reminder 34/34 (popup checked at 320×568, 375×667, 390×844, 1440×900).
- **Dashboard free-session event card (same day, committed locally, not pushed):** `#free-event-section` under the greeting (`views/pages/dashboard/index.ejs`, `renderFreeEventCard` in `public/js/dashboard.js` v24, styles at the end of `public/css/dashboard.css`). Built from the data « À venir » already loads (`/api/live/upcoming` + `/api/live/discover`, server audience rules); picks a joinable session first, else the nearest. States: « Réserver ma place gratuite » (books through `window.syntaFreeSessions.book`, the popup's single booking path, exposed in `live-session-popup.js`), « Ta place est réservée ! » + « Voir les détails » (opens the free popup), « Rejoindre la séance » (`/api/live/:id/join`); hidden when ended/cancelled/not relevant. Its grid row exists only with `.has-free-event`, so without an event the dashboard is unchanged. Re-renders at join-open/start/end; any reservation (`synta:free-session-reserved`) reloads sessions. The « Séance gratuite · » title prefix of booked sessions is hidden in the card and the free popup. Tests: + dashboard states at 320–1440 px (none, other class, free, premium, reserved, joinable, ended, cancelled); focused suites 43/43. Caveat: the admin « allowed section controls » browser step in free-session-funnel timed out in 2 of ~6 full runs under load (pre-existing area, untouched).
- **Next:** owner review → push → deploy (no migration). Before the session: publish its date in « Configuration de la Session » and check the real page on a phone.
### 2026-12-08 — Entraînement organised by the existing matières — committed locally, not pushed

- **Student page:** matière filter (« Toutes » plus each matière with content, `?matiere=<id>`); school programmes grouped under their matière; « Autres programmes »; « Programmes libres ». Completed states shown. The Quiz du jour stays global.
- **Studio:** a school programme must use a matière (enforced on the server); a non-blocking warning appears when the matière's levels don't match the programme's classes.
- No migration and no XP or access change. Report: `docs/LEARNING_ENGINE_SUBJECTS_REPORT.md`.
- **Tests:** `learning-practice-subjects` 6/6; regressions 56/56 (one earlier parallel run had a quiz-test flake that did not reproduce).
- **Next:** Phase 3C v1 (approved). It is blocked on a local copy of Skulpt for offline browser tests; see the next agent note in the 3C report once written.

### 2026-12-08 — Phase 3B « Quiz du jour » committed locally (a60cdea) — not pushed, not deployed

- **Built:** a daily quiz card under the Entraînement hero.
  - Up to 5 activities and about 5 minutes, chosen deterministically per student and Africa/Tunis day from the activity bank the student can open.
  - Priority: mistakes and never-tried activities, then the oldest revision. Formats are mixed.
  - It is played in the Phase 3A session player.
- **No migration:** the status comes from today's attempts, and the selection from the state before today. There is no new XP rule.
- **Tests:** `learning-daily-quiz` 7/7, `learning-practice-hub` 7/7, `learning-engine` 24/24.
- Report and screenshots: `docs/LEARNING_ENGINE_PHASE3B_REPORT.md` and `docs/learning-pilot/phase3b-screenshots/`.
- **Next:** owner review. Push and deploy only with approval. Phase 3C (Code Pratique Challenges) is not started; it starts with an inspection of the execution environment.

### 2026-12-08 — Phase 3A « Entraînement » practice hub committed locally (3026550) — not pushed, not deployed

- **Owner status before this work:** the Phase 2 staff pilot is active in production. Mini-défi XP, duplicate prevention, levels/ranks, progression, programme creation, import and Entraînement listing were confirmed manually.
- **Built:**
  - hub hero reusing `xp.js`;
  - one recommended action;
  - quick, competency, logic and debug modes (deterministic, `services/learning/practice-modes.js`);
  - programme cards;
  - session player with steps, skip, leave/resume and summary;
  - empty states.

  New endpoint: `GET /api/learning/hub`. No migration, no flag, no XP change.
- **Tests:** `learning-practice-hub` 7/7 (with the browser pass), `learning-engine` 24/24, `learning-xp` 18/18, `learning-types` 9/9. Screenshots are in `docs/learning-pilot/phase3a-screenshots/`.
- **Polish after the owner's review (approved in principle):**
  - Mini Bugi no longer overlaps the XP panel;
  - the mobile hero is more compact;
  - the session modal has an adaptive height and scrolls;
  - the summary is the only level-up celebration (toasts are suppressed, and the level-up is acknowledged on the server);
  - singular/plural forms are fixed;
  - essential icons are inline SVG and work without the icon CDN.

  Details are in report §5b.
- **Next:** push and deploy only with the owner's approval. The Phase 2 pilot checks still open (video XP, class change, next-day cap, rollback drill, real phone) are in report §7. The owner's direction for the next phases is in report §8 and none of it is started: 3B Quiz du jour, 3C Code Pratique Challenges (inspect the runtime first), 3D Achievements.

### 2026-12-08 — Phase 2 is DEPLOYED with all flags off; staff pilot prepared, NOT activated

- **Production runs `origin/main` `9b2bdc5`** (built 01:25 CET). Its static files are byte-identical to `origin/main`. The local commits `849f953` and `72a9a50` (free session) are not pushed and not deployed.
- **Migrations:** Phase 1 is confirmed by the owner. Phase 2 `202612070001` was applied by the deploy: the image runs `migrate && start`, and the runner aborts on a failure or checksum mismatch. One owner `schema_migrations` query is still listed to confirm `b82b6f67…`.
- **Flags:** studio, practice, XP and quiz grading are verified off (their URLs return 404 before auth). Lesson evidence, practice XP, `LEARNING_XP_ALL_STUDENTS` and the pilot list must be read in Coolify.
- **Risk:** there is no record of a backup taken just before this deploy. Take one before the pilot.
- **Pilot:** configuration and acceptance checklist are in `docs/LEARNING_ENGINE_PHASE2_PILOT.md`, awaiting owner approval and the staff student-account IDs. **The pilot list must be set before `LEARNING_PRACTICE_ENABLED=true`:** an empty list opens practice to every student.
- **Next:** the owner runs the §2.1 queries, approves §2.2, then runs the §3 checklist. Phase 3 is not started.

### 2026-12-08 — Phase 2 XP migration PROMOTED (owner authorization), committed locally — not pushed, not deployed, flags off

- **Phase 1 confirmed in production by the owner:** `202612060003_learning_core.sql`, checksum `c30fbedd…e6b8`, applied `2026-12-07 23:38:43 UTC`.
- **Promoted:** `database/migrations/202612070001_learning_xp.sql`, moved with `git mv`, content unchanged; sha256 `b82b6f6786a052cb5aaf87fba68b15bb35a14e27bd6844c9d7d5ed6244382d7b` re-verified after the move.
- **Tests:** fixtures modelling pre-Phase-1 databases now leave the XP file out (`learning-engine`, `course-catalog`, `session-migration-compatibility`); `learning-xp` asserts the checksum. Targeted run all green (report §2.6); full regression not repeated.
- **Deployment readiness:** the next deploy applies `202612070001` before the app starts. Every learning flag stays off; `LEARNING_XP_ALL_STUDENTS=false`.
- **Next (each needs the owner's go):** push → `pg_dump` backup → deploy with flags off → check `schema_migrations` for the checksum above → staff pilot via `LEARNING_PILOT_USER_IDS` (report §2.6). Phase 3 is not started.

### 2026-12-08 — Phase 2 approved; migration promotion conditional on Phase 1 being applied in production (superseded the same day: promoted)

- **Owner approved:** the curve `25·n + 2·n·(n − 1)`, 100 levels and 10 ranks, the XP amounts, the Arabic labels and the progression card. Lifetime XP accumulates after level 100; Prestige is for later.
- **Promotion of `202612070001_learning_xp.sql` is approved, provided** `202612060003_learning_core.sql` is applied in production.
  - That can't be verified from here (no schema info in `/health`, and the production DB was not queried).
  - So it **stays in `database/pending-migrations/`**.
- **Ready to promote:**
  - committed (`8108b94`);
  - sha256 `b82b6f67…2d7b`;
  - dependencies are guarded;
  - additive only.
- **Exact sequence, staff pilot steps and documented known test failures:** `docs/LEARNING_ENGINE_PHASE2_REPORT.md` §2.6.
- **Flags:** every production flag stays off; `LEARNING_XP_ALL_STUDENTS` stays false. No push, no deploy, no Phase 3.

### 2026-12-07 — Learning engine Phase 2 (XP) implemented locally — migration HELD, flags off, not pushed

- **Report:** `docs/LEARNING_ENGINE_PHASE2_REPORT.md`. Rules: BR-36.
- **Built:**
  - XP ledger, rules and caps;
  - 100 levels in 10 ranks;
  - server-graded mini-défis;
  - video watch evidence;
  - student XP UI (profile menu, profile panel, history, toasts, practice chip);
  - admin « XP et niveaux »;
  - official assets in `public/source/gamification/`.
- **Migration:** `database/pending-migrations/202612070001_learning_xp.sql` is **HELD**. It needs separate owner approval; never move it without that. It was rehearsed on a disposable staging copy, where only `schema_migrations` changed.
- **Flags:** `LEARNING_XP_ENABLED`, `LEARNING_QUIZ_SERVER_GRADING`, `LEARNING_LESSON_EVIDENCE` and `LEARNING_PRACTICE_XP_ENABLED` are all off. All of them follow `LEARNING_PILOT_USER_IDS`. With an empty list they stay **off** unless `LEARNING_XP_ALL_STUDENTS=true` is set explicitly (pilot safety, 2026-12-07).
- **Level thresholds:** the owner's curve `25·n + 2·n·(n − 1)` (L100 = 21 879) and Arabic rank labels are seeded (owner review, 2026-12-07; report §2.4). The progression card now shows total XP and « Aujourd'hui : +N XP ».
- **Tests:**
  - `tests/learning-xp.test.js`: 18/18 (now in `npm test`).
  - Full regression: 424 tests, 417 pass. The 7 failures are the same pre-existing set as the Phase 1 baseline (sidebar rail, catalogue browser, CodeMirror resize, profile-menu keyboard).
  - Staging results are in the report §2.
- **Deviation:** no `level.reached` event (it would need a CHECK swap on `learning_events`). `user_xp_totals.celebrated_level` is used instead.
- **Next:**
  1. The owner approves the thresholds and the migration.
  2. Promote the migration unchanged and deploy with the flags off.
  3. Run a staff pilot.
  - Phase 3 (challenges, achievements, streaks) is not started.

### 2026-12-07 — Phase 1 follow-ups committed locally (not pushed); Phase 2 approved for local implementation

- **Phase 1 itself** is in `8be6107` (committed and pushed by the owner). The migration checksum was verified unchanged.
- **Local commits, not pushed:**
  - the R1 Studio audience warning;
  - server grading and access checks for `POST /api/tracking/response`.
  - See CHANGELOG.
- **Phase 2 (XP):**
  - The owner approved the decisions: 2/3 pass with integer comparison; preview lessons earn XP; the approved amounts and caps (global 150/day, Africa/Tunis); 100 levels in 10 ranks; no backfill; private XP.
  - The proposed thresholds are in `docs/LEARNING_XP_THRESHOLDS_PROPOSAL.md` and are **awaiting final owner approval**.
  - Official assets were verified and resized into `backend/public/source/gamification/` (ranks, XP shield, XP bolt, level-up only).
  - The Phase 2 migration must stay in `database/pending-migrations/` until separately approved. Nothing is deployed, and every flag stays off.

### 2026-12-07 — Learning engine Phase 2: plan revision 2 awaiting owner approval (nothing implemented)

`docs/LEARNING_ENGINE_PHASE2_PLAN.md` was rewritten after the owner's « Universal XP & Learning Progression » brief and a code inspection. It covers:
- the six decisions with recommendations;
- new findings A1–A13;
- final XP rules and caps;
- 20-level model in 5 tiers;
- asset list;
- migration and rollback;
- test plan.

Blocking precondition: **Phase 1 is still uncommitted and undeployed**; commit it before any Phase 2 work. Recommended independent fix (needs owner go): `POST /api/tracking/response` lacks a lesson-access check and stores client points (plan A5). No migration, no code change in this step.

### 2026-12-07 — Learning engine Phase 1: final verification, migration PROMOTED (uncommitted, not deployed, flags off)

Full report: `docs/LEARNING_ENGINE_PHASE1_REPORT.md`. Phase 2 plan (awaiting owner approval, nothing built): `docs/LEARNING_ENGINE_PHASE2_PLAN.md`.

**Done:**
- `202612060003_learning_core.sql` moved **unchanged** to `database/migrations/` (owner approval). SHA-256 `C30FBEDD…6E8`. The next deploy applies it. **Never edit it.**
- Fixed a genuine bug: deleting a matière still used by courses or learning content returned 500 (23001 RESTRICT was unmapped). It now returns 409 (`routes/admin-course-categories.js`).
- Test fixes:
  - timed-offers fixture gets `users.email_verified`; the whole file is green again;
  - course-catalog expects 23001 and leaves the learning file out of its "before the catalogue" model;
  - session-compat inventory includes 202612060001 and 202612060003.
- New learning-engine subtests: timed grant revoked/expired, class change, safe account deletion, matière delete 409. Learning tests 32/32.
- Staging rehearsal (real `server.js` + runner on a disposable DB, no `.env`):
  - flags off before and after the migration: 40/40 each;
  - existing data byte-identical;
  - pilot, all-students, class change, flags-off rollback with data kept;
  - desktop/mobile;
  - real Font Awesome icons render.

**Test state:** full suite after promotion 381/389. Remaining failures, none in the learning engine:
- course-catalog browser fixture (no lessons → « Bientôt disponible »);
- profile-menu focus vs the « Bienvenue » sheet;
- sidebar-rail tooltip and CodeMirror resize in headless Chrome.

A one-off timeout in free-session-funnel passed on rerun. The full suite was not re-run end to end after the last course-catalog fix (targeted rerun only).

**Next:** owner backup → deploy with flags off → `LEARNING_STUDIO_ENABLED` → pilot via `LEARNING_PILOT_USER_IDS` (report §8). Decide the Studio warning for academic-audience activities linked to independent programmes (report R1). Approve or adjust the Phase 2 plan.

### 2026-12-06 — Learning engine Phase 1 (uncommitted, migration HELD, flags off)

Built on the owner's Phase 0 approval (`docs/LEARNING_ENGINE_PHASE0.md` Part II). Details: BR-35, TASK-029, ARCHITECTURE, DATABASE_SCHEMA, `docs/LEARNING_ACTIVITY_IMPORT_FORMAT.md`.

**What works locally (verified):**
- `tests/learning-types.test.js`: 9/9.
- `tests/learning-engine.test.js`: 19/19 on PostgreSQL 18 + headless Chrome. It covers:
  - flags off → 404; before the migration → 503;
  - migration applied after today's inventory, idempotent and additive (existing row counts unchanged);
  - immutability triggers;
  - Studio create/publish/edit/archive/restore/bulk/preview/test;
  - import dry-run, whole-file refusal, idempotent re-import, `update_draft` never touching the published version, duplicate content, export → re-import;
  - student programmes (academic auto-follow, independent join/leave, several at once);
  - context validation;
  - premium locked/unlocked/expired, with access re-checked at submit;
  - retries/revision and one event across programmes;
  - concurrent submit/start;
  - version pinning;
  - pilot list;
  - browser at 1280 and 375px (sheet + Android back, 44px targets, no overflow) and admin pages.
- Full suite: 383 tests, 371 pass, 12 fail. These are the same 12 pre-existing failures as the baseline (343/355 before).

**Not done / not verified:**
- Not deployed. Migration not promoted. No real student or staging check.
- Font Awesome icons are blocked in the offline test browser, so icon rendering was not checked.
- Activity content is edited as per-type JSON in the Studio (validated server-side with paths); visual per-type forms are a later improvement.
- Media (R2) and `canManageLearning` teacher scopes are designed, not built.

**Next:**
1. Owner review and screenshots, then approval/promotion of `202612060003_learning_core.sql`.
2. Enable `LEARNING_STUDIO_ENABLED` for authoring and `LEARNING_PRACTICE_ENABLED` + `LEARNING_PILOT_USER_IDS` for a staff pilot.
3. Phase 2 (XP, ranks, daily challenge, achievements, server-side lesson-quiz grading).

The access weaknesses reported in Part II §II.10 (client-trusted quiz scores, answers in lesson payloads, client-controlled lesson completion, course-progress without an enrollment check) are unchanged.

### 2026-12-06 — Premium lives visible but locked (uncommitted, together with the welcome refinement below)

Students now see upcoming premium sessions for their class with a lock, « Premium » and « Découvrir l'offre », and free campaign sessions with « Réserver ma place ». Paid students see « Inclus dans ton offre ». Details: CHANGELOG, BR-17, ARCHITECTURE (live access).
- New read-only endpoint `GET /api/live/discover` (`services/live-discovery.js`). Access rules are untouched: join, details, replays and resources still use `liveSessionAccess`. No migration, no dependency.
- Verified:
  - all changed JS (server, client, tests) passes a syntax check;
  - `tests/live-discovery.test.js` and `tests/student-welcome.test.js` (18 tests) pass with the real modules in a browser shim of `node:test`/`assert`;
  - session popup (locked with two offers, free, included) at 375, 420 and 1280px: no overflow, 48px buttons, links only to `/app/offers?offer=…` and `/session/…`.
- **NOT RUN:** `npm test` under Node (no Node.js here) and the DB subtest in `live-multi-audience.test.js` (needs `BUGI_QA_POSTGRES_PORT`). The discovery SQL has never run on PostgreSQL. Dashboard rows, Calendar colours and the offers-page highlight were not checked visually.
- Pre-existing break fixed in tests only: since commit 66ec04f, `security.test.js` and `live-multi-audience.test.js` lacked a double for `services/live-attendance.js`, so `npm test` failed on « Missing test dependency ».
- AGENTS.md conflict (owner override): purchase CTA on learning pages (Dashboard, Calendar). Contained in `pathLink` (`live-session-popup.js`) for a future Android build.
- Next: run `npm test` and the DB suites on a machine with Node/Postgres, check a real student on staging (3ème and Bac, paid and unpaid), then commit.

### 2026-12-06 — « Bienvenue » sheet refinement (uncommitted)

Premium onboarding pass on the welcome sheet plus an eligibility fix: a course marked free without enrollment is no longer suggested. Details: CHANGELOG, BR-02.
- Verified in the browser (offline preview with the real CSS and JS):
  - widths 320, 360, 375, 390, 414, 768, 1024, 1440 and 1920: no horizontal overflow, Bugi not clipped and clear of ×, main button 54px and on screen, touch targets ≥ 44px; at 320×568 the content scrolls inside the sheet;
  - closing with ×, Escape, backdrop, back and the links all leave no stale history entry, and focus returns to the dashboard heading;
  - animations only run when motion is allowed.
- **NOT RUN:** `npm test` (no Node.js here). The lesson-pick SQL has not run on real PostgreSQL. Code Pratique's drawer opening was checked only as an isolated snippet.
- HELD proposal: `database/pending-migrations/202612060002_welcome_dismissed.sql` for a per-account « closed » flag. Today closing is remembered per browser, and opening a lesson ends the sheet everywhere.
- Asset: `flying-bugi.webp` is 1312px and 127 KB. No image tool was available to resize it; 640px wide would be enough.

### 2026-12-06 — « Bienvenue » welcome sheet, step 1 of `docs/STUDENT_ACTIVATION_PROMPT.md` (committed c600718, pushed)

The dashboard welcomes new students (under 14 days old, no lesson opened) and points them to one lesson they can open. Details: CHANGELOG, BR-02.
- Verified: in the browser at 375px (bottom sheet, no horizontal overflow, 52px main button, focus on it) and 1280px (centered 420px card). Closing with ×, Escape, the backdrop and back all work. The three changed or new JS files pass a syntax check.
- **NOT RUN:** `npm test`, which includes the new `tests/student-welcome.test.js`. The lesson-pick SQL has not run against real PostgreSQL either: check on staging that a new 3ème/Bac student gets a sensible first lesson.
- Next: step 2 (free first lesson per class) needs the owner's choice of lessons. After that, step 3 (« Prochaine étape » card).

### 2026-12-06 — Sign in without confirming the e-mail (committed 769f9c2)

Owner decision: unconfirmed students can now sign up, log in and learn. Purchases, deposits, installments, offer upgrades and paid lives require a confirmed e-mail; free-session campaign lives keep their optional confirmation. A « Confirme ton e-mail » banner shows on app pages. Details: CHANGELOG, BR-02.
- Verified: the banner was checked in the browser at phone and desktop widths, including « Renvoyer le lien » with a stubbed request. All changed JS files pass a syntax check in the browser.
- **NOT RUN:** `npm test` and the DB suites (no Node.js or Postgres on this machine). Run them before deploying. Test fixtures that buy or join lives were updated to confirmed students.
- Known gaps:
  - The offers and wallet pages show the server's French message on 403 `EMAIL_NOT_VERIFIED`; they have no dedicated UI.
  - Bugi (Gemini cost) is open to unconfirmed accounts.
  - An attacker could register someone else's address. The real owner reclaims it with « mot de passe oublié », which confirms the e-mail and ends all sessions.
- Next: the growth plan in `docs/STUDENT_ACTIVATION_PROMPT.md` (welcome screen, free first lesson per class, signup funnel).

### 2026-12-06 — « Activité de l'étudiant »: lives joined, replays watched, e-mail confirmation (uncommitted)

Owner request: the admin popup should show whether a student joined the last lives, which replays they watched, and whether they confirmed their e-mail. Details are in CHANGELOG and BR-18.
- **New migration** `database/migrations/202612060001_live_session_activity.sql`: additive table `live_session_activity`. It is applied automatically on the next deploy. The code skips recording until it exists, and the popup says tracking has not started yet.
- « Rejoint » is counted only through Synta's join button (`/api/live/:id/join`). Joins through a Zoom link shared outside Synta are not seen. Lives that ended before the migration was applied show « Non suivi ».
- Verified: popup rendered in the browser with mock data (all live states, unconfirmed e-mail); layout fixed for the « Dernier live » chip.
- **NOT RUN:** Node.js is not installed on this machine and there is no local Postgres, so neither `npm test` nor the new database subtest in `tests/academic-requests.test.js` could run. Run them before deploying.
- Students list: « E-mail non confirmé » badge and filter added (`verifiedFilter` on `GET /api/admin/students`). Checked in the browser with mock rows; the database test was extended but not run.

### 2026-12-04 — « Bientôt disponible » teaser courses (uncommitted)

Published courses with no lesson, quiz or live session are shown in the catalogue as teaser cards that cannot be opened. A direct link shows « Bientôt disponible » in the course page (details: CHANGELOG, BR-34). Front-end only. Verified: catalogue at 1440/1024/390/320 with the local empty course; the course page with intercepted fake data (empty course and normal course, 1440 and 390, no page errors); 109 non-database tests pass. **BROKEN (local only):** the local preview database (`synta_preview`, Postgres on port 55432 in a Windows temp folder) lost data files during a cleanup (`could not open file "base/131994/…"`). Course and notification queries fail locally, and the database test suites cannot run until it is rebuilt (see `NEXT_AGENT_HANDOFF.local.md` §4.1). Production is not affected.

Separate owner question (2026-12-04): a 3ème Info course shown to a Bac Sciences student on the live site. The code paths (catalogue, course page, « Mes cours », offers) all filter by class correctly. Waiting for the owner's read-only SQL results (course `audience_type`, levels, offers; student class/branch and enrollment).

### 2026-12-04 — Content-Security-Policy, report-only (uncommitted)

Audit point « CSP off » started, code only, no migration (details: CHANGELOG, ARCHITECTURE « Request Lifecycle »). Every response now carries `Content-Security-Policy-Report-Only`. NOTHING is blocked yet: browsers only send what would have been blocked to `POST /api/csp-report`, which logs each distinct violation once per process as JSON (`"service":"csp"`) with query strings removed. EJS inline scripts carry a per-browser nonce (`synta_csp` httpOnly cookie, `locals.cspNonce`); eval/WebAssembly are allowed only on Code Pratique and its Pyodide sandbox. Verified: 346 tests of the default `npm test` set pass, including the new `tests/content-security-policy.test.js`. Checked in real headless Chrome on the local preview: Skulpt and Pyodide (`import`, `match/case`) run, page scripts run, and the only reports are inline `onclick=…` handlers on every page, the static landing page's inline scripts, and the deferred Web preview (`doc.write` on Code Pratique). Admin static pages were not browsed. The in-app browser pane blocks the Pyodide frame by itself (`ERR_BLOCKED_BY_CLIENT`); that is unrelated to the site. **Next:** after deploy, read the production logs for `"service":"csp"` for about a week. Then: move `onclick=` handlers into script files, add hashes for or move the static pages' inline scripts, and switch the header to `Content-Security-Policy`, with owner approval.

### 2026-12-04 — Profile page account pass (uncommitted)

`/app/profile` audit items fixed, front-end only, no new endpoint or schema change (details: CHANGELOG): next-session card instead of the empty « Calendrier » box, real progression figures instead of empty circles, and a « Compte et sécurité » section (password reset link to the account email + logout). Save button enabled only on change. Verified at 1440/1024/390/320 and in the browser: save (dirty state, toast), password link with a stubbed fetch (success + 429, no email sent), logout redirects to `/login` and `/api/user/me` then returns 401. Tests: profile-menu, personal-avatars, social-profile, academic-requests, sidebar-rail, camarades, security and security-quick-wins suites — 119 pass. Not done: an in-page « change password with current password » form (would need a new endpoint; the reset link reuses the existing flow).

### 2026-12-04 — Security quick wins 1–3 (uncommitted)

From the 2026-12-04 audit, code only, no migration. (1) Removed the public, unused `GET /api/offers/:offerId` and `GET /api/enrollment/offers` (returned every offer/course column, inactive and unpublished included); students still get offers from `GET /api/offers`. (2) New passwords need 8 characters (`utils/passwordPolicy.js`, used by register, reset, free-session account and admin reset; forms and messages updated; existing 6–7 character passwords still log in). (3) JSON/form bodies limited to 1 MB (was 50 MB everywhere); 28 MB only for `POST /api/user/transactions` (receipts ≤ 20 MB) and `/api/admin/*` with an admin token (`middleware/bodyLimits.js`, parsed after session renewal); oversized requests get a French 413. Tests: new `tests/security-quick-wins.test.js` (in `npm test`); 156 tests across security/auth/deposit/free-session/offers/avatar suites pass; checked live on the local preview (404s, 7-char password refused, 2 MB login refused, 10 MB deposit and 6 MB admin upload parsed). Still open from the audit: magic-login reuse, CSP off, runtime `ALTER TABLE`, stale known-bugs list.

### 2026-12-04 — Wallet balance-first layout (uncommitted)

`/app/paiement` now opens on a balance card (balance, pending deposit requests, « Recharger mon solde »), then how to pay (steps + D17/E-Dinar/bank cards), then offer purchases (hidden when none) and history (details: CHANGELOG). Front-end only; the deposit request flow and admin confirmation are unchanged. The « Recharger mon solde » dialog was redesigned too (amount field, receipt picker with preview, inline server errors, Back closes it). Verified at 1440/1024/390/320; in the browser: invalid amount, refused PDF, over-limit amount (server 400 shown inline), Back/Escape close with focus return, and a real request without receipt (receipt upload not exercised locally to avoid touching R2); local fixture `seed-deposits.mjs` (scratchpad) filed two pending requests for etudiant.test in local synta_preview only. Security items from the 2026-12-04 audit (public offer endpoints, password minimum, CSP, etc.) are still open, kept for a later pass by owner decision. Open question for the owner: the removed « Paiement en ligne » tile — restore it only once there is a real online payment flow.

### 2026-12-04 — Calendar agenda pass (uncommitted)

Student calendar desktop/tablet redesign, phones essentially unchanged (details: CHANGELOG). Next-session card + « Cette semaine » list in a right rail at ≥1200px, card above the days at 700–1199px; 60px/hour timetable focused on the evening sessions, cascading overlaps, now line; empty-week card with a jump to the next session; phone empty day gets a « Prochaine séance » jump. Client-only (uses `/api/live/upcoming` + `/api/live/session/:id`), no schema change. Tests: `tests/calendar-design.test.js` updated (30px for 30 min, next card, 5 agenda rows, now line, empty-week guidance) and passing with the 8 related suites (110 tests). Local fixture: scratchpad `seed-calendar.mjs` (8 sessions tagged description `qa-calendar-seed` in local synta_preview only). Next: profile « Calendrier » box is still empty (from the 2026-12-04 audit).

### 2026-12-04 — Mobile catalogue + Study Mini Bugi banner (uncommitted)

Phones (<600px) only; desktop cards, course page and learning workspace unchanged (details: CHANGELOG). Two compact cards per row from 300px (320 included), one below 300px; summaries hidden on phones; 44px bottom-aligned actions. First section is always « Mes cours scolaires » + level (school courses only; owned trainings stay first in « Autres formations ») — BUSINESS_RULES updated. Banner: owner's Study Mini Bugi (master `source/study-mini-bugi-original.png` = « Petit robot à casque bleu et livre Synta.png »; served `public/source/study-mini-bugi.webp` 395×440, 37 KB, transparent) centred on a turquoise « reading light » halo; desktop banner stays ≈164px at 1920; phones keep the banner ≈175–180px (chip + title + search; subtitle hidden below 600px), Bugi top-right beside the title, feet fading behind the search field. `tests/course-catalog.test.js` is now in `npm test` (checks 1280/390/320). Local fixture: scratchpad `seed-catalogue-large.mjs` (+16 courses, local synta_preview only). Still waiting: the Code Pratique assistant icon (`/source/icons.jpg` in `views/pages/code/index.ejs`) — the orange Mini Bugi profile file exists in the owner's art folder but the workspace was kept untouched on request. Not yet in `npm test`: `tests/zoom-reschedule.test.js`, `tests/lesson-thumbnails.test.js` (run manually in the full pass).

### 2026-12-04 — Course catalogue + course page design evolution (uncommitted)

Visual-only evolution of `/app/courses` and the course page overview, following the approved dashboard (details: CHANGELOG). Learning workspace (normal / extended / cinema, player, Code Pratique, PDF) not restyled; checked by hand: replay playback, lesson playback, cinema mode, embedded Python run with `input()`. WAITING ON THE OWNER: (1) Study Mini Bugi art for the catalogue banner — swap the `<img class="courses-banner-art">` src in `views/pages/courses/index.ejs` (still the old `Robot for web.webp`); export a trimmed transparent WebP like the dashboard assets. (2) Mini Bugi profile image (orange background) for the Code Pratique assistant: replace both `/source/icons.jpg` uses in `views/pages/code/index.ejs` (`#ai-launcher` and `.ai-avatar`). The course page still uses Inter (Tajawal would change workspace metrics); the course badge on the course page still shows the legacy `courses.category` (hidden for classified courses with no category). Local data: scratchpad `seed-catalogue.mjs` / `seed-progress.mjs` (local synta_preview only; the local DB now has every migration incl. 202612030001). Tests: `course-catalog` and `session-migration-compatibility` updated for the promoted 202612030001 (they still expected it in `pending-migrations/`; the compatibility test now lists it with the other post-snapshot promotions); `course-markdown` checks equal card heights only where cards share a row (≥600px). These three: 26/26. Note: `tests/course-catalog.test.js` is not in the `npm test` list.

### 2026-12-03 — Courses page ordering

The Courses page puts active enrollments first, then class matches, then « Autres formations » for school students. Independent learners see one « Toutes les formations » section, with active enrollments first. Server visibility rules are unchanged.
### 2026-12-03 — Mini Bugi on the student dashboard

The welcome banner uses the supplied waving Mini Bugi as a 511 × 480 transparent WebP (36 KB). The welcome banner layers the mascot over navy, blue and turquoise gradients. A dark veil protects the greeting and course details while keeping the face and wave visible. The illustration sits outside the layout flow so the content determines the banner height.

### 2026-12-03 — Student dashboard design evolution (uncommitted)

Same sections, data and links; visual/layout evolution only (frontend-design skill plan in the header of `public/css/dashboard.css`). Navy welcome banner with Bugi as the single bold element (real progress « 43 % · 3 / 7 leçons », or « N leçons à découvrir » when not started instead of an empty bar); Tajawal (already loaded by the shell) for the whole page; ≥1280px two independent columns (learning: banner, Continuer l’apprentissage, [Replays | Accès rapide]; time: progression, calendrier, à venir) so cards fit their content; stats as numbers with dividers; replay rows with a video-shaped play button; À venir rows with turquoise date blocks; today in navy in the calendar (orange = replay, turquoise = live); empty states with icon + direction; Accès rapide as a list on desktop and a 5-icon app row on phones; no « → » appended to links. `styles/student-ui.css` no longer carries dashboard overrides (rebuilt `public/css/student-ui.css` with the pinned Tailwind CLI; only unused utilities dropped). 9+ pass (same day): wide layout is now learning column (banner, lessons, replays full width, other courses) | status column (progress, calendar, à venir, accès rapide) — balanced with realistic data (1209 vs 1194 px at 1440); banner text block (progress then button) stays in the left half on desktop; lesson cards without a frame get a chapter cover (deep brand tone per chapter, graph-paper grid, large chapter number; hidden on compact phone rows); « Autres formations » are rows (icon · title · progress · light Commencer/Continuer) so the banner keeps the only big orange button. Local realistic data seed: scratchpad `seed-dashboard-realistic.mjs` (local synta_preview only). Welcome banner art (updated): the owner's new Bugi drawn for the banner (waving toward the text). Master kept at repo-root `source/bugi-banner-original.webp` (1586×992, not served); served assets exported with headless Chrome's WebP encoder, alpha kept, empty margins trimmed: `public/source/bugi-banner.webp` (760×702, 102 KB, desktop/tablet) and `public/source/bugi-banner-mobile.webp` (520×334, 46 KB, face + hand + lightbulb crop, phones ≤640px via `<picture>`). Desktop: text block (progress then button, max 300px) stays left of the art; light navy veil only. Phones: crop in the top-right corner, bottom masked into the navy; ≤360px lowered so the lightbulb clears the class label. `public/source/study-bugi.webp` is no longer referenced by the dashboard (left in place). Exporter script: scratchpad `bugi-assets.mjs` (local tooling). Files: `views/pages/dashboard/index.ejs`, `public/js/dashboard.js` (v17), `public/css/dashboard.css`, `styles/student-ui.css` + build, `views/partials/head.ejs` versions. Checked 320/375/900/1440/1920 (no overflow); real replays/upcoming not in local data (verified with in-page samples).

### 2026-12-03 — Personalized course catalogue + admin « Public cible » (committed; migration PROMOTED)

Owner approved 2026-12-03: `202612030001_course_catalog_audiences.sql` moved unchanged (same hash) to `database/migrations/`; the next deploy applies it automatically. Then « Matières & formations » appears in the admin sidebar.

Working locally, full suite 339/339 (PostgreSQL 18.6 + Chrome), incl. new `tests/course-catalog.test.js` (11/11). Details: CHANGELOG, BR-34, DATABASE_SCHEMA (HELD 202612030001), ARCHITECTURE.
- Safe to deploy before the migration: `courseCatalogReady` sees no tables → every course behaves as today, the admin « Public cible » block and category API stay off (503). Only visible change before migration: the student page loses the old hardcoded category chips and shows one « Tous les cours » grid (no « Mes cours » split).
- To activate: owner approves, then move `database/pending-migrations/202612030001_course_catalog_audiences.sql` UNCHANGED into `database/migrations/`; deploy. Then Admin → « Matières & formations » (new sidebar entry, visible only after the migration): create matières (Algorithmique, STI, Anglais…) and link each to its classes, create training categories; then Admin → Cours: classify each course (« Public cible » filter → « À classer »). Nothing is classified automatically.
- Admin now follows the new structure: old « Catégorie » hidden after the migration (values kept in `courses.category`), « Niveau » shown as « Difficulté », course list filter « Public cible », course editor only offers matières taught at every ticked level (server-checked).
- Known limits: purchase endpoints (`/api/purchase/*`) are unchanged and do not check the audience (a student could still buy a course by id if an offer allows it; offer targeting still applies to offers). Re-linking a matière to fewer classes does not change existing courses; such a course must be fixed at its next edit (the save explains why).
- Next: owner review of the migration; optionally an IMPLEMENTATION_PLAN entry for audience-aware purchase checks.

### 2026-11-30 — Admin « Activité de l'étudiant » popup (uncommitted) + outage fix (pushed a24bc6e)

Popup from the students list actions: last activity + 30 latest events from existing data (no migration). Outage fixed: applied migration 202611300003 restored; backfill is 202611300004. NEVER edit a migration once committed — add a new file. Live joins/replay views have no stored history before 2026-11-30; they only update « Dernière activité » from then on (a dedicated attendance table would be needed to list them in the popup).

### 2026-11-30 — Class/branch change requests + admin last activity

Working locally and fully tested (full suite 322/322). Two new migrations in `database/migrations/` run at the next deploy: `202611300002_academic_change_requests.sql`, `202611300003_user_last_active.sql`. Before they run, the profile keeps « contacte l'équipe Synta » and the activity column shows « Aucune activité ». After deploy: check the `[migrate] applied` lines, send one test request from a student account, accept it from Admin → Étudiants. « Dernière activité » is back-filled by the migration from existing activity (logins/renewals, lesson progress, course visits, Bugi, presence, deposits) and falls back to the sign-up date. From the deploy on, every student page/API call counts, including watching a replay (session page) and opening a live join link. There is no stored history of live joins or replay views before the deploy (no such table existed), so the back-fill cannot include them. Fixed the same day: « Changer d’avatar » on the identity card now opens the avatar section on the first tap (Turbo same-page anchors gave no hashchange; `profile-tabs.js` v2 handles them). Full suite 324/324. Gamification (badges/rank/XP) still not started — the profile « Progression — bientôt » box is its placeholder.

### 2026-11-30 — Profile page redesigned (uncommitted)

Identity card + tabs (Informations / Avatar / Camarades) on `/app/profile`; details in CHANGELOG. The « Progression — bientôt » box is the placeholder for the gamification phase (badges, rank, XP — not started, owner will open it). Known small gap: the identity card name/@pseudo refresh on the next page load after a Camarades name edit (the header menu updates live). Full suite 312/312. Next requested task: class/branch change request reviewed by an admin (needs a migration proposal first).

### 2026-11-30 — FIX (urgent): new offer courses now open for existing monthly/annual buyers

`routes/admin-api.js` `POST /api/admin/courses`: besides the legacy back-fill, every active (not revoked, not expired) timed grant of each linked offer now receives the course in `offer_access_grant_courses`, plus a `timed_access_only` enrollment row for the course list. **After deploy, re-save the affected course once in admin** to repair students who bought before the course was linked. Uncommitted. Next requested task (not started): student class/branch change request with admin review (« Demander un changement » on the profile; needs a new table → migration proposal first).

### 2026-11-30 — Session form shows each offer's / course's classes (UI only)

`public/admin/pages/sessions.html`: offer and course dropdowns (and the multi-audience pickers) now show target classes/branches, access mode and price, so Bac and 2ème offers are no longer confused. No backend or schema change; not yet committed or checked with a live admin login.

**PROMOTED 2026-11-30 (owner approval) — multiple courses per live/replay, offer optional:** `202611200002_extend_live_session_access.sql` and `202611200004_live_session_multi_audience.sql` moved unchanged from `pending-migrations/` to `database/migrations/`; the next deploy applies them (on production: right after `202611200001`, before the already-applied later files; existing sessions keep `access_policy='legacy'` and their current rules). After deploy, `detectLiveFeatures` enables `multiAudience` and the « Créer une séance » form shows « Cours associés » / « Offres » checkboxes: a student with access to ANY selected course (monthly, annual or legacy) or ANY selected offer can see/join the live and its replay. « Ajouter un replay » now also takes several courses (`POST /api/live/replays` with `courseIds`, transactional, idempotent retry on the same course set). Zoom-imported replays follow their session's courses. Tests updated for the new inventory (production-shaped ledger now applies both files); live/migration DB suites 67/67 on disposable PostgreSQL 18.6 (port 55434). Not yet verified on production; check the admin form after deploy.

### 2026-11-30 — Profile page: « Mon avatar » moved to the right column (UI only)

With personal avatars on and Camarades off, `/app/profile` is a ≈ 60/40 grid (≥ 1025px): « Informations personnelles » left, « Mon avatar » right, replacing the standalone profile-picture card (its preview is now the 132px avatar). Larger tiles (64px avatars), clearer selected state, full-width orange « Enregistrer l’avatar ». Mobile stacks info then avatar. Same shared picker, no backend change; Camarades layout unchanged. Files: `views/pages/profile/index.ejs`, `views/partials/personal-avatar-section.ejs`, `public/css/social.css` (`.avatar-panel`, v=5), `public/css/student-ui.css` (rebuilt for `tw-grid-cols-[3fr_2fr]`; Docker rebuilds it too), `views/partials/head.ejs` (cache-busting). Tests: personal-avatars (with mobile + desktop layout assertions), profile-menu-browser, social-profile-browser 40/40.

### 2026-11-30 — « Mes avatars » production check; personalized pages no longer cacheable

Reproduced the deployed build with NODE_ENV=production, SOCIAL_AVATARS_ENABLED=true, SOCIAL_ENABLED=false and a normal student: the server renders « Mes avatars » and the « Mon avatar » section correctly. Defect found: authenticated HTML pages were sent without any Cache-Control header, so a browser back/forward or HTTP cache, or a Cloudflare cache rule, could keep serving a page rendered before the deploy. `attachUserProfile` now sets `Cache-Control: private, no-store` on every logged-in page (public pages unchanged). Browser test now clicks « Mes avatars » from the dropdown instead of navigating directly. Tests: personal-avatars, profile-menu-browser, social-profile-browser 40/40.

### 2026-11-30 — Independent personal avatars (`SOCIAL_AVATARS_ENABLED`) — local, uncommitted

Students can pick an avatar from the admin catalog for their own header, profile menu and profile page without Camarades: no username, no profile, nothing visible to other students, allowed in production without `SOCIAL_PRODUCTION_ACK` (Camarades and Ensemble stay off and unchanged). New `services/social/personal-avatars.js`, `routes/avatar-api.js` (`GET /api/avatars`, `PUT /api/avatars/me`, `GET /api/avatars/:id/image`; student role only, identity from the JWT, catalog rules free + active + image, locked Légendes refused, images limited to the catalog or the student's own choice), `partials/personal-avatar-section.ejs`, `public/js/my-avatar.js`; picker extracted to the shared `public/js/avatar-picker.js` (Camarades uses it too). Admin usage counts and delete refusal include personal choices. Migration `database/migrations/202611300001_student_avatar_choices.sql` (one additive table) **promoted 2026-11-30 with owner approval**; it runs at the next deploy and the feature answers 503 until it is applied. Tests: `personal-avatars.test.js` 12/12; student-social, social-profile, profile-menu, avatar-admin, camarades, migration compatibility, security, production-readiness 158/158. R2 smoke not run locally (local `.env` points at the production bucket; the script refuses it by design).

### 2026-11-29 — Avatar categories in « Gestion des avatars » (uncommitted, on release/social-ensemble-beta)

Category selector in the upload and edit dialogs: suggested Normal, Espace, Garçons, Filles, Légendes 🔒 plus « Nouvelle catégorie… »; French labels (accents) shared with the student picker (`public/js/avatar-categories.js`). Choosing Légendes sets « À débloquer » and rarity Légendaire (visible in admin, not offered to students until unlocking exists). No schema change. Tests: avatar-admin-browser + social-profile-browser 25/25.

### 2026-11-29 — Practice Ensemble migration promoted; Coolify checklist (local, uncommitted)

`202611290002_practice_ensemble.sql` moved unchanged (SHA-256 identical to the tested amended file) to `database/migrations/`; it runs after `202611290001` at the next deploy (empty tables). `session-migration-compatibility` and `student-social` updated for the new ordering: 60/60. Retention stays disabled/unimplemented. Step-by-step deployment: `COOLIFY_CHECKLIST.md` (staging domains one level below the apex for Cloudflare Universal SSL). Nothing committed or deployed.

### 2026-11-29 — Ensemble hosted mode, amended practice migration, Coolify configuration (local, uncommitted)

Hosted Ensemble mode (`PRACTICE_ENSEMBLE_MODE=hosted`) beside the unchanged local mode: HTTPS/WSS/separate cookie-free runner origins, relay key ≥ 32 bytes distinct from JWT_SECRET, credentials bound to the hosted audience, allowed only on a restricted staging tier (`SYNTA_DEPLOYMENT=staging` + database name containing "staging" + non-empty pilot list) or after the legal acknowledgment; `SOCIAL_PRODUCTION_ACK` untouched. New `collaboration/relay-server.mjs`, `runner-hosted.mjs`, `Dockerfile.relay`, `Dockerfile.runner`; app Dockerfile builds only the room-editor bundle; `.dockerignore` excludes tests and local build output; `backend/scripts/r2-avatar-smoke.mjs` (staging bucket only). Pending `202611290002_practice_ensemble.sql` amended (guard, IF NOT EXISTS, date checks, cascade indexes) and re-validated on PostgreSQL 18.6 — still pending. Tests: backend regression 298/298; `hosted.test.mjs` 7/7; `phase4c.test.mjs` (local) and `relay.test.mjs` pass. Steps: COOLIFY_DEPLOYMENT.md. Docker images not built locally (no Docker); first container build happens in Coolify.
### 2026-11-29 — Global collapsible sidebar, Code Pratique final review, practice migration review, Coolify readiness (local, uncommitted)

Global sidebar: desktop (≥ 1025 px) expanded ↔ icon rail on every student page, toggle at the bottom of the menu (`views/partials/sidebar.ejs`, `SyntaRail`), preference in `localStorage` (`synta:sidebar-collapsed`) applied before first paint (`partials/head.ejs`), tooltips, active state kept; CodeMirror 5 re-measures via a resize event, CodeMirror 6 follows its ResizeObserver (no reconnect); lesson cinema mode collapses temporarily and restores the preference (`course-details.js` → `SyntaRail.cinema`); tablet rail and mobile drawer unchanged. Code Pratique: desktop session name no longer duplicated in a room; short-screen/landscape editor minimum height. Pending `202611290002_practice_ensemble.sql` reviewed on PostgreSQL 18.6: valid, runner-idempotent; promote only after the small amendment listed in COOLIFY_DEPLOYMENT.md §2. Deployment steps and all Coolify variables: COOLIFY_DEPLOYMENT.md (Ensemble is local-only by design and needs a hosted-mode change before any online test). Tests: complete backend regression 298/298 (PostgreSQL 18.6 + Chrome; a first run failed 3 sidebar assertions on a fixed 320 ms wait under load — replaced by a transition-settled wait, no assertion weakened), `phase4c` and `relay` collaboration suites pass. Physical devices not tested.
### 2026-11-29 — Code Pratique Ensemble beta finished locally (uncommitted)

Rejoin-after-leave fix (relay seat release on document disconnect + bounded client re-auth), centred modal dialogs with focus management, compact one-row mobile header and session bar (secondary actions in ⋯), distinct clipboard vs personal-copy controls, phone-layout fix after resize. Tests: phase4c (incl. input() and rejoin) and relay suites pass; Solo-related backend suites 65/65. Details and continuation point: CODE_PRATIQUE_PHASE4C.md « Beta finish ». Practice migration still pending.

### 2026-11-29 — Android (PWA + TWA) compatibility documented (docs only)

Owner direction: Synta will later ship on Google Play as a PWA inside a Trusted Web Activity, reusing this web app. Added AGENTS.md « Future Android App » rules, ANDROID_PWA_COMPATIBILITY.md (current-state audit, Play payment separation, future checklist) and IMPLEMENTATION_PLAN TASK-028 (deferred). No code, manifest, service worker or dependency added. Known gaps for that phase: no manifest/service worker/theme-color, CDN-hosted Turbo/fonts/Font Awesome, Pyodide `input()` via native `prompt()`, drawers/sheets not closed by Android back, Ensemble WebSocket resume after backgrounding untested. Next: continue the approved Code Pratique UX/UI and global collapsible sidebar phase while following the new rules.

### 2026-11-29 — Code Pratique Ensemble UX polish (local only)

The existing workspace now uses a segmented Solo/Ensemble selector, compact session bar, creation and invitation sheets, dark utility tabs and subdued member/room actions. Save labels reflect actual relay and persistence state. See CODE_PRATIQUE_PHASE4C.md for the screenshots and device validation limits.

### 2026-11-29 — Phase 4C Code Pratique Ensemble (local only)

The existing Code Pratique page now hosts a local, flagged Ensemble mode with private rooms, transactional Camarades invitations, participant management, independent execution and personal copies. The additive migration remains pending. See CODE_PRATIQUE_PHASE4C.md for tests, screenshots, local setup and the physical-browser and staged-host gates.

### 2026-11-29 — Phase 4B local prototype and username index promotion

The username skeleton index was promoted byte-for-byte and verified on disposable PostgreSQL 18.6. The Code Pratique Together prototype lives in `collaboration/` and uses synthetic accounts, binary PostgreSQL checkpoints, CM6/Yjs and an isolated Pyodide worker. Existing focused regressions passed 76/76. See CODE_PRATIQUE_TOGETHER_PLAN.md for the test results, measured local load, mobile browser gate and Phase 4C proposal. Production was not accessed.

### 2026-11-29 — Student profile menu redesign; Camarades moved from the sidebar to the profile menu (local only, uncommitted)

The header avatar now opens a redesigned light-theme profile menu (`views/partials/header.ejs`, styles at the end of `public/css/user.css`, behaviour in `public/js/user.js`): identity header (shared avatar, display name, @username only with an activated Camarades profile, year · branch), MON ESPACE (Mon profil; Mes avatars → `/app/profile#camarades-avatar` opens the picker; Mes camarades → `/app/camarades` with an orange counter of incoming requests computed from the bell's existing notification fetch), PRÉFÉRENCES (Paramètres → `#account-settings`, Confidentialité → `#camarades-privacy`), Déconnexion separated in red. Social entries only while Camarades is enabled for the student. Keyboard (arrows/Home/End/Tab/Escape), outside click, mutual exclusion with the bell, closes the mobile drawer, fixed full-width sheet under 480 px with internal scrolling. The Camarades sidebar entry is removed; `/app/camarades` is unchanged. No backend, migration or dependency change. Tests: profile-menu-browser 11/11; full regression 293/293 on the second run (first run 290/293: intermittent free-session-funnel and learning-player browser waits, both passing 3/3 alone); handover in DEVELOPMENT_HANDOVER.md.

### 2026-11-29 — Social migrations PROMOTED + Phase 2 Camarades page and moderation (local only, uncommitted, flags off)

`202611280001_admin_audit_log.sql` and `202611280002_student_social_core.sql` moved unchanged to `database/migrations/` (owner approval, repository level): **the next deploy applies them automatically** (empty tables + `notifications.social_actor_id`); nothing was applied to production. New HELD `database/pending-migrations/202611290001_username_skeleton_unique.sql` (look-alike username index; the application check already works without it).

Implemented behind `SOCIAL_ENABLED` (+ pilot list): `/app/camarades` with sidebar entry (Mes camarades, Découvrir with search and pagination, Reçues, Envoyées, profile sheet, send/accept/decline/cancel/remove/block/report, server-authoritative states, approximate presence ping every 4 min while visible, bell links to the right tab). Admin « Modération Camarades » (`public/admin/pages/moderation.html`, `public/admin/js/moderation-admin.js`) behind the moderation flag: queue, status/reason filters, pagination, student panel, confirmed sanctions and removal, audit history. Look-alike usernames refused (`USERNAME_SIMILAR`). Free-text avatar categories stored as identifiers; rarity/availability independent. Fixed: report queue pagination repeated items; confirmation dialogs could resolve with a stale close event.

Tests: full regression 282/282 twice on PostgreSQL 18.6 + Chrome (student-social 46/46, camarades-browser 18/18, social-profile-browser 17/17, avatar-admin-browser 8/8; free-session-funnel and videojs-mobile passed both runs). Next: owner review of STUDENT_SOCIAL_ARCHITECTURE_PLAN.md §E (E.7 decisions, E.8 rollout), decide on held 202611290001, isolated R2 check, legal review before any student enablement.

### 2026-11-29 — PostgreSQL 18.6 validated + Phase 1C Camarades profile (local only, uncommitted, flags off)

PostgreSQL 18.6 (official EDB binaries, isolated temp install, disposable cluster) validated both held migrations through the real runner, ordering, repeat runs, existing data, the social suites and the full regression (262/262 on the final run; two earlier full runs each had load-sensitive 10 s browser waits time out in untouched suites (free-session-funnel, videojs-mobile) that pass alone). No SQL change needed; migrations still HELD in `database/pending-migrations/` awaiting the owner's promotion approval.

Phase 1C implemented locally behind `SOCIAL_ENABLED` (+ pilot list, student role, schema ready): optional « Camarades » card on `/app/profile` (explanation, blockers, 3-step onboarding with atomic privacy choices, cancel sends nothing), avatar picker (categories, preview, current/retired indicators, empty/error states), profile settings (display name, username cooldown, avatar, privacy, blocked students, opt-out/reactivation). Shared avatar component: `views/partials/avatar.ejs` + `public/js/avatar.js` + `public/css/social.css`, server-rendered in the header (no extra request), live updates without reload, missing-image fallback; social notifications show the actor's avatar only while visible. With the flag off, pages are unchanged and no social asset or request is loaded. Fixed: `routes/social-api.js` mojibake (French 500 message).

Tests: `tests/student-social.test.js` 44/44, `tests/avatar-admin-browser.test.js` 8/8, new `tests/social-profile-browser.test.js` 17/17 (320–1440 px). Not verified: real R2 (isolated test plan in STUDENT_SOCIAL_ARCHITECTURE_PLAN.md §D.5). Next: owner review of §D (D.8 decisions), promotion decision (§D.2), then Phase 2 Camarades page (§D.9). Student social stays disabled in production until the legal review (D-5).

### 2026-11-28 — Social hardening + admin avatar management (local only, uncommitted, flags off)

Owner-requested hardening done: acceptance revalidates current eligibility under pair → users → profiles locks; `GET /api/user/notifications` uses an explicit projection (`services/notify.js`) that hides students who are no longer visible; every `requireAdmin` API and the admin page guard now check the CURRENT database role/status (demotion and suspension immediate, DB outage → 503). Held migrations revised before any application (immutable size checks, content-addressed avatar keys + `image_sha256`); still in `database/pending-migrations/`. New admin page « Gestion des avatars » (`public/admin/pages/avatars.html`, `public/admin/js/avatar-admin.js`) behind `SOCIAL_AVATAR_ADMIN_ENABLED` (page and API 404 when off); idempotent bulk endpoint `PUT /api/admin/social/avatars/by-slug/:slug`; local storage adapter for isolated tests.

Baseline failures resolved: `live-multi-audience` = test-harness defect (missing lesson-thumbnails stub; no assertion changed); `timed-offers` 320px = genuine app defect in the offers carousel (stale settle timer reset the active card during rapid arrow taps) fixed in `public/js/offers.js` (`offers.js?v=25`), 8/8 repeated runs pass.

Validation: full npm test list with PostgreSQL 17.6 + Chrome, --test-concurrency=1: 243/243 passed, 0 failed, 0 skipped. `tests/student-social.test.js` 42/42, new `tests/avatar-admin-browser.test.js` 8/8 (320–1440px, real admin login through the guard, all admin pages load their assets).

BLOCKER: PostgreSQL 18.6 (production major version) compatibility not verified — local 18.6 binaries are incomplete; a disposable PG 18 install needs owner permission to download. Not verified: real R2 avatar upload/serving. Next: owner review (STUDENT_SOCIAL_ARCHITECTURE_PLAN.md §C), PG 18 run, then migration promotion decision; student social stays disabled until the legal review (D-5).

### 2026-11-28 — Student social infrastructure Phase 1A (local backend only, uncommitted, disabled by default)

Owner approved the architecture with decisions D-1…D-7 (see STUDENT_SOCIAL_ARCHITECTURE_PLAN.md §A). Implemented locally: held migrations `database/pending-migrations/202611280001_admin_audit_log.sql` and `202611280002_student_social_core.sql` (NOT promoted, NOT applied to production); services under `backend/services/social/` (policy, flags, eligibility, profiles, connections, safety, presence, avatars, moderation, maintenance) plus `services/notify.js` and `services/audit-log.js`; routes `routes/social-api.js` (/api/social/*) and `routes/admin-social-api.js` (/api/admin/social/*, /api/admin/audit-log). Every route is a 404 unless its flag is on: `SOCIAL_ENABLED` (and, in production, `SOCIAL_PRODUCTION_ACK=legal-review-complete`), `SOCIAL_AVATAR_ADMIN_ENABLED`, `SOCIAL_MODERATION_ENABLED`; optional `SOCIAL_PILOT_USER_IDS`. No frontend page yet.

BUG-008 fixed locally: `/admin/**` static files (except `login.html` and `admin.css`) are served only after server-side admin verification (`middleware/requireAdmin.js → requireAdminPage`, mounted before `express.static` with session renewal); admin files are `private, no-store`.

Validation: `tests/student-social.test.js` (added to npm test) 32/32 on disposable PostgreSQL 17.6 (runner apply/repeat, fail-closed dependency, existing data preserved, activation gates, concurrency, durable caps, blocking, presence, moderation/audit, avatar catalog with fake storage, atomic rollback on notification failure). Full regression (npm test list, PostgreSQL 17.6 + Chrome, --test-concurrency=1): 211 tests, 207 pass, 4 fail, 0 skipped. The failures are live-multi-audience (missing lesson-thumbnails stub, already documented) and the timed-offers 320px Chrome layout assertion (+2 parent tests). Both reproduce on an untouched copy of HEAD b010970; timed-offers passes 17/17 when run alone on the current tree. Synthetic plan check (20,000 students, 40 courses, local laptop, not a capacity claim): discovery ~13 ms median, connection list ~3.5 ms. Not verified: real R2 avatar upload/serving, real browser/mobile UI (no UI yet), production-scale query plans.

Next: owner review of Phase 1A; approval decision for the two held migrations; legal/minor-safeguarding review (D-5) before any production enablement; then Phase 1B frontend (plan §B). Known caveat: `GET /api/user/notifications` returns `SELECT *`, so the new nullable `social_actor_id` (public social ID) is visible to the recipient.

### 2026-11-27 — Clear payment steps in copied messages (local)

Applied owner-provided E-Dinar card/post-office instructions with five steps; bank and D17 use three concise steps. Each message separates the account number and explains receipt upload and verification. Plain-text clipboard format preserved. Syntax and all three message checks passed; no financial/schema changes or deployment.

### 2026-11-27 — Complete wallet payment instructions (local)

Copy buttons now copy clear French payment messages: bank holder/bank/RIB, E-dinar holder/RIB, and five D17 transfer steps. Numbers are isolated on their own lines; messages use displayed account details and never invent a payment amount. Plain text works across messaging apps. Clipboard feedback/error handling preserved. JS syntax and message checks passed for all three methods, changed account values and missing details. No financial/backend/schema changes; not deployed.

### 2026-11-27 — Wallet account copy buttons (local)

Added compact accessible copy icons before E-dinar, bank RIB and D17 numbers. Copies digits without display spaces, confirms with a checkmark and existing wallet toast, and reports denied clipboard access. No payment, API or database changes. JS syntax and isolated interaction checks passed for all three targets, success and denied clipboard paths; real browser/mobile visual validation remains outstanding. CSS/JS asset versions updated.

### 2026-11-27 — Learning page header: chapter line removed, compact mobile header (local, uncommitted)

Lessons no longer show the chapter heading above the title (still available to screen readers; replays keep their date line). On phones and tablets, back sits left and the lesson list right on one row, followed by a compact title with « Leçon x / y » inline; the video starts ≈115px higher on a 390×844 phone. CSS only (`course-details.css` `?v=20261127-header1`); no change to course-details.js, chapter data, navigation, Video.js or cinema mode. The offers carousel animation, swipe and rapid taps were verified frame by frame in a real headless Chrome. The known failing `live-multi-audience` test comes from the concurrent lesson-thumbnail import in `routes/content.js` (stub missing in the test), not from UI work.
### 2026-11-27 — Offers on phones: whole offer and purchase button always on screen (local, uncommitted)

The mobile offer card now fits the visible viewport (JS-measured `--offer-max-h` from visualViewport and innerHeight, safe-area aware). Only the benefits list scrolls when there are too many. There is one orange full-width CTA footer per card, with the owned and unavailable states preserved, and the arrows are centred on the card's sides. Programmatic check: button and card inside the viewport at first render and after every slide, at 10 phone sizes (150/150). offers.css ?v=10, offers.js ?v=24; timed-offers test updated to the new rule (stricter on phones, desktop unchanged). No change to prices, offers data, purchase or payment logic, or the desktop layout.
### 2026-11-27 — Student mobile fixes: Code Pratique header, offers carousel, courses banner and cards (local, uncommitted)

Code Pratique mobile header is a single compact row (views/pages/code/index.ejs inline CSS; copy feedback icon-only). Offers on phones are a real horizontal carousel (scroll-snap + 300 ms arrow animation, swipe, side arrows, counter/dots below; offers.js initMobileOfferNav, offers.css ?v=9, offers.js ?v=23); root cause was vertical scrollIntoView on a stacked list. Courses banner shows a large, faded-in Bugi on phones; course cards are full-width vertical cards with uncropped 16:9 artwork (courses.css ?v=20261127-mobile3, courses.js ?v=8). No change to prices, offers data, purchase logic, Python execution or CodeMirror. Details: STUDENT_UI_MIGRATION.md.
### 2026-11-27 — Student UI Phase 2: professional refinement + mobile menu fixes (local, uncommitted)

Polish layer in `backend/styles/student-ui.css` (rebuilt, `?v=20261127-ui2`): popups, dashboard tiles, courses states, wallet table/modal/toasts, notification states, transitions (120–300 ms, reduced-motion aware). Mobile drawer now opens under the header so the menu button stays visible as a close button; drawer shows « Synta Academy ». Header bell/avatar/profile items became real buttons/links with aria-expanded and Escape handling (`views/partials/header.ejs`, `public/js/user.js` → `?v=20261127-ui2` in all student views). Courses/wallet markup uses `sa-btn`/`sa-badge`; profile toast restyled (`profile.js?v=2`). No business logic, API, auth, payment or admin change. Tests 181/182 (1 failure from concurrent lesson-thumbnails work), 0 skipped. Docker build still not run (no Docker here). Details: `STUDENT_UI_MIGRATION.md`.
### 2026-11-27 — Lesson thumbnails from lesson videos (local, uncommitted)

Dashboard « Continuer l’apprentissage » cards show a frame of each lesson video. Frames are captured in the admin browser and stored at R2 `lesson-thumbnails/<lessonId>.jpg` (no schema change): automatically after uploading/replacing a lesson video, per lesson via « Nouvelle miniature », and for already-uploaded videos via « Créer les miniatures manquantes » (programme modal). Student route `GET /api/content/lesson-thumbnails?ids=` is read-only (does not touch `lesson_progress`) and only answers enrolled/preview lessons that still have a video. Dashboard applies an image only after it loads (frame → course image → placeholder). Owner action before relying on it: the R2 bucket CORS must allow GET from the admin origin for the two buttons that read stored videos (the upload path reads the local file and only needs the existing PUT rule). Not verified against real R2; verified locally: capture from a local file (random, non-black frames), CORS error messages, card display/fallback, 401/403 on the routes, tests 52/52. Next: run « Créer les miniatures manquantes » once per course after deploy.

### 2026-11-27 — Student UI: Tailwind CSS 3.4 + Preline 2.7 foundation and visual modernization (local, uncommitted)

Added a scoped design system for student pages: `backend/tailwind.config.cjs`, `backend/styles/student-ui.css`, built to `backend/public/css/student-ui.css` (`npm run build:css`) and linked last in `views/partials/head.ejs` (`?v=20261127-ui1`). Utilities are prefixed `tw-`, Preflight is off, shared primitives are `sa-*` classes. Tailwind 4 / Preline 3+ rejected: they need Safari 16.4+. Preline JS not shipped (vanilla handlers exist; avoids double init). Dockerfile gains an `assets` build stage; runtime image still `npm ci --omit=dev`. Pages: profile (pilot, markup uses primitives, `profile.css` deleted), shared shell, dashboard/courses/wallet/offers token alignment to brand navy #013047, orange #F6851F, turquoise #219EBC. Calendar and protected pages (learning player, Code Pratique, checkout, live) unchanged apart from the shell and focus ring. `user.css`/`popups.css` untouched (admin + landing use them). Tests 100/100, 0 skipped; no overflow at 320–1920px; no console errors. Real `docker build` not run (Docker not installed). Checklist: `STUDENT_UI_MIGRATION.md`.
### 2026-11-26 — Optional email confirmation implemented locally (supersedes the earlier instruction-only change)

Owner explicitly clarified: free-session students may skip inbox confirmation now and verify later. Added a visible Continuer sans confirmer pour le moment action on final registration; it securely binds the completed guest result, asks for a password, creates a USER account with email_verified=false, reserves the server-published occurrence and enters the normal session/dashboard. It does not set verified=true, overwrite/link an existing account, accept body identity/role flags or grant paid courses. Verified email activation remains supported. Existing account/password creation transaction is shared by both paths; registration/attempt locks use consistent order.

Free-session-sourced USER accounts with valid password and campaign provenance may reconnect while unverified; ordinary unverified signup/admin restrictions remain unchanged. Google still rejects linking an unverified local email. Profile adds an optional confirmation/reminder card. Authenticated status/reminder endpoints use req.user.id only and reuse existing24-hour verification tokens and the normal verification page; body email/userId ignored. New client file backend/public/js/email-verification-reminder.js MUST be included in a future release. No schema/migration/new environment variable.

Validation: complete regression193/193, zero failures/skips (185.7s; Temp/deferred-email-all.log). Final direct-skip browser refinement18/18, zero failures/skips (Temp/deferred-email-final-focused.log). Real Chrome mobile registration/profile, account creation/login, subsequent verification, duplicate activation, wrong-password/ordinary-unverified rejection, Google no-link and existing-account takeover attempts verified on disposable PostgreSQL with mocked email/Google/Zoom. Syntax and git diff --check pass. Existing financial/access/recording tests remain green. No production, commit, push or deployment for this new behavior.

Files: routes/session.js, routes/auth-api.js, services/free-session-funnel.js, public/js/session.js (?v10), new public/js/email-verification-reminder.js, session/index.ejs, profile/index.ejs, existing funnel tests and business/architecture/state documentation. Next TASK-FREE-FUNNEL: review and publish this local optional-verification change when requested; check real email delivery after deployment. Earlier required-verification notes in history are superseded only for the approved free-session flow.

### 2026-11-26 — Clear email-confirmation next step (local)

Owner clarified that verification stays required; add an obvious instruction. After successful registration request, the existing status notice now starts with a bold envelope cue: Ouvre ta boîte mail et clique sur le lien de confirmation pour continuer. Added spam-folder guidance; retained account-neutral conditional messaging. Notice receives focus/scroll visibility and stale notice hides during retry. Session asset version9. No auth/API/schema changes. Existing mobile email verification and full affected funnel/browser suite17/17 passed (zero failures/skips), plus syntax and diff checks. Files: session.js, session/index.ejs and existing funnel browser assertions. No commit/push/deployment by this task.

### 2026-11-26 — Friendly free-session question editor (local, not deployed)

Replaced JSON option/correct-answer fields in backend/public/admin/pages/free-session.html with editable choice rows, add/remove buttons and a Bonne réponse radio. Ordering questions show the correct sequence with up/down controls. Existing object IDs/metadata, primitive string options and untouched option ordering are preserved; removing the selected answer requires an explicit new choice. Question-list answer previews show readable labels. Added French validation, duplicate-save protection, dialog semantics, Escape/focus return and keyboard focus containment. No backend API, database or migration changes.

Validation: real Chrome at320/390/1440px, object-ID/no-op preservation, Arabic label edit, legacy text choices, ordered-answer changes, add choice, missing-label/answer errors and Escape; complete affected funnel suite17/17, zero failures/skips on disposable PostgreSQL with mocked providers. Log: C:/Users/abidi/AppData/Local/Temp/free-question-editor.log. git diff --check passed. Changed files: admin HTML, backend/tests/free-session-funnel.test.js and state/changelog docs. No commit, push or deployment for this UI request; earlier migration deployment approval remains scoped to that release. Next: review/publish this UI change when requested. No known blocker for the question editor.

### Deployment handoff —26 November2026

Published normal commit12ed411 to origin/main successfully (no force push). Both free-funnel/public-occurrence migrations are now in the production manifest;191/191 promoted-manifest tests passed. Final live public API check still returned funnel:false, count:3, no published occurrence. GitHub public commit status exposed no deployment checks. No authenticated Coolify/API/SSH deployment connection is available; automatic rollout is unverified. Owner must deploy latest12ed411 in Coolify if manual deployment is configured. Then verify funnel:true and use Configuration de la Session to explicitly publish the intended date. No manual production SQL or automatic date selection performed. Original approvals persist; do not request migration/deployment permission again for this same release. This final verification note is saved locally after the published release commit to avoid triggering an unnecessary second deployment.

### Free-session activation release validated —26 November2026

Both owner-authorized migrations are promoted unchanged to database/migrations. Complete promoted-manifest regression passed191/191, zero failures/skips (182.2s), using disposable PostgreSQL and real local Chrome with mocked external providers. Original20 production checksum fingerprints unchanged. Exact production-shaped upgrade, financial/access/history preservation, guest-first email/login/Google journeys, mobile admin publication, missing-dependency guard, concurrency/repeat/rollback checks passed. No application code changed for this activation release. Log: C:/Users/abidi/AppData/Local/Temp/free-session-promoted-all.log.

Authorized deployment commit is being published normally to origin/main; no force push. Actual production activation must be checked against the public campaign API after Coolify deploys it. Explicit admin date publication remains required. Direct Coolify control/production backup verification is unavailable here; do not claim a deployment or backup completed merely from Git push. No manual production SQL performed.

### 2026-11-26 — Owner authorized free-funnel migration promotion and deployment

Owner explicitly approved promoting/deploying250004 and260005, then confirmed the preceding application changes had already been deployed. Public read-only API verification returned funnel:false, count:3, no published occurrence: code was live but held SQL was excluded by Docker. Promoted ONLY202611250004_free_session_funnel.sql and202611260005_free_campaign_public_occurrence.sql to database/migrations without changing either normalized checksum. The two audience/access pending files remain held. Automatic Docker migration runner activates the promoted files on the next deployment; no manual production SQL or credentials required. Tests retain explicit pre-promotion inventories to verify historical behavior, and the exact release manifest upgrade preserves original20 receipts/data. No application business-rule change.

This funnel's deployment and necessary migration steps are authorized; do not repeat the same permission question. Normal migration safety, backups, checksums, access control and reporting still apply. Final public occurrence remains an explicit admin choice: never auto-publish or change old reservations. No new environment variable.

Validation in progress against the promoted manifest; production activation not yet claimed. No direct authenticated Coolify/database connection is available. Next: finish regressions, publish the tested activation commit using normal Git push, verify the public funnel status after deployment, then select the intended date via admin. Preserve all historical data and R2/Zoom objects.

### 2026-11-26 — Final free-session journey COMPLETED LOCALLY

Owner approved local implementation/disposable PostgreSQL testing of FREE_SESSION_FINAL_FLOW_PLAN.md and held260005. Admin-owned published occurrence, publish/unpublish controls and allowed-section subsets are implemented in existing configuration panel. Student date selector removed entirely; real read-only session card/no-date state. Quiz/result precede new registration; authenticated students claim automatically with no profile form. Email same-page verification/refresh, normal login return and secure Google onboarding retain results. New accounts inherit class/single section or choose an allowed subset section; existing profiles/balances/paid rights remain unchanged. Publication/claim/cancel locking and composite FK prevent wrong-date/cross-campaign reservations. Existing confirmed reservations are never moved; no published date produces no seat and no unpublished session in activation response. Legacy historical entitlements retained.

Executed: complete PostgreSQL+Chrome suite191/191, zero failures/skips (179.7s; free-session-final-complete.log). After final result/no-date refinements, dependency guard and extra concurrency assertions, affected funnel+complete migration compatibility rerun30/30, zero failures/skips (26.5s; free-session-final-focused.log). Student widths320/375/390/430/768/1440, admin360/390/1440. Actual browser email verification, verified refresh, password activation, existing-account login return and member auto-reservation passed. Mocked external email/Google/Zoom; no real provider/physical-device claims. Runner missing-dependency refusal, original20 checksums, concurrency/repeats, old OR rows and financial/history snapshots pass. Syntax and diff whitespace checks pass.

New260005 and base250004 remain in database/pending-migrations; NO promotion, commit, push, deploy or production SQL. Supplied20 production hashes unchanged; no unrelated migration changes. Earlier free-session/multi-audience conflict is resolved in local matrix tests, not asserted production-repaired. Production remains NO-GO pending separate migration/release authorization and actual environment verification. Local journey ready for controlled hosted validation after authorized test-environment activation. Next TASK-FREE-FUNNEL: owner-reviewed migration promotion/isolated environment and real email/OAuth/Zoom checks. Full report/files: FREE_SESSION_FINAL_FLOW_IMPLEMENTATION.md.

### 2026-11-26 — Lesson page: icon-only buttons + Code Pratique beside the video (local, uncommitted)

- Icon-only buttons (name in `title` + `aria-label`, or a `.lesson-sr-only` label): Retour au cours, Replays, Chapitres, Mode cinéma / Quitter le mode cinéma, Précédent, Passer au quiz / Leçon suivante, Suivant, resource Télécharger and Ouvrir dans Code Pratique. Handlers unchanged; « Passer au quiz » stays in `.btn-complete-next` textContent (pinned by learning-player test). Phones keep prev · center · next on one row.
- New lesson tab « Code Pratique » (and the resource code icon) opens the real Code Pratique page in a same-origin iframe: `/app/code-pratique?embed=1&lang=python` (lazy-created on first open). Embed mode (`routes/pages.js` passes `embed`; `views/pages/code/index.ejs` adds `body.cp-embed` and hides header/sidebar/ribbon/notice; `partials/head.ejs` skips live-session popups when embedded). The lesson page writes `synta:practice-starter` and calls the frame's `loadPracticeStarterFile()`; nothing of the editor is copied. Replays keep navigating to /app/code-pratique.
- Language hook for later (e.g. C++ for university students): `LESSON_CODE_RUNTIME` in `public/js/course-details.js` (lang, tab label, file extensions). Code Pratique does not read `lang` yet; add the runtime there and both pages follow.
- Layout: on desktop opening Code Pratique turns cinema mode on automatically and saves it like a click (`synta:course-theater=1`): it stays on when switching back to Aperçu/Ressources and for later lessons, until the student clicks « Quitter le mode cinéma » (2026-11-26). Replay in the URL (2026-11-27): an open replay is kept in the URL as `?id=<course>&replay=<session>` (+ `&part=<index>` for parts > 0) via `syncReplayUrl`, so refresh, back/forward and shared/calendar links reopen it (`openReplayFromUrl`, same reload/new-link rule as `?lesson=`); an unknown replay id falls back to the course page with a clean URL. The calendar's existing `?replay=` links keep working. Verified by simulating reload/new-link in the page (the local course has no replays). Replays have no Aperçu tab (2026-11-27): `renderPlayerView({ description: null })` drops Aperçu; Ressources is the first/default tab (`courseMain.lessonDefaultTab`), the replay date stays in the header, and « Partie 1 / 2 » buttons sit at the top of Ressources. The fitted card keeps room for up to 3 rows of files (+ the parts row), so 5 files never scroll at 1613×867. PDF reader (2026-11-27): lessons and replays with a PDF (`preview_url`) get a « PDF » tab after Code Pratique (`showLessonPdf` / `openInLessonPdfPanel`): the browser PDF viewer in a frame opened with `#toolbar=0&navpanes=0&view=FitH` (no thumbnails/toolbar, pages fit the panel width; « Nouvel onglet » opens the full viewer), a picker when there are several PDFs, and « Nouvel onglet ». The eye button « Ouvrir le PDF » opens it in that tab (Ctrl/middle click still opens a new tab). Like Code Pratique (`.lesson-tab-tool`, `.is-tool`): hidden in normal desktop mode, opening it switches to cinema mode, leaving cinema returns to Aperçu; always shown on phones/tablets. Cinema mode now puts the card beside the video whenever the video stays ≥95 % as large (was: 10 % larger), side card min 340px, tool tabs become icons in a narrow card (container query). Caveat: phone browsers (Android Chrome, iOS Safari) may not render a PDF inside a frame; students then use « Nouvel onglet ». Not verified with real R2 signed PDF URLs. Code Pratique on desktop (2026-11-27): in normal mode (≥1024px, page with a video) the Code Pratique tab is hidden (`.can-cinema` + CSS); « Ouvrir dans Code Pratique » on a .py file switches to cinema mode and opens it; leaving cinema mode while coding returns to Aperçu. Phones/tablets and lessons without video keep the tab. Shared video page (2026-11-27): chapter lessons and replays now render through ONE template, `renderPlayerView()` in course-details.js (header · frame · prev/next · Aperçu / Ressources / Code Pratique; theater, fit layout and embedded Code Pratique included), so a layout change applies to both. Replays: context « Replay de la séance · date », counter « Replay i / n », prev/next and the counter follow date order (`orderedReplaySessions`, oldest = 1, latest = n / n, Suivant disabled on the latest) even though the replay list shows the newest first, Aperçu shows the date and parts, the replay list is the right column (`.course-sidebar.is-outline`). Normal desktop mode (≥1024px, not cinema): Précédent / Suivant sit on both sides of the video (`.is-side-arrows`, positioned from `--frame-top` / `--frame-h`), and `fitLessonLayout` keeps room in the card for up to 2 rows of resource tiles (`LESSON_RESOURCE_*` constants; 5 files fit without scrolling at 1613×867 and 1920×1000). Resources in the card are a tile grid (blocks when wide, one per line in the narrow cinema card); each file is one box with its own download / PDF / Code Pratique buttons inside (all sizes). Cinema mode and phones keep the arrow row under the video. Replays tested locally with sample sessions only (the local course has no replays). App menu (2026-11-26): course-details starts with the menu open (`<body class="">`); cinema mode adds `body.course-rail` (icon rail) and normal mode / leaving the lesson removes it (`setCourseRail` in course-details.js). The old `synta:course-menu-expanded` preference is no longer read or written; the rail toggle button still expands/collapses for the current view. End of video (2026-11-26): the orange center button under the player (`.btn-complete-next`, « Passer au quiz » / « Leçon suivante ») is removed for video lessons; it stays only for lessons without a video. At the end of the video the existing countdown card proposes the mini-défi (eyebrow « Mini-défi », « Ouverture dans N s », Continuer / Annuler) or else the next lesson (unchanged). Completion is still saved at 90 % / end of the video. Local seed mini-défi has 1 question, so it shows « Ce quiz est indisponible » locally (pre-existing data issue, quizzes need 3). Details card placement (2026-11-26): normal mode always puts it under the video, the same width as the video and nav (the chapters column already takes the side); only cinema mode places it beside the video when there is room. The Code Pratique tab uses exactly the same card as Aperçu/Ressources (same width; switching tabs never resizes the video); beside the video the card runs from the top of the video to the bottom of the column. When the card is below the video (narrow columns, phones) the editor card is 560px / min(600px, 80vh) tall.
- Embedded editor shows main.py with the console below it at every width; the Variables panel and the phone pane tabs are hidden in embed mode only (`body.cp-embed` rules in `views/pages/code/index.ejs`).
- Below the video, Précédent / quiz / Suivant have 0.6rem extra top padding (≈22px from the video).
- Code Pratique fix (also on its own page): between 701 and 768px all panels but one stayed hidden while the phone tabs were not shown; panels now show above 700px.
- Validation: local synthetic course at 1849×910 (normal + cinema), 1366×768, 1024×768, 375px; Run + `input()` inside the embedded editor; tests 50/50 (`--experimental-vm-modules --test-concurrency=1`). Not verified: opening a real `.py` lesson file (the local stack has no R2 files; tested by queuing a starter file), physical devices.

### 2026-11-26 — Course page: lesson in URL + stable player (local, uncommitted)

- URL: opening a lesson writes `/app/course-details?id=<course>&lesson=<lesson>` with `history.replaceState` (Turbo state kept; `lessonId` added to the entry state). Load reads `id` + `lesson`: a valid, unlocked lesson opens paused (device resume chip + server resume kept); unknown/locked lessons show the chapters and clean the URL. Refresh/back-forward keeps one history entry (`performance` navigation type); a new link makes the current entry the chapter list and pushes the lesson. Forward re-opens the lesson (`popstate`). Replays/returning to chapters drop `lesson`.
- Fallback: `localStorage['synta:last-course']` is saved on every successful course load; `/app/course-details` without `id` uses it, and only shows « ID du cours manquant » when nothing is stored. Backend: `routes/pages.js` legacy `/course-details.html` redirect now keeps the query string (was dropping `?id=`). Every other `course-details` link already carried `?id=`.
- Player: the frame is a true 16:9 box sized by width (`--frame-w` from `fitLessonLayout`; no max-height letterbox). « Chargement de la vidéo… » / error is an overlay inside the frame (`.course-video-status.is-overlay`). `learning-player.js` no longer turns on native controls while Video.js loads (fallback on failure or after 8 s); the lesson `<video>` has no `controls` attribute; `learning-player.css` hides undefined Video.js elements. Asset versions: CSS `?v=20261126-stable`, `learning-player.css?v=3`, `learning-player.js?v=4` (course + calendar pages), `course-details.js?v=13`.
- Validation (synthetic local course): frame size/position and nav position identical in loading and ready states at 375, 768, 1280, 1920 (and cinema mode at 1280/1920); ratio 1.778; no horizontal overflow; refresh, back/forward, missing id, bad lesson id, legacy .html link. Tests: learning-player, lesson-completion, videojs-mobile/assets, course-markdown, lesson-preview, security, homepage, admin-catalog-filters 50/50 (run with `--experimental-vm-modules --test-concurrency=1`; learning-player can time out when run in parallel). Not verified: a locked lesson in ?lesson= with a real non-enrolled account, Chrome Performance-panel CLS recording, physical devices.

### 2026-11-26 — Course player fit-to-screen layout (local, uncommitted, front-end only)

- Desktop (≥1024px) lesson view no longer scrolls as a page: the lesson column and the « Chapitres du cours » outline are two full-height panes with their own scrollbars (outline title + progress pinned). Container uses the full width; outline width `clamp(300px, 22vw, 400px)`.
- `fitLessonLayout()` in `public/js/course-details.js` (ResizeObserver on the column, header and nav) sizes the video so header + video + nav + details card fit the screen (`--frame-max-h`, letterboxed when wide). On wide screens, when it gives a ≥10% larger video, the Aperçu/Ressources card moves beside the video (`.is-side-details`, `--frame-w`). Cinema mode keeps only the tab bar visible below the video. The header is one compact line from 1280px; between 1024 and 1279px the title gets its own line.
- Phones/tablets (<1024px) are unchanged (stacked, normal page scroll). Asset versions: CSS `?v=20261126-fit`, `course-details.js?v=12`.
- Validation: synthetic local course at 1920×910, 2560×1080, 1536×864, 1366×768, 1280×720, 1024×768 (no column scroll, no horizontal overflow), cinema mode at 1920, 900px and 375px regressions; player/course tests 7/7. Not checked on physical devices or with very long lesson descriptions (those scroll inside the details card).

### 2026-11-26 — Course player focus layout (committed in 088c011, front-end only)

- Files: `public/js/course-details.js`, `public/js/learning-player.js` (?v=3), `public/css/course-details.css` (new block at the end, ?v=20261126-player via `views/partials/head.ejs`), `views/pages/courses/details.ejs`. No route/API/database change; data text is rendered unchanged.
- Behavior kept on purpose: when a mini-défi follows the lesson, the quiz still opens as soon as the video ends (tested learning checkpoint); the next-lesson overlay (5 s, Continuer/Annuler) appears when no mini-défi follows. Server resume still runs; the device-stored position adds « Reprendre à … » (or « Recommencer au début »). The center button keeps its existing handler/labels (« Passer au quiz » / « Leçon suivante »).
- localStorage keys: `synta:course-menu-expanded`, `synta:course-theater`, `synta:lesson-position:<user>:<lesson>`.
- Validation: browser checks on a synthetic local course at 1366×768, 900px and 375px (no horizontal overflow; video fits 768px height; shortcuts K/Espace/←/→/M/F from the page). Tests learning-player, lesson-completion, videojs-mobile/assets, course-markdown, lesson-preview, security, homepage, admin-catalog: 50/50. Not checked on physical phones. Note: commit 29450f4 captured an early, incomplete version of course-details.js; commit the current files together.

### 2026-11-26 — Final funnel request: schema approval pending

Read owner attachment Final Free Session Funnel UX & Registration Flow. Existing guest/auth/quiz/Zoom/reservation architecture inspected. Prepared FREE_SESSION_FINAL_FLOW_PLAN.md and pending 202611260005_free_campaign_public_occurrence.sql: nullable public occurrence UUID with campaign-owned composite FK, nullable allowed-sections array retaining existing scalar targeting. NOT applied, implemented against, or promoted. Approval requested under AGENTS.md rule1; await explicit local authorization before schema-dependent changes. Held250004 guest funnel remains excluded from production. Do not silently activate or promote it.

Independent empty-quiz bug fixed: zero active questions now shows Défi bientôt disponible and explanatory preparation copy; disabled cursor no longer spins. Versioned session JS7/CSS5. Actual PostgreSQL+Chrome funnel run15/15, zero failures/skips, including empty state at320/390/1440 and existing quiz/resume at320/375/390/430/768/1440. No production/commit/push/deployment. Date dropdown, publication and automatic final-flow changes are intentionally not yet claimed complete; next is approved local schema implementation and full flow tests.

### Final validation completed — 2026-11-26

**189 tests passed, zero failures, zero skips**, full current combined-workspace PostgreSQL + Chrome suite after the final guest-console and player access-state corrections (169.1 seconds). Log: C:/Users/abidi/AppData/Local/Temp/production-readiness-final-repaired.log. Both preceding player failures were resolved and passed in isolation and this complete rerun. Five-minute authorization boundaries, campaign aliases, financial preservation, migrations and recording regressions pass. Syntax checks and git diff --check pass. Earlier incomplete/failure results below are historical, retained for transparency.

Local tested functionality READY for final release review. Production remains NOT AUTHORIZED until owner approves the exact combined release and operator performs backup/preflight. Hosted staging is explicitly waived. The current migration directory contains25 files, including five not in the supplied20-row ledger; concurrent security-task promotions must be included only under their separately approved scope. Alias checksum and all20 supplied hashes unchanged. No new environment variables from this follow-up. Held funnel is not activated. No production action, push or commit by this task. Read PRODUCTION_RELEASE_READINESS_20261126.md before any deployment.

### 2026-11-26 — Final release review and guest-console correction

Hosted staging explicitly waived by owner. Earlier complete PG/Chrome run: 173/173; formerly intermittent player/join subset passed 19/19 twice. Final expanded combined-workspace rerun: 187 passed /2 failed /0 skipped (189 total); concurrent lesson-layout edits introduced an undefined currentCourseHasAccess variable. Corrected by retaining the existing API-derived access boolean; no backend authorization change. Affected player rerun is in progress; do not claim final GO before its result and final combined rerun. New guests no longer probe protected placement /status without a cookie; email-link recovery and protected middleware retained. Visual-transition ready rejection handled on pageswap/pagereveal. New regression verifies both and guest browser no-probe behavior.

Alias migration promoted unchanged (0eef849017d229245018da1cf5b7bba793af1a9880bef1ff8f1d396f11a0019a); all supplied 20 production hashes match. Concurrent work added/committed deactivation and Bugi usage migrations; actual approved directory now has25, five absent from supplied ledger. No unrelated promotion by this task. Review exact combined manifest, do not assume alias-only deployment. Held funnel remains excluded; no guest-first reservation activation. Supplied legacy registration schema preserved; missing reservations not alias blocker. Synthetic backup/restore passed14 table snapshots, no production access.

See PRODUCTION_RELEASE_READINESS_20261126.md for backup, migration/deployment, recovery and non-destructive smoke procedures. No push/deployment/production migration by this task. Production NOT AUTHORIZED; next: finish affected tests, freeze combined revision/manifest, owner approval and operator backup/preflight.

### 2026-11-26 — Independent campaign flexibility completed locally

No per-class campaign cap exists; verified five campaigns, four targeting 3ème. New read-only configured profile fields, strict open-profile validation and server-authoritative Google onboarding reuse the normal profile saver. Existing complete users are preserved. Owner-approved held 202611260002_free_session_slug_aliases.sql reserves old/current links globally; 302 no-store redirects, immutable ownership and stable-ID drafts preserve rename/reuse behavior. No alias/funnel promotion or production action.

Focused 68/68 (Chrome/mobile plus disposable PostgreSQL), full current workspace 150 pass /0 fail /14 browser skips (164 total). Mocked Google/email/Zoom; real hosted validation pending. Concurrent renewal/live-join work was preserved; its refresh-token promotion was not this task's action. See FREE_CAMPAIGN_FLEXIBILITY_IMPLEMENTATION.md. Next TASK-FREE-FUNNEL: authorized combined staging and separate migration-promotion review; production remains NO-GO.


Final repeat evidence: non-browser suite 159 tests /143 passed /2 failed /14 skipped; failures were one exact five-minute join-boundary assertion plus parent, while isolated live suite passed 17/17 and full Chrome run passed that case. Full Chrome run remains 164 /163 pass /1 intermittent Video.js speed failure; isolated Video.js rerun passed 1/1. Compatibility suite 10/10, original CHECK conflict absent. These intermittent results remain explicit NO-GO risks; no player/join logic or security assertions changed. See SESSION_MIGRATION_COMPATIBILITY.md.


Validation update for the compatibility fix: final full PostgreSQL+Chrome run 164 tests /163 passed /1 failed /0 skipped. All former migration failures pass. Remaining intermittent Video.js speed assertion passed on isolated rerun (1/1); precise cause unproven, player code/tests unchanged. Dedicated compatibility 10/10, corrected replay-management fixture/browser 5/5. Keep production NO-GO pending this test classification, schema evidence and hosted staging. No production changes.

### 2026-11-26 — Security batch finalized locally (uncommitted, not deployed)

- Owner approved promotion of 202611260003 (deactivation) and 202611260004 (Bugi usage) into `database/migrations/`; applied only to a disposable PostgreSQL 17 through the real runner (second run applies nothing).
- Bugi: default 15/day for Bugi offers (3 free). Shared Gemini budget: `BUGI_GLOBAL_DAILY_LIMIT` 200, `BUGI_GLOBAL_PER_MINUTE` 8, free students limited to `BUGI_FREE_SHARE_PERCENT` 60% of each (advisory lock serializes the platform count). Gemini 429 pauses Bugi without reserving quota. Per-minute window is per process (single Coolify instance).
- Deactivation now immediate: `requireAuth`, `authApiMiddleware`, `auth.js` and the live join guard re-check the account on every request (`configureAccountChecks(pool)` in server.js).
- Receipts: new uploads use a random file name and only the storage key is saved (no public link generated); admin proxy reads both new keys and old public URLs; students no longer receive `receipt_url` (only `has_receipt`). Bucket, folders and public-access setting untouched; no code depends on public access. NOT private by itself: if the bucket's public access is on, any receipt (old or new) is reachable by whoever obtains its address. Follow-up task.
- Validation: full suite 189/189 pass, 0 skipped, with PostgreSQL 17 + Chrome (includes production-ledger migration compatibility and readiness probes).
- Owner confirmed `202611260002_free_session_slug_aliases.sql` is part of the release (promoted in pushed commit 2eb5b3b). Guest-first funnel tables stay off: `pending-migrations/202611250004_free_session_funnel.sql` remains held, and the code detects its absence. Free share default lowered to 20% (`BUGI_FREE_SHARE_PERCENT`).
- Remaining before production: staging verification (funnel/aliases, real Resend/Gemini/R2), production schema type check, Cloudflare/Coolify proxy check for `TRUST_PROXY_HOPS`; old receipts reachable if the bucket is public.

### 2026-11-26 — Student deletion safety, deposit limits, Bugi daily quota (local, uncommitted)

- Deletion: `DELETE /api/admin/student/:id` now refuses (409, French message, `canDeactivate`) whenever balance/debt or any financial/audit history exists; FK violations roll back to a savepoint. New `PATCH /api/admin/student/:id/status {active}` deactivates/reactivates (needs HELD `pending-migrations/202611260003_user_account_deactivation.sql`; button hidden until applied). Deactivation revokes refresh tokens and is enforced at password login (after the password check), Google, magic login, password reset, session renewal (`loadUser`), page access (`attachUserProfile`) and student money routes (`requireActiveAccount`). API calls with an already-issued access token that are not money routes keep working ≤ 1 hour.
- Deposits: `services/deposit-requests.js` validates amount (two decimals, ≤ `DEPOSIT_MAX_AMOUNT`=1500), method allowlist, reference and description; inserts under `SELECT … FOR UPDATE` on the student with max 5 pending (`DEPOSIT_MAX_PENDING`), duplicate reference (any status) and same amount within 120 s refused; extra burst limit 10/15 min. Receipt upload happens after a pre-check and is deleted if the locked insert refuses. Admin confirm dialog now shows amount + student. Wallet credit path unchanged.
- Bugi: `services/bugi-quota.js` — eligibility reuses offers.features `{"key":"bugi","active":true}` + `timedCourseGrant` / legacy entitlement with live enrollment; reserve-before-Gemini under row lock, commit on success, release on failure; `GET /api/ai/quota`; 429 `BUGI_DAILY_LIMIT` with the owner's French messages. Persistence needs HELD `pending-migrations/202611260004_bugi_daily_usage.sql`; until then an in-memory counter (lost on restart, logged once). Limits via env (no admin settings table exists). Drawer shows « N questions restantes aujourd’hui ».
- Tests: new `tests/account-deposit-bugi.test.js` (in npm test): 11 pass + 1 PostgreSQL integration test skipped locally. Mutation check: removing the row lock makes the concurrency test fail. Full npm test list: 109 tests, 83 pass, 0 fail, 26 skipped (PostgreSQL/Chrome not available on this machine). NOT verified: real PostgreSQL concurrency, browser rendering of the Bugi quota line and admin buttons.
- Investigated only (no change): receipts and CSP — see CHANGELOG entry of the same date and the report to the owner.
- Next: owner approval for 202611260003 / 202611260004, run the PostgreSQL suites, then staging.

### 2026-11-26 — Password reset by email + log out everywhere (BUG-006, local, uncommitted)

- Students request a link at `/password-reset`; `POST /api/auth/forgot-password` always gives the same reply (no account enumeration), limited to 5/15 min per IP and 3/hour per email. Email is sent with Resend using the shared verification layout (`renderEmailLayout` in `services/email.js`; verification HTML verified byte-identical after the refactor).
- Token (`services/password-reset.js`): JWT signed with an HMAC key derived from `JWT_SECRET` (cannot act as a session token), 1-hour expiry, bound to a fingerprint of id + email + current password hash → single use and invalid after any password change. No migration. It travels in the URL fragment, is stripped from the address bar on load, and the page sends `no-store` + `no-referrer`.
- `POST /api/auth/reset-password` re-checks the token under `FOR UPDATE`, sets the bcrypt hash, marks the email verified (the link proves ownership), revokes every refresh token (`revokeAllUserSessions`, safe if the table is missing), clears cookies on this device and sends a "mot de passe modifié" notice. Admin `change-student-password` now also revokes the student's sessions (no notice email). Access tokens already issued still expire within 1 hour.
- Login shows « Ton mot de passe a été changé » via `/login?reset=done`. `authentication.js` `resetPassword()` now calls the API.
- Validation: security suite 40/40 (reset flow: enumeration, forged/tampered/expired/reused tokens, revocation, notice, email escaping). Page checked in Chrome at 375px against a stub API (request, sent, mismatch error, success, expired). NOT tested: real Resend delivery and the PostgreSQL-backed suites (no local DB). Test a real reset on staging before announcing it.

### 2026-11-26 — Three student UX fixes (local, uncommitted)

- Hourly logouts: owner approved promoting `202611200001_create_refresh_tokens.sql` into `database/migrations/` (header comment updated before any application). The next deploy applies it; existing renewal code then keeps students signed in. Owner then set the policy to 30 days without a visit (`REFRESH_IDLE_MS`, was 14) and 90 days after sign-in at most (`SESSION_MAX_MS`, was 30). Existing refresh cookies keep their original expiry until renewed. Not yet done: revoke sessions on password change, "log out all devices". Tests that read it from `pending-migrations/` now read `migrations/`; the production-ledger compatibility test expects refresh + repair as the two files the next deploy applies.
- Join link: `GET /api/live/:sessionId/join` now redirects a signed-out or expired student to `/login?next=/app/calendar?session=<id>` (plus `reason=expired`) instead of a JSON 401. No DB read before authentication; authorization and join window unchanged.
- Rate limiting behind proxy: `server.js` defaults `trust proxy` to 1 hop when `NODE_ENV=production` and `TRUST_PROXY_HOPS` is unset; an explicit value (including 0) wins. Startup logs the effective hops. `.env.example` documents Coolify = 1, +1 if Cloudflare proxies in front. Verify the real topology in Coolify.
- Validation: security suite 38/38 (new join-redirect test). PostgreSQL-backed suites (session-renewal, live, migration compatibility, readiness) SKIPPED locally: no `BUGI_QA_POSTGRES_PORT`. Run them before deploying.
- Next: run the DB suites, deploy, confirm `[sessions] Automatic renewal ready` and `[proxy] Trusted proxy hops` in startup logs. Remaining audit items (password reset BUG-006, receipt bucket privacy, monthly→annual enrollment conversion, events timezone) are still open.

### 2026-11-26 — Session migration compatibility corrected locally; production NO-GO

The conflicting direct-course CHECK is replaced by an exact-hash-pinned compatibility SQL at the original dependency position. Original 202611250002 SQL/checksum and existing ledger rows remain unchanged. Fresh/unapplied databases use a compatible bootstrap; already-applied originals receive constraint-only repair. OR relationship triggers and student authorization remain unchanged. No held migration promoted.

Owner supplied the production ledger: all 20 filenames/checksums match local source, including original free campaigns and custom installments. Production therefore needs only the constraint repair, not a repeated bootstrap/backfill. Missing pending ledger entries do not prove physical schema absence; deployment still requires schema verification, staging and approval.

The former 14 live failures are resolved in local regression. See SESSION_MIGRATION_COMPATIBILITY.md for final test results, supported ledger states, safe sequencing and rollback. Original BROKEN notes below are historical. No production SQL, push or deployment. TASK-FREE-FUNNEL compatibility coding completed locally; remaining work is authorized staging/promotion review.

### 2026-11-26 — Free-session funnel: implemented locally; production NO-GO

Guest-first French quiz, private immutable server-scored attempts, verified email/Google result recovery, exact-date reservations and admin occurrence/reuse controls implemented in existing pages. Historical memberships, paid rights, profiles and acquisition sources preserved. Unverified Google email linking blocked.

Owner approved database/pending-migrations/202611250004_free_session_funnel.sql for local implementation/testing only. Applied/repeated with actual runner on disposable PostgreSQL; remains HELD, not promoted. No new dependencies/environment variables, production SQL, commit, push or deployment.

Validation: focused integration/security/readiness/browser run 70/70; final affected funnel rerun 11/11. Chrome public 320/375/390/430/768/1440px; admin 360/390/1440px. Mocked email/Google/Zoom and synthetic data only. Full final regression: 145 tests, 117 passed, 14 failed, 14 skipped.

BROKEN: remaining 13 live leaf failures plus parent trace to the existing free-session/multi-audience constraint conflict. Existing any_selected rows can block the free migration, or valid creation fails afterward. Do not waive security assertions or rewrite applied checksums. Next TASK-FREE-FUNNEL: approve ledger-aware compatibility repair, rehearse combined manifest, then separately authorized hosted provider validation. See FREE_SESSION_FUNNEL_IMPLEMENTATION.md.

### 2026-11-25 — Shared-course annual/monthly live access fixed locally

- User reported an active annual buyer cannot see lives on Info Progress when an older session names the monthly offer. Root cause: legacy live authorization required the exact primary offer, despite legitimate access to the same course through another offer.
- backend/utils/offerAccess.js now accepts an entitled linked offer for the same actively enrolled course, or an independent active timed course grant. Explicit audience restrictions, cancellation, grant start/expiry/revocation and unrelated-course denial remain enforced. Existing new multi-audience OR rules and free-campaign membership are unchanged. No payment, enrollment, schema or expiry write.
- Shared predicate already protects Dashboard, Calendar, join, replay and resource APIs. Added shared-course-live-access.test.js to npm test. Disposable API checks cover annual/monthly/legacy annual buyers, no duplicates, private resource links, no host URL, unrelated/anonymous access, spoofed userId, future/expired/revoked grants, restricted audiences, cancelled sessions, preserved snapshotted course access after offer edits, and extended-schema behavior.
- Validation: focused shared access + installment/browser + readiness probes 21/21; original shared security predicate assertion 1/1. Full regression 102 pass / same 20 known failures /14 skipped (136 total); existing NO-GO blockers remain as documented in INSTALLMENT_PRODUCTION_READINESS_REVIEW.md. No production account (including Linda) was queried or changed. No migration, new flag, push or deployment.

### 2026-11-25 — Final installment readiness audit: NO-GO

- Reviewed all 20 original failures: 13 live leaf cases + parent trace to genuine free-session/multi-audience CHECK conflict; four security fixtures are obsolete; Zoom exact-feature expectation + parent is obsolete. Candidate constraint in disposable DB makes unchanged live suite 17/17 pass; feature-field-only temporary test adjustment makes Zoom suite 15/15 pass.
- NEW CONFIRMED DEFECT: open campaign registration stores chosen class/branch, but /set-password uses only campaign target values, creating users with NULL class/branch. Reproduced through real HTTP/SQL with proof replay, concurrent activation and credential protections preserved.
- Added backend/tests/production-readiness.test.js (explicit audit command, not npm test). Both migration orders/all 23 approved+held files probed; existing OR data blocks free migration, empty OR tables let SQL pass but OR creation fails. Financial rows, schedules, grants/access, progress and balances unchanged across migrations/repeats/failures. Runner locking, checksum refusal, atomic failed-file rollback and destructive guard verified. New app remains gated by Docker &&; earlier successful migration files stay committed after later failure.
- Final focused + audit run 20/20; probes deliberately detect unresolved defects, not a GO. No application or SQL file changed during this review, no original security assertion weakened, no pending migration promoted, no production action. Full baseline failures remain unresolved. Pre-existing runtime DDL in admin-api/user-api means no blanket claim of migration-only schema management.
- Next: approve/implement compatibility and signup corrections, update obsolete fixtures while preserving assertions, rehearse on restored production backup, then authorized hosted checkout. Sequencing caveat: a repair after free migration cannot run if that migration fails first. See INSTALLMENT_PRODUCTION_READINESS_REVIEW.md for all failures, evidence, checklist, flags and rollback gates.

### 2026-11-25 — Custom installment amounts and buffered dates implemented locally

- Owner approved the final schema and behavior. Existing offer editor supports independent custom 2/3-payment amounts, exact sum/minimum checks, automatic/manual date mode and atomic combined metadata/payment-policy saves. Quotes snapshot actual amounts and dates; policy edits invalidate stale quotes. Existing confirmed schedules, access, progress, debt and NULL deadlines remain unchanged.
- Automatic dates spread payments over remaining annual coverage; final later deadline is at least one calendar month before inclusive cutoff. Late purchases require full payment with a fresh explicit quote. No suspension, automatic collection or debt cancellation. Monthly credit exclusion unchanged.
- Only new migration 202611250003_custom_installment_amounts.sql promoted for this task. Applied/repeated successfully on disposable PostgreSQL through the real runner; not production. Adds nullable JSONB custom plans + validator/CHECK and automatic/manual mode default automatic. See CUSTOM_INSTALLMENT_AMOUNTS_PLAN.md.
- Focused tests 16/16 passed, including 390px/1440px Chrome admin/student checkout. Full regression: 101 pass /20 fail /14 skip; untouched HEAD 4d0c7e1: 98 pass /same 20 fail /14 skip. Existing catalog browser copy failure also reproduced on HEAD. See CUSTOM_INSTALLMENT_VALIDATION.md for exact coverage, limitations and rollout/rollback.
- Next: review existing free-session/live/recording regression failures and run authorized hosted staging before production. No production changes, push or deployment. Do not use an older automatic-only checkout while custom plans are active; disable timed sales/upgrades first or use a compatible build.

### 2026-11-25 — Free-session migration fix after failed deploy (not redeployed)

- A deploy stopped at `202611250002_free_session_campaigns.sql` with SQLSTATE 42804 (type mismatch). The runner rolled the transaction back: production schema and data unchanged; the previous image must be redeployed. Cause: production column types differ from `schema_postgres.sql` (reproduced with text-typed `session_config.session_date`, `session_registrations.score` and text registration/user keys).
- Migration revised before its first successful application (no checksum issue): participant key columns copy the real `users.id` / `session_registrations.id` types; the backfill reads old values through `::text` (unreadable old date left empty); `joined_at` of backfilled rows = migration time. Admin answer lookups compare registration ids as text.
- `scripts/migrate.js` now logs the PostgreSQL message (table/column names, no row data) next to the SQLSTATE.
- Validation (disposable PostgreSQL 16, real runner): 7 schema variants (normal, text date, naive date, unreadable date, text score, text ids, all text) apply and keep the old quiz, registrations and result; old rows byte-identical; both orders with held 002/004; redeploy re-applies nothing; free-session suites 15/15 + 7/7 on normal, multi-audience and all-text variants. Production column types still unconfirmed — run the type query before redeploying.

### 2026-11-25 — Free-session campaigns (owner-approved; local only, uncommitted)

- Owner approved: several free-session links (`/session` default + `/session/<slug>`), each with its own quiz, class/branch, schedule and Zoom meeting, managed only from « Configuration de la Session ». Exception to the 2026-11-20 feature freeze, requested by the owner.
- Migration `database/migrations/202611250002_free_session_campaigns.sql` (auto-applied by the deploy runner; filename 202611250001 was already taken). Held `pending-migrations/202611200004` edited for compatibility (still held). See DATABASE_SCHEMA.md « Free-session campaigns ».
- Backend: `routes/session.js` (campaigns, member quiz, Zoom sync), `routes/pages.js`, `routes/live.js` (hidden from Séances, locked there, « Séance gratuite » label), `routes/admin-api.js` (badge data + `sourceFilter`), `utils/offerAccess.js` + `services/live-features.js` (participant access, startup detection), `services/email.js` (campaign link in confirmation e-mail), `server.js` (startup log). `/session/admin` (missing template) now redirects to the admin dashboard. Session dates now display in Africa/Tunis time.
- Frontend: `views/pages/session/index.ejs`, `public/js/session.js` (`?v=3`), `public/admin/pages/free-session.html` (rewritten), `public/admin/pages/students.html` + `public/admin/js/admin-dashboard.js` (badge, origin filter).
- Validation (local, disposable PostgreSQL 16, test stand-ins for npm packages, Zoom and e-mail faked): 15/15 end-to-end checks — runner applies all 19 migrations and keeps old /session data; new sign-up with e-mail verification, single-use token, server-side scoring, account class/branch and badge; logged-in student quiz without account changes and single attempt; participant-only visibility, 5-minute join rule, host link never exposed; repeated participation; filters; Séances list exclusion and lock; reschedule notifies participants only and reuses the popup; Zoom failure + retry; default/deactivation; pending registration switch; cancel; hidden answered questions. Course sessions unchanged in legacy and multi-audience modes. Browser screenshots at 390 and 1440 px, no page errors. The project's own `npm test` suite was NOT run (packages unavailable offline).
- Before deploy: run `npm test` locally, back up the database, then deploy; the runner applies 202611250002. Not deployed, not committed.

### 2026-11-24 — Edit finished Zoom replays and remove sessions locally

- Finished Zoom-linked sessions now expose the existing Modifier form (title, past date/time in Tunis, duration, description and course associations), matching manual historical replays. Multi-audience edits update link tables transactionally and retain NULL legacy fields; selected offers, invitations, occurrence bindings, recording imports, replay pointers and files remain unchanged. Upcoming/in-progress sessions cannot be edited through this replay form. Local presentation edits do not modify the original Zoom topic.
- Deleting a finished individual session soft-cancels it locally without requiring Zoom meeting deletion. Existing shared authorization excludes cancelled sessions from student calendar, replay/course listings and protected resources. R2 objects and Zoom cloud originals are preserved. Upcoming/live cancellation and explicit whole-series behavior retain existing Zoom checks.
- Validation: 88/88 focused tests passed with disposable PostgreSQL and mocked Zoom/R2, including metadata authorization, invalid inputs, course reassignment, preserved recording identity, idempotent local cancellation, recording reliability and student permissions. Chrome checks at 360, 390 and 1440px passed; an additional multi-course mobile selector check follows below. No migrations, production calls, push or deployment.

# CURRENT_STATE.md — Synta Academy


### Event-driven recovery and Corbeille revision — 2026-11-24

- recording.completed remains the primary automatic trigger. No Zoom polling, scheduled recording scan or automatic historical import was added. The periodic worker processes local import/deletion queues only; download metadata refresh is bounded by the existing six import attempts.
- Rechercher sur Zoom now searches on demand by selected Synta session, reuses known exact UUIDs, or calls Zoom past instances when unknown. Multiple occurrences require admin selection. No binding or import is committed by discovery alone. Missing webhooks before deployment are supported when Zoom still exposes that session's meeting history/recordings.
- Search responses show safe MP4 timestamps, duration, size, import status and deleted status. Importer queues selected missing segments through the existing fenced queue. Actualiser reads local APIs only. Requests are coalesced/cached briefly, UI prevents concurrent searches and Zoom Retry-After is honored. Réessayer still targets one failed import.
- Corbeille now soft-deletes, excludes segments from the normal list and prevents discovery/webhooks from restoring them. A separate held migration 202611240002_recording_trash_retention.sql follows 003 and 202611240001. It guarantees at least 48 hours before purge (including unfinished preexisting intents from migration time), stores restore metadata and append-only deletion events, and adds a database minimum-retention constraint. Restoring uses the same stored object, never republishes or re-downloads it. Purge attempts are bounded at six; failure keeps the object for admin intervention. Already physically purged files are not restorable.
- Added admin trash list/restore APIs, authorization checks, mocked discovery/instance/rate-limit tests, minimum-retention/duplicate/restore/purge tests and 360/390/1440 browser checks, including Actualiser causing no Zoom requests. Latest results: see ZOOM_RECORDING_IMPLEMENTATION.md. No production migration, deployment, live Zoom/R2 call or credential change.

### 2026-11-24 — Zoom recording reliability implementation (local only)

- Implemented the accepted audit fixes in the existing pipeline: persistent occurrence bindings, atomic intake, claim-token fencing/attempt-specific keys and wall-clock lease checks, continuous renewal, explicit review for EVERY new segment, durable deletion with backoff, completed-object reconciliation, safe DNS-pinned redirects, exact-UUID download refresh and selected historical recovery.
- Existing admin popup now shows accurate readiness/API errors, separates association from publication, and prevents mixed-occurrence selection. Preview, resources, manual MP4/external links, student OR authorization and existing replay pointers preserved. Structured logs omit secrets and media URLs. No new student pages or payment changes.
- New additive migration database/pending-migrations/202611240001_zoom_recording_reliability.sql remains HELD for owner review, depends on 003 only (plus baseline users/live_sessions). It adds occurrence/transfer/deletion ledgers and nullable import fencing/deletion columns. Tested only in disposable PostgreSQL; no production migration, promotion, push, deployment or credential changes.
- Final focused suite: 81 passed, zero failed/skipped; synthetic Chrome 360/390/1440. Full serial package test list: 115 total, 112 passed, three failures from the existing offer-card terms/monthlyTerms assertion and parent tests. Do not claim whole-suite green. Initial parallel full run hit local PostgreSQL recovery; serial rerun completed. Tests use mocked Zoom/R2, synthetic File/DataTransfer uploads; no live Zoom/R2 or native OS picker evidence.
- TASK-009 completed locally. Next: review held migration and ZOOM_RECORDING_IMPLEMENTATION.md, approve designated real Zoom/R2 staging validation, separately address unrelated offer-card assertion, then decide production rollout. Stop all OLD workers before activating fencing; disabling flag and compatible build are required for rollback. Retain legacy conflict rows and orphan-attempt objects for explicit investigation; never sweep storage.


### 2026-11-24 — Read-only Zoom import availability investigation

- Owner reported LIVE | Cours cloud recordings exist in Zoom but manager shows migration-unavailable. Traced exact UI: session-manager.js renders this when liveFeatures.recordings is false. sessions.html also silently retains false if GET /api/live/admin/features fails. Therefore screenshot is not live-database proof.
- Backend features response exposes liveFeatures.recordingsTable; startup detectLiveFeatures checks to_regclass('zoom_recording_imports'). Existing additive migration 202611200003_create_zoom_recording_imports.sql remains in pending-migrations, while Dockerfile and migration runner include only database/migrations. This explains the expected disabled state when the held migration has not been approved/applied. Migration003 references existing live_sessions; it does not directly require002 (which separately enables extra audience fields); 004 requires002. Do not promote unrelated pending migrations.
- Import requires detected table + ZOOM_RECORDING_IMPORT_ENABLED=true, configured ZOOM_WEBHOOK_SECRET_TOKEN and signed recording.completed delivery to /api/zoom/webhook, appropriate Zoom recording-read scope, and working private R2 credentials. Startup logs distinguish worker started, migration pending, and feature detection failure. Feature detection runs on startup, so restart is needed after activation. Existing Zoom meeting-creation credentials working does not establish webhook/import activation.
- Queue maps by stored zoom_meeting_id, not title; it deduplicates Zoom file IDs and worker processes queued segments. Existing cloud recordings are not proactively scanned: enabling later alone does not backfill older recordings. A valid recording.completed delivery/re-delivery or separately approved historical recovery is needed. Manual upload/link remains available.
- Read-only source/schema/deployment audit only; no live Coolify/Zoom/database access, credentials, imports, tests or production changes were executed. Next: authenticated production features response and sanitized startup logs, then owner approval of a specific migration/activation rollout before changing production. Do not infer successful live import from local code.


### 2026-11-23 — Compact mobile lesson quiz button

- Passer au quiz alone now uses a 50px pill radius and content-width mobile sizing (44px minimum touch height). Other lesson actions retain their sizing and behavior. Course script cache version v9.
- Actual course template checked in Chrome at 320/390/768/1440px: mobile button about 131px wide ×44px high, desktop about147px ×46px, radius50px, no horizontal overflow. Existing completion regression passed. No deployment.


### 2026-11-23 — Fix 90% lesson completion and stale progress

- Narrow fix in course-details.js only (plus its EJS cache version): native lesson timeupdate/pause now confirms completion at playhead >=90% of a positive finite duration; ended/manual completion remains. Existing SyntaAPI.markLessonComplete and backend authorization/database logic are reused unchanged. No player styles, controls, quiz behavior, resources, schema or unrelated business changes.
- Completion requests are coalesced per course/lesson and confirmed IDs suppress duplicate end/pause/timeupdate saves. Failed saves do not mark the UI complete; active-play retries are throttled to 10s and ended can retry immediately. Manual completion now uses the same confirmed-save/UI path.
- Confirmed completion patches the active sidebar AND detached overview DOM: green checkmark, chapter count/completed state and progress percentage/bar/count. This avoids replacing the player or losing its playback state. Course reload still uses authoritative server progress; percentages exclude quizzes.
- 37 targeted tests passed, zero failed/skipped: actual course browser threshold test at mobile/desktop, existing six-width real Video.js playback/quiz/resume test, course Markdown/layout and security suite. New regression verifies invalid durations/<90%, exact90%, repeated events/end duplicate protection, persisted reload, failed save/no false checkmark and end retry to 100%. Synthetic API storage is used by the new browser test; no live student data or production changes. The earlier unrelated full-suite offer-card assertion remains outside this fix; full suite not rerun.
- Files: public/js/course-details.js, views/pages/courses/details.ejs (v8), tests/lesson-completion.test.js, package test list and these docs. No migration/env change/deployment. Next: verify the affected student's course in staging after rollout approval; Drive provider embeds still lack reliable native timeupdate/ended events and retain manual completion.


### 2026-11-23 — Video.js 10.6.0 mobile-first replacement

- Replaced hand-maintained playback controls in public/js/learning-player.js with the pinned self-hosted @videojs/cdn 10.6.0 stock skin. Existing native video IDs/listeners, signed lesson/replay URLs, authentication, progress/completion, resume, quizzes, resources and course/sidebar layout are preserved. Drive/provider embeds remain unchanged. No frontend build system or npm runtime dependency added.
- Library owns play/pause, seek bar/time, ±10-second controls/double-tap gestures, tap-to-show/inactivity hiding, six rates (.75/1/1.25/1.5/1.75/2), captions when tracks exist and fullscreen fallback. Scoped brand CSS uses navy/orange/white and a subtle turquoise border. Small-screen skin overrides hide volume/cast/PiP and keep central controls large; tablet sizing is increased. Settings submenu is browser-tested. Retain the version pin when updating these skin selectors.
- Official @videojs/core orientation controller is vendored as orientation-support.js with only two predicate imports inlined. It locks landscape during supported library fullscreen/native presentation and unlocks on exit/removal, including late asynchronous lock responses. Unsupported/rejected lock APIs do not CSS-rotate the page. iOS native presentation state/events are recognized. Video.js disconnect lifecycle plus an observer clean up listeners. Library-load failure leaves native controls usable.
- Source assets: public/vendor/videojs/10.6.0 (625 production/attribution files, approximately 8.36 MB on disk; only imported modules are requested). Registry SHA512 checksums for CDN and core were verified; PROVENANCE.json records origins/adaptation and LICENSE is included. Development builds/maps omitted, shared module layout retained. utils/homepageDelivery.js caches only this pinned public vendor directory immutably. No private-media cache policy changed.
- Mounting uses state-preserving DOM moves where supported plus position/rate restoration around asynchronous attachment. Browser regression now uses a genuinely timed synthetic WebM with byte-range responses, verifying server lesson resume, existing position-save callback, actual media end → quiz, correct/wrong feedback, and paused next lesson at 320/375/390/430/768/1440px. Controlled native media tests separately verify library speed/caption controls, touch seeking, auto-hide, menu accessibility and replay resume.
- Validation: final combined affected suite passed 44 tests, zero failed/skipped (55.75s), using disposable PostgreSQL and Chrome. This includes the real timed-media/range/resume/progress fixture, 6-width mobile control suite, explicit fullscreen/iOS simulations, vendor import/caching and orientation-race tests, security, homepage, course Markdown, lesson preview, session manager and admin catalog tests. Earlier unrelated full-suite offer-badge assertion remains unresolved; do not call the entire project regression green.
- Important verification limit: this machine's headless Chrome rejects native fullscreen for both a plain element and the library with TypeError: not granted. Standard fullscreen entry/exit, supported/rejected/missing orientation APIs, and iOS native-presentation fallback were tested with explicit browser stubs; these are NOT physical-device rotation evidence. No live R2/Drive/Zoom playback, production access or deployment occurred. No schema/env/migration required. Existing 90%-watch threshold remains unimplemented.
- Next: staging on real Android Chrome and iPhone Safari: fullscreen entry/button exit/back, Android landscape request/rejection and orientation release, iOS native controls, app return, long signed-URL recovery, caption CORS, resume and quiz-at-end from fullscreen. Captions require actual provided tracks; this adds no caption-generation/upload workflow. Roll back by restoring the previous learning-player.js/CSS and the matching Courses/Calendar asset references; no database rollback required.


### 2026-11-23 — Educational video controls and smoother lesson quizzes

- Added shared learning-player.js/CSS for native uploaded lessons and course/calendar replays: central Play, orange seek range, ±10 seconds, playback speeds, mute/volume, fullscreen, keyboard-accessible labeled controls and graceful autoplay rejection. Existing page layout retained. Direct click-to-watch attempts autoplay; next lessons after completion/quiz wait paused. Lesson position uses the existing server save path; replay position is stored per profile/session/part on the device, without storing signed URLs.
- Lessons with a following quiz show Passer au quiz, and actual video ended opens that quiz over the current lesson once. No-quiz lessons show Leçon suivante. Quiz correct answers advance/results after 1.2s feedback (manual Continue still available); incorrect corrections wait for Continue. Advance timeout is cancelled on close, manual progression and results. Tracking remains one call per submitted answer.
- Drive replays and Drive lesson URLs retain provider iframe controls and manual quiz navigation; custom controls/ended detection cannot be applied reliably across provider origins. Existing signed URL retry, resources and access APIs retained; no Gemini calls or schema changes.
- Removed completion-on-first-playing for the native inline lesson path; end/manual completion remains. The prior 90%-watched requirement (P1-2) is still not implemented; do not claim watch-time verification.
- 39 affected regression tests passed, zero failed/skipped, with disposable PostgreSQL and Chrome at 1440/390/360px. New browser test generates synthetic WebM, performs trusted keyboard playback through actual media end, checks automatic quiz/correct-answer progression, retained wrong-answer feedback, single tracking calls, paused next lesson, closing during feedback, speed/resume/seek/autoplay fallback, uploaded replay enhancement and unchanged Drive embed selection. Student lesson-preview/API security, course layout and admin session/catalog tests also passed. Mobile capture inspected. No live Drive/Zoom/R2 playback or physical-phone validation; existing unrelated offer-badge full-suite assertion remains unresolved. No deployment.
- Next: staging playback across physical iOS/Android, actual R2/Drive media and fullscreen; no migration/feature flag required for these controls.


### 2026-11-22 — Course copy form and offer audience badges

- Course rows now have a Dupliquer le cours action beside edit. It opens the existing form with copied metadata/image/offer selections, a blank ID, title suffix — Copie and publication off. Nothing is saved until confirmation. UI explicitly states chapters are not copied; the existing chapter-reuse workflow remains available after saving. Source course and shared media are untouched.
- Linked-offer picker retains price/status and adds separate class/branch badges, including unrestricted labels. Existing picker search now naturally matches these labels. Admin filter offer options include audience labels, and Offers replaces free-text Recherche with an existing-offer selector as requested. Shared script version bumped.
- 35 targeted tests passed with no failures/skips: security plus actual admin Chrome at 1440/390/360px, same-name Arabic offers, audience badges, existing-offer selection, draft-copy payload/offer links and original preservation. Backend save endpoint is reused unchanged; browser save uses synthetic API storage, not live data. No migration/deployment. Prior unrelated full-suite badge assertion remains unresolved.
- Next: staging review; attach/reuse chapters in the copied course as desired. This is a settings copy, not a deep content clone.


### 2026-11-22 — Admin course and offer organization filters

- Existing Courses and Offers pages now share an accessible responsive filter bar: class, branch, search and status; Courses preserves category/publication filters and adds an audience-filtered Offer selector with Sans offre associée. Visible/total counts and reset are provided. SessionStorage remembers each page's choices across navigation/reloads in the same tab.
- Course audience derives from existing offers_ids and offer targeting. Class and branch must match the same linked offer; unrestricted targets match all. Unlinked courses remain visible under audience filters and are labeled Tous les niveaux · Sans offre associée. Shared courses appear once. All offers, including inactive ones, remain available under the default filters. No student authorization, API, schema or financial changes.
- Shared assets: public/admin/js/catalog-filters.js and css/catalog-filters.css. Existing search/category/status controls are moved into the unified bar without removing their behavior. Offer activation reapplies current filters; filtered-course edit targets retain correct IDs.
- 36 targeted tests passed, zero failed/skipped. Actual Chrome at 1440/390/360px covers same-offer targeting, shared/general courses, independent remembered page filters, reset, empty state, search, publication/status filtering, inactive offer activation, correct course editor, hostile HTML-like labels and viewport overflow. No deployment. Prior unrelated full-suite offer-card assertion remains documented; full suite not rerun for this admin-only change.
- Next: review using real admin data in staging; no migration or feature flag needed.


### 2026-11-22 — Correct thumbnail first-load regression

- Supersedes the buffered-image proxy below: it added a full backend R2 download before sending image bytes. Restored direct R2 loading with a signed image-only response cache override; redirect and bytes cache privately for 23 hours, signed thumbnail lifetime 24 hours. No backend image download. Authentication/folder restrictions remain.
- Longer signing is explicitly restricted to validated Courses-th raster images. Video, receipt and document limits remain unchanged; no public bucket, cookies, schema changes or deployment. External providers still control external-image caching.
- 35 security/course layout tests passed, zero failed/skipped, including Chrome 1440px/390px repeat navigation, one signer call and one image fetch, signing failure, unauthorized access and rejection of longer protected-media signatures. Synthetic R2 only: live latency is unmeasured, so production speed is not claimed verified. Earlier unrelated offer-badge suite failure remains unresolved.
- Next: staging measurement against actual R2 thumbnails before deployment.


### 2026-11-22 — Cache course image bytes at stable URLs

- Authenticated Courses-th image delivery now returns image bytes at the existing stable URL, with private 24-hour browser caching, ETag revalidation and nosniff. Removed expiring signed redirects from this route. No cookies store images; no changes to private video/document delivery or schema.
- Admin uploads already generate UUID keys, so image replacements use a fresh URL. External third-party image URLs retain their provider caching behavior. Browser cache may be cleared/evicted; no promise of offline or instant first loads.
- 34 targeted security/course-Markdown tests passed, zero failed/skipped, including actual Chrome 1440px to 390px navigation displaying the same image with exactly one R2 read, unauthorized/wrong-folder rejection, conditional 304 and noncached storage failures. Synthetic storage only; live R2 not exercised. Previous unrelated offer-badge full-suite failure remains documented. No deployment.
- Next: staging verification with actual course thumbnails; no migration needed.


### 2026-11-22 — Inactivity window revised to 14 days

- Owner revised the previous 48-hour policy to 14 days. Normal refresh tokens/cookies and startup diagnostics now use 14 days; 30-day absolute cap, logout/revocation, and one-hour nonrenewable admin login-as sessions remain unchanged. Existing refresh cookies retain their original expiry until successfully renewed.
- Targeted authentication suite rerun: 35 passed, zero failed/skipped, including disposable PostgreSQL and Chrome checks. Previous unrelated full-suite offer-badge assertion failure remains unresolved; full suite not rerun for this constant-only revision.
- No new migration. Existing pending refresh-token migration still requires approval before production activation. No deployment or production changes. Next: TASK-003 migration rollout approval and staging verification.


### 2026-11-22 — Session renewal and stale countdown fix

- Normal refresh sessions now use a 48-hour inactivity window advanced on renewal, retaining one-hour access JWTs and the 30-day absolute cap. Admin login-as links remain deliberately nonrenewable one-hour test sessions. Logout/revocation preserved.
- Fixed a stale Turbo expiry countdown surviving navigation into a renewable session. Guard asset version bumped. Added read-only startup diagnostics for missing refresh_tokens storage; no runtime schema changes.
- Focused suite: 35 passed, zero skipped, including real HTTP/disposable PostgreSQL rotation, concurrency, revocation, expiry, migration prerequisites and Chrome countdown/401 checks. Full suite: 91 tests, 88 passed, 3 failed (one unrelated offer-browser assertion plus two parent tests: old annual/monthly badge wording at 320px). No skipped tests. Full regression is not green.
- Existing pending migration database/pending-migrations/202611200001_create_refresh_tokens.sql applied only in disposable test databases. Production state unverified; approval still required before promoting/applying migration or deploying. Missing storage leaves normal logins at one hour. Fresh normal sign-in is needed after activation. Next: approve/verify renewal migration rollout and separately reconcile stale offer-badge browser assertions.


### 2026-11-22 — Orange annual offer badge

- Annual badge now matches the monthly badge structure using orange border/tint, school-year title and the configured cutoff as an inclusive Tunis date. If no valid cutoff is supplied, shows Accès pour l’année scolaire. Prices, actions, images and monthly styles unchanged; offer asset versions bumped.
- Actual EJS/browser checked at 1440/390px with synthetic offers, including an ISO cutoff crossing midnight into the next Tunis date. No browser errors; no deployment.

### 2026-11-22 — Single monthly offer badge

- Badge-only monthly card refinement: combined Abonnement mensuel and 1 mois d’accès · renouvellement manuel into one cyan/blue-tinted badge beneath the image; removed the duplicate monthly notice below the price. Other card content/actions and annual badges unchanged. Offer CSS/JS asset versions bumped.
- Actual EJS template checked with synthetic offers at 1440/390px: exactly one monthly badge, expected blue border, price/renewal action and annual label preserved; no browser errors. No deployment.

### 2026-11-22 — Local video compression removed at owner request

- Removed the local watcher, compressor/progress scripts, launcher, test, docs, logs/state, temporary output and portable FFmpeg/Node tools. Original video remains in Replays Zoom; its SHA256 was verified unchanged. That media folder stays Git/Docker-ignored to avoid uploading private recordings. No compression processes or startup services remain. Full remaining regression suite: 88 passed, 0 failed/skipped. No R2 or production changes.
- Unrelated pending historical replay editing remains: Détails → Modifier edits title, Tunis date/time, duration, associated course and description for imported non-Zoom replays, preserving media/resources. The protected details PATCH endpoint rejects unauthorized users, future dates and Zoom changes; browser/API tests were executed before the local compression removal. No migration or deployment.

### 2026-11-22 — Single dashboard replay

- Replays disponibles now shows only the latest session by scheduled date (API already orders descending). Course replay lists and access checks unchanged. Dashboard asset version bumped. Verified six-item, empty and error results with the actual render function; no deployment.

### 2026-11-22 — Historical replay discovery for locked course viewers

- Reproduced the screenshot state: a viewer without course enrollment sees preview lessons and locked paid lessons, but the old configureCourseTabs logic hid Replays entirely. This is a local reproduction; no production student enrollment or media records were inspected/changed.
- Course detail API now exposes only id/title/original date/duration of course-wide completed historical replays, after existing published-course/targeting checks. No video, signed URLs or resource keys are returned in previews. Sessions with offer/audience/invitation restrictions are excluded. One additional parameterized query; no migration.
- Course UI lists those entries as locked under their original month and links to offers; enrolled playback still uses the unchanged protected live API. Empty replay tabs remain hidden. Updated asset version.
- Tests verify full page load for an unenrolled viewer at 360/390/1440px, October grouping, locked CTA and no playable URL; PostgreSQL checks metadata allowlist and restricted-session exclusion. Full regression: 88 passed, 0 failed/skipped. No push/deploy or production modifications. If the actual student already owns active access, verify their enrollment separately; this change does not grant access.

### 2026-11-22 — Historical replay entry

- Existing Live Sessions page has Ajouter un replay: responsive native dialog with title, original Tunis date/time, duration, one associated course, external Drive/HTTP(S) link or video upload, and optional teaching files. Form body scrolls while save remains visible. Existing source files and Zoom import pipeline are untouched.
- Administrator-only POST /api/live/replays saves a completed legacy-policy course session without Zoom. Existing fields only; no migration. Past completed dates and safe external schemes are validated. Client UUID retry identity avoids duplicate session creation. Uploads reuse existing video/resource APIs; successful per-file work is skipped when retrying in the same popup. Closing a failed upload leaves the saved session available in the manager for completion.
- Fixed manager Details fallback for primary-course legacy sessions when multi-audience association arrays are empty. Course permissions and October date preservation tested on disposable PostgreSQL. Full regression: 88 passed, 0 failed/skipped. Final browser rerun passed at 1440/390/360px with save button visible. Actual Zoom/R2 media delivery was mocked, not live-tested. A non-fatal local config/db connection-probe timeout appeared in full-suite logs; the disposable database-backed cases all passed.
- New asset: backend/public/admin/js/historical-replay.js; include it in any reviewed commit. No production changes, push or deployment.

### 2026-11-22 — Simple lesson free/paid switch

- Added an accessible Gratuit/Payant switch beside each lesson in the existing admin chapter manager. Uses the existing administrator-only PATCH lessons endpoint and is_preview field; no schema, access rules or existing preview values changed. Saves immediately, disables while saving and rolls back the control on failure.
- Local browser test passed at 1440/390/360px for both directions and failed saves. Tests/lesson-preview.test.js added to normal test command. No deployment; administrators choose the first lesson manually, other lessons are not automatically changed.

### 2026-11-21 — Plain course-card previews and compact live-session actions

- Course cards use a normalized plain-text Markdown preview via textContent, with three-line CSS clamping and a reserved three-line area even for short/empty descriptions. Catalog grid rows have equal heights. Full sanitized Markdown rendering on course details and stored descriptions remain unchanged. Asset query versions updated.
- Admin session cards now show accessible gear, green host-video and red trash icons (40px targets). Trash is available for completed sessions and reuses the existing protected cancellation API; confirmation explains removal of the session/replay/resources from platform access while preserving original Drive/R2 files. No physical files were deleted; no backend/schema changes.
- Regression coverage includes escaped Markdown, whitespace, plain text, XSS probes, equal short/long/empty card heights and clamping at 360/390/1440px; completed-session removal from its card without opening the manager. Full regression: 86 passed, 0 failed/skipped on disposable PostgreSQL and Chrome. Mobile preview screenshot inspected. No push/deploy/production changes.

### 2026-11-21 — Safe course description Markdown

- Admin description remains the original plain-text textarea/storage, with a short formatting hint. Student course cards now display formatted previews (220 visible characters plus ellipsis, four-line clamp); course details display the complete description.
- Shared course-markdown.js supports bold, italic, paragraphs, unordered/ordered lists. Raw HTML is rendered as text; generated DOM is sanitized through an element allowlist with no attributes, links or images. No dependencies, database changes or description rewrites.
- Added course-markdown.css and tests/course-markdown.test.js; included the test in the package test command. Browser checks use actual EJS course templates and synthetic content at 360/390/1440px, including Arabic/French, plain text, long descriptions and HTML/script/unsafe-link probes. Full regression: 86 passed, 0 failed/skipped, including disposable PostgreSQL and Chrome. Screenshots visually inspected. No deployment.

### 2026-11-21 — Final session manager integration verification

- Full regression: 85 passed, 0 failed/skipped with disposable PostgreSQL and Chrome. Affected suite rerun after additional assertions: 12 passed. Manager Details tested against actual multi-offer/course/invitation API responses on desktop/mobile. Real browser file-chooser events uploaded synthetic Python and MP4 fixtures to localhost storage; actual R2/video decoding was not tested.
- Fixed confirmed recording deletion/reference race and failed-storage discard behavior in live.js. Deletion locks/checks references; manual attachment locks and rejects discarded keys. Retained discarded object keys act as tombstones. Tests cover shared references, current/published replay protection, storage failure and concurrent attach/delete. No new schema migration.
- Normal package test command now includes both new integration suites. New fixture is tests/fixtures/session-manager-fixture.js. Include all untracked assets/helpers/tests and pending migration 004 in the future reviewed commit.
- Production verdict BLOCKED pending hosted Zoom/private R2/production-image smoke evidence and separate production approval. Exact steps, dependencies and distributed deletion limitation: SESSION_MANAGER_INTEGRATION_REPORT.md. No push/deploy/production changes performed.

### 2026-11-21 — Admin session management dialog

- Session cards now open Gérer la séance, with responsive Replays/Ressources/Détails tabs. Native dialog provides focus containment and Escape close, restores focus to the card and contains scrolling. Cards retain host/cancellation actions and no longer expand segment/file lists inline. Unassigned recording review remains available.
- Reuses the existing recording list/publish/retry/delete, manual replay upload/link, and resource upload/delete handlers. Added current replay source, private signed previews/downloads on the existing admin sessions API, segment timestamps/durations, published part labels, search and explicit load failures. Manual and segment replacements require confirmation.
- Confirmed and fixed a playback defect: old published Zoom segments could remain attached after replacing the base replay manually. Segment attachment now requires the published source to match the session replay. The Zoom import worker and its schema were preserved.
- 84 tests passed, 0 failed/skipped, including disposable PostgreSQL, backend authorization and responsive browser cases at 360/390/1440px. Manual upload tests use browser File APIs with synthetic PUT storage; no real Zoom/R2 traffic or native file chooser was tested. Screenshots were visually inspected. Hosted playback/upload checks remain pending.
- New files are public/admin/css/session-manager.css, public/admin/js/session-manager.js and tests/session-manager.test.js. No new migrations. No push, deployment or production changes. Continue with owner-approved hosted staging verification when requested.

### 2026-11-21 — OR session audiences implemented and locally validated

- Searchable Offers/Courses selectors and invited-student chips in the existing admin session dialog. At least one offer or course is mandatory. Backend OR authorization covers Dashboard, Calendar, join, replay and session files. One session appears once even when several selections match.
- Existing sessions retain the legacy policy. New OR sessions support offer-only and independent-course audiences. Session invitations do not create enrollments; a real paid-lesson API request for an invited student returned 403 in regression testing.
- Pending migrations 002, 003 and 004 were run only on disposable local PostgreSQL 17.6. 004 requires 002; 003 is independent recording import support. SQL remains under pending-migrations, outside the deployment image's migration directory. Creation defaults off through LIVE_MULTI_AUDIENCE_ENABLED.
- All 82 automated tests passed with 0 skipped, including PostgreSQL, API and headless Chrome checks at 1440px and 390px. Zoom/R2 services were synthetic doubles; live external meeting/media delivery is not validated. Node 24 was used for the local run.
- Fixed nullable session descriptions breaking calendar details, and updated stale browser test selectors that depended on removed offer image alt text. Shared media helper supports course and Calendar replay views.
- Next step is hosted staging smoke testing with a test Zoom meeting and private test R2 files after owner approval. No push, deploy, production migration or production data change performed. Detailed rollout and rollback are in LIVE_SESSION_MULTI_AUDIENCE_PLAN.md.

### 2026-11-20 — Multiple live-session audiences proposal

- Owner confirmed OR access through any selected active offer, selected active course enrollment or individual invitation, requiring at least one course or offer. Prepared `LIVE_SESSION_MULTI_AUDIENCE_PLAN.md` and held migration `202611200004_live_session_multi_audience.sql` for approval. No migration executed. Application implementation and disposable PostgreSQL validation are pending migration review.

### 2026-11-20 — Embedded replay sizing

- Replay iframes explicitly fill their 16:9 frame and override the shared iframe min-height of 100vh, which cropped Drive video on desktop and phones. Drive embeds declare media/fullscreen permissions.

### 2026-11-20 — Desktop student timetable

- Wide screens (1200px+) show a seven-day time grid, sticky day headings, and separate lanes for overlapping sessions. The grid opens near the week's earliest session. Tablets retain the readable week agenda and phones retain the selected-day view.
- Checked on a disposable local preview using synthetic sessions at 1440px and 390px. Session details, overlapping sessions and next-week navigation were exercised. Live authenticated session joining still needs staging verification.

- Homepage orange elements use white text across registration, free trial, enrollment, CTA buttons and course badges.

- Removed the standalone Contact page and student sidebar entry. Existing contact URLs redirect to the landing footer’s contact section, and public contact links point to that section.

- Removed the student sidebar’s Mon profil link on desktop and mobile. Profile access is available through the top header dropdown.

### 2026-11-20 — Mon Portefeuille UX pass (uncommitted; payment logic untouched)

- **What was wrong:** the transaction table was 584px wide on phones and was cut off at the Statut column on desktop. The add button sat at the bottom of the table, past the rows. Achats d’offres was a bullet list of run-on text, and its "Réessayer" button was about 19px tall. Several popup and toast styles were inline.
- **Now:**
  - Layout: one column below 1200px, with the accounts in a two-column grid from 600px. From 1200px the accounts sit beside the content. The D17 card puts the QR code beside its details.
  - Transactions: a table when the history panel is at least 520px wide (1440px and 1920px desktops). Cards below that (phones, 1024px screens, and narrow side-by-side layouts). This uses a container query, so it adapts to the real panel width.
  - The add button is in the history header, with the same label and action.
  - Achats d’offres: one card per purchase, with a status badge (green, amber or red), the same details, the same tranche list, and the same pay button, which is now 44px tall.
  - The deposit popup and toasts use CSS classes. Escape closes the popup and focus returns to the button. An invalid amount now shows an inline error instead of an alert. On phones the popup is a bottom sheet.
  - Colours match the Cours pages (orange and navy). The payment method tiles no longer look clickable, because they are not.
- **Unchanged, on purpose:** the deposit request (`POST /api/user/transactions`: amount, `type: deposit`, `status: pending`, the payment method, the description, the optional receipt), the installment payment request, the confirm dialog, the reload after payment, and every displayed number, label and bank detail.
- **Verified** on the local mock with synthetic data. The mock records the deposit POST and stores nothing:
  - Sizes from 320×568 to 1920×1080, active and new-student scenarios: no page-level sideways scroll, and every button and link is at least 40px.
  - Interaction checks pass: card vs table switching, the popup open/close paths, the inline error, the exact deposit payload, the toast, the empty states and the phone bottom sheet.
  - Unit tests: 51 passed, 3 skipped.
- **Not run:** the database-backed browser test in `tests/timed-offers.test.js` (it covers the installment payment from this page). It needs a disposable PostgreSQL, which isn't installed on this machine. Run it before merging.
- **Next:** a real-phone check of the wallet. Then the next nav item (Offres), if the owner asks. Deployment is still paused.

### 2026-11-20 — Cours pages UX pass: course list, course details, lesson and replay players, quiz popup (uncommitted)

- **Course list** (`views/pages/courses/index.ejs`, `public/js/courses.js`, `public/css/courses.css`, all rewritten):
  - The banner text no longer overlaps the mascot on phones.
  - Phones show compact horizontal cards; tablets and desktops show a grid.
  - Cards are grouped into "Mes cours" and "Découvrir d’autres cours", with progress and a "Continuer", "Commencer" or "Découvrir le cours" call to action.
  - When there is no thumbnail, cards show the course initial instead of an external placeholder image.
  - Loading skeletons, and styled no-results and error states.
  - Purchase and enrolment functions are unchanged.
- **Course details** (`views/pages/courses/details.ejs`): the ~720-line inline `<style>` is gone. The page now loads the new `public/css/course-details.css`, and every element ID is kept.
  - Phones and tablets show one column. At 1200px and wider, the course card and files sit in a sticky side column. The JS breakpoint `COURSE_WIDE_LAYOUT` must match the CSS.
  - The category shows a readable label ("Bac Informatique") instead of the slug.
  - Chapters are numbered, with lesson and mini-défi counts and per-chapter progress. Rows use a chevron and are keyboard accessible (`aria-expanded`; lesson rows respond to Enter and Space). The first unfinished chapter opens by default.
- **Lesson player** (`public/js/course-details.js`):
  - Layout: chapter label, video, then a details card with the title and a green "Terminer & suivante" button, the description, and the lesson files.
  - The chapter list in the player highlights the current lesson (`.is-current`, matched by `data-lesson-id` instead of the onclick text) and opens only its chapter.
- **Replay player:** same layout. Fixed a bug where the replay title box was stretched to 288px tall.
- **Quiz popup:** the owner's timer line is kept, flush at the top edge.
  - New top bar: "Mini-défi" label, quiz title, an m:ss countdown, and the close button (it no longer overlaps the header).
  - The countdown and the timer line turn red in the last 15 seconds.
  - Below the top bar: step segments with "Question x/3", then A/B/C/D answer badges.
  - After checking, the right answer is marked green and a wrong pick red.
  - The button sits in a fixed footer, and results show a score ring.
  - On phones the popup is a bottom sheet.
  - Scoring, tracking and timing logic are unchanged.
- **Shared fix in `public/css/user.css`:** removed a phone-only rule that forced every `<section>` to `calc(100vh - 70px)` with its own scroll. It made lesson resources 954px tall and also affected inner sections of other pages such as Mon Portefeuille.
- **Verified** on the local mock with synthetic data, no real accounts:
  - Screenshots of the list, overview, replays tab, lesson, replay and quiz at 7 sizes from 360×740 to 1920×1080: no overflow and no JS errors.
  - Interaction checks pass at 390 and 1440px: tabs, chapter toggle, Enter opens a lesson, next item, replay parts, the full quiz flow, countdown, Escape and the close button.
  - Unit tests: 51 passed, 3 skipped.
- **Next:** a real-phone check of the Cours pages. Then Mon Portefeuille, the next item in the nav, if the owner asks. Deployment is still paused.

### 2026-11-20 — Calendar responsive UX pass (uncommitted)

- **What was wrong:** on phones the week controls stacked into three full-width buttons, so the days started below the fold, and Mardi and Mercredi were both labelled "M". From 900 to 1200px the week wrapped into a 4 + 3 grid of tall empty columns. On a normal desktop the seven columns were too narrow, so session titles broke into one word per line.
- **Now:**
  - Phones: one header, chevron week controls, a seven-day strip labelled Lu Ma Me Je Ve Sa Di, then the selected day's sessions.
  - 700px and wider, including 1024px and old 4:3 or 1:1 screens: the whole week as rows, with the full session title on one line.
- **Bugs fixed in `public/js/calendar.js`:** a date opened from a link now wins over "today" (the details used to show today anyway), and changing weeks keeps the same weekday selected. Escape now closes the session details. Past sessions still show "Séance terminée" with Rejoindre disabled.
- **Kept:** every session, the countdown, Rejoindre, "Ajouter à calendrier", and the empty-week message.
- **Verified** on a local mock with synthetic data, no real accounts: week changes, day selection, past and upcoming session details, and empty week. No horizontal overflow and no tiny tap targets from 320×568 to 1920×1080.
- **Next:** the same UX pass on Cours, the next item in the nav, if the owner asks. Deployment is still paused.

### 2026-11-20 — Dashboard responsive UX pass (uncommitted)

- **Root cause of the messy mobile dashboard:** the dashboard container was a flex item with `margin: 0 auto`, so it sized itself to the chapter stepper's content width (~815px). Every phone and tablet rendered an 815px page cut off at the right. Fixed with `width: 100%` and `minmax(0, 1fr)` grid tracks.
- **Layout (`public/css/dashboard.css`, rewritten; `views/pages/dashboard/index.ejs`, same content and IDs):**
  - Phones: one column ordered greeting → stats → continue → next session → path → replays → quick links.
  - 700–1339px (tablets, 1024px, and old 4:3 or 1:1 screens such as 1280×1024): balanced two-column grid.
  - ≥1340px: independent main and side columns (`.dash-col` wrappers), so tall cards no longer leave empty gaps.
- **Other fixes:**
  - Tap targets are at least 40–48px.
  - Calendar quick link no longer wraps.
  - Replays use light outline buttons instead of heavy orange ones.
  - Cards no longer lift on hover.
  - The chapter stepper scrolls horizontally and auto-centers on the current chapter.
  - Empty and error states are styled.
  - Focus-visible and reduced-motion styles added.
- **Shared shell (`public/css/user.css`):**
  - `body` uses `100dvh`.
  - On phones `.main-section` stretches instead of using `calc(100vh - 70px)`. The phone header is 60px, so pages previously ended 10px short, and the mobile browser toolbar hid content.
  - Code Pratique (`views/pages/code/index.ejs`) had the same hard-coded 70px. `.cp-page` and the phone `.code-pratique-main` now fill their container.
- **Verified (local mock server with synthetic data; no real accounts):**
  - Dashboard at 11 sizes from 320×568 to 1920×1080, active and new-student scenarios: no horizontal overflow, no tap targets under 32px, no JS errors.
  - Dashboard, calendar, courses and Code Pratique scroll areas end exactly at the screen bottom at 360, 390, 768 and 1440px.
  - Unit tests: 51 passed, 3 skipped (no PostgreSQL).
- **Next:** a real-phone check (iOS Safari and Android Chrome), then the same UX pass on other student pages if the owner asks. The deployment track is still paused, waiting for the owner's backup verification.

### 2026-11-20 — Live sessions verified + automatic Zoom → R2 replays (uncommitted; owner-approved plan)

- **Verification of the existing feature:** admin scheduling, cancellation and host launch were unchanged and working. Every student endpoint shares one access rule (`liveSessionAccess`), and no host link reached students.
  - Gaps found: no multi-offer support (now added); the join window was enforced only in the browser (now enforced on the server); there is no "edit session" endpoint (still true).
  - BUG-010 (status never becomes `live`/`completed`) remains.
- **Implemented (owner decisions 2026-11-20, see BR-17 and BR-19):**
  - Additional offers and individual grants per session.
  - Server join check `GET /api/live/:id/join`. Student APIs return `join_url`, never `zoom_join_url`. `/api/events` `zoomLink` is now this internal path.
  - Zoom webhook → durable queue → streamed R2 multipart import → automatic publish for a single segment; review for several segments, an existing replay, or an unmatched or ambiguous session.
  - Admin recording status, publish selection, assignment of unassigned recordings, « Réessayer », and deleting unwanted segments from R2, all in `admin/pages/sessions.html`.
  - « Partie N » replay parts and automatic recovery from expired links in `course-details.js`.
- **New files:**
  - `routes/zoom-webhook.js`
  - `services/live-features.js`, `services/zoom-recordings.js`, `services/recording-worker.js`
  - `tests/zoom-recordings.test.js`
  - `database/pending-migrations/202611200002_extend_live_session_access.sql` and `202611200003_create_zoom_recording_imports.sql`
- **Changed files:**
  - `server.js`, `routes/live.js`, `routes/user-api.js`
  - `utils/offerAccess.js`, `utils/r2Utils.js`, `utils/zoomClient.js`
  - `public/js/calendar.js`, `public/js/course-details.js`, `public/admin/pages/sessions.html`
  - `tests/security.test.js`, `package.json` (test script), `.env.example` (names only)
- **HELD — not in production:** both migrations sit in `database/pending-migrations/`, which the Docker runner does not read.
  - Without them, behavior is exactly as before: the new admin fields return 409, the admin features report off, and the webhook returns 503.
  - Also required: `ZOOM_WEBHOOK_SECRET_TOKEN`, `ZOOM_RECORDING_IMPORT_ENABLED=true`, the Zoom app scope `cloud_recording:read:list_recording_files:admin` (or `recording:read:admin`), and an event subscription for `recording.completed` → `https://<domain>/api/zoom/webhook`.
  - Recommended: an R2 lifecycle rule that aborts incomplete multipart uploads after 1 day.
- **Verified (fake Zoom and fake R2 only; disposable PostgreSQL 17.6, deleted afterwards; no real credentials or student data):**
  - 71/71 unit and database tests.
  - 20/20 API end-to-end checks: access matrix, join check, webhook signature and deduplication, import and publish, Range requests, review/publish/delete, R2 outage retry, missing-file retry, admin-only actions, leak scan.
  - 19/19 browser checks at 360, 390 and 1440 px: calendar join, dashboard, replay playback and seek, parts, a student without a purchase, the admin page, expired-link recovery.
  - Restart recovery: a stale import is reclaimed and its orphaned multipart upload aborted.
  - The pre-migration fallback: webhook 503, site normal.
  - Real fullscreen could not be exercised: headless Chrome refuses fullscreen even on a bare page. The test only confirms that native controls allow it.
- **Caveats:**
  - The worker runs inside the web process. One server instance is assumed, but leases make several instances safe.
  - Matching picks the occurrence whose `scheduled_at` is closest, within ±60 minutes of the session window.
  - Cancelled sessions are excluded from matching.
- **Next:** owner approval for the held migrations and the env/Zoom configuration, then one controlled real test (see the final report of this session). After that, BUG-010 or an "edit session" endpoint if requested.

### 2026-11-20 — LAUNCH PRIORITY: feature freeze (owner instruction)

- **Goal:** start teaching real Tunisian lycée students as soon as possible. No new feature batches. Batch 3 (resume lesson, 90% completion) is paused, not cancelled.
- **Launch scope only:**
  - Existing registration for lycée students.
  - Admin offers containing several courses.
  - Courses organized as chapters, lessons, video replays and quizzes.
  - Admin-scheduled Zoom sessions for eligible students, shown automatically on the student Dashboard and Calendar.
  - Students reach their purchased courses and materials.
  - A clean mobile and desktop experience, with Admin and Student data in sync.
- **Out of scope now (documented, not developed):**
  - University students and new audience types.
  - WhatsApp integration.
  - XP, badges and ranks.
  - Major redesigns.
  - Code Pratique Web mode.
- **Launch-blocker checklist and smallest fix set:** see the final report of this session, summarized here.
  - **Verification blockers (no code):**
    - Read `schema_migrations` on production (read-only) and back up the database before any deploy.
    - Confirm that active offers have `fixed_price` and linked courses.
    - Run one end-to-end smoke test on a disposable PostgreSQL or staging database with synthetic accounts: admin offer with 2 courses → deposit → purchase → course, video and quiz → targeted Zoom session on the dashboard and calendar, hidden for an ineligible student.
    - Do a quick pass on a real iPhone and Android phone, including Google sign-in.
    - Confirm the receipts R2 bucket is not public.
    - Confirm the Zoom and Resend variable names are set in production.
  - **Smallest code fixes — owner-approved and DONE 2026-11-20 (uncommitted):**
    - WAL-01: `public/js/paiement.js` shows only the `transactions` ledger, so purchases no longer appear twice. Purchases with no `payment_method` read « Achat ». Script version `?v=3`.
    - SEC-02: deleted `public/data/events.js` (3 past February 2026 events with Zoom links; it had no `export`, so `/api/events` never used it and still returns 200), `public/js/update_offers.cjs` and `public/js/paiement.js.backup`. Git history keeps them. `public/data/README.md` still mentions `events.js` and is stale.
    - A06 (display only): `public/admin/pages/payments.html` shows legacy `approved` deposits as « Confirmé », `cancelled` as « Annulé », and escapes unknown statuses instead of calling them « Rejeté ».
    - Verified: 4/4 browser checks (wallet at 390 and 1440 px, removed files return 404, `/api/events` 200), 7/7 status-label checks, and a 94/94 regression.
  - **End-to-end test on real PostgreSQL — DONE 2026-11-20 (owner-approved, local only):**
    - Setup: portable PostgreSQL 17.6 on `127.0.0.1:55432`, deleted afterwards. The repository's `schema_postgres.sql` loaded with no errors, and all 14 committed migrations applied cleanly through the real `scripts/migrate.js`.
    - The real `server.js` ran with `dotenv` stubbed, so `.env` was never read. Zoom, R2 and email were stubbed, outbound connections blocked, and the server bound to localhost.
    - **Launch flow: 36/36 PASS.**
      - Registration requires email verification.
      - The admin creates a targeted offer, two courses, chapters, a video with replay and a 3-question quiz.
      - A deposit is confirmed by the admin, and the offer purchase is idempotent.
      - The wallet ledger shows each movement once, and access works for both courses: signed video URL, quiz, progress saved.
      - A student who didn't buy gets 403. A student in another section doesn't see the offer.
      - A Zoom session for the offer, and one targeted at one student, are shown only to eligible students on the API, Dashboard and Calendar. An ineligible audience is refused.
      - Sync: a lesson rename shows on the student side, a session cancel disappears, the admin sees the purchase, and a deactivated offer is hidden while existing access is kept.
      - Security: no host link or password hash in any student response.
      - Browser at 390 and 1440 px: dashboard, calendar, course, catalog and wallet are clean.
    - **Batch 2B migration on the disposable database only: 6/6 PASS** (the hash-only storage, the 7 and 30 days, rotation, page renewal, 5 parallel renewals with one row lock, reuse revocation, logout revocation). Running it twice is a safe no-op.
  - **Launch polish — DONE 2026-11-20 (owner-approved):**
    - DSH-02: removed the synthetic XP, level and badges from the dashboard. The stats card now shows only lessons completed and overall progress (`dashboard/index.ejs`, `dashboard.js?v=7`, `dashboard.css`).
    - PRF-03: removed the placeholder level, points, active days and achievements from the profile (`profile/index.ejs`).
    - Course page counters: « Séances » is renamed to « Replays », which is what the counter counts, and the hard-coded « Arabe » language box is removed (`courses/details.ejs`, `course-details.js`).
    - Gamification stays a documented future feature.
    - Browser check at 390 and 1440 px: 6/6 PASS with no console errors. Unit tests: 46 pass, 0 fail.
- **Accepted launch risks:**
  - No self-service password reset; admins can set a new password via `/api/admin/change-student-password`.
  - Lessons are marked complete when the video starts (LRN-01).
  - Quiz scoring is client-side.
  - Admin magic links are not single-use.
  - The overview revenue KPI misses wallet offer purchases.
  - The live status never shows "en direct".
  - A harmless view-transition console exception after login.
  - The SQL has never been run against real PostgreSQL in these sessions.

### 2026-11-20 — Batch 2B: automatic session renewal (uncommitted)

- **Completed:** roadmap P0-4 / TASK-003 / BUG-003 (audit AUTH-01, AUTH-04).
  - New `backend/services/sessions.js`: opaque refresh tokens stored as SHA-256 hashes, rotation, reuse detection, logout revocation and one-time legacy JWT conversion.
  - `sessionRenewal(pool)` in `middleware/requireAuth.js`, mounted in `server.js` before all routes.
  - All sign-in paths use `startSession()`: password login, Google popup, iPhone Google callback and placement `/set-password`. Magic login is non-renewable. Duplicate token signers were removed from the routes.
  - Cookies are now `SameSite=Lax` everywhere. Expired access tokens clear only `synta_access`.
  - `head.ejs` renders the expiry meta only for sessions that cannot renew.
- **Owner decisions:** 7-day idle limit and 30-day absolute cap; `SameSite=Lax`; old refresh JWTs accepted once; migration file created for the owner to apply.
- **Migration (held, owner approval required):** `database/pending-migrations/202611200001_create_refresh_tokens.sql` (additive). It has NOT been run. The Docker image copies only `database/migrations/`, and `npm run migrate` reads only that folder, so a deploy cannot apply it. Without the table, login, pages and logout work exactly as before with one-hour sessions; this was browser-verified with the table missing (6/6 behavior checks).
- **Deployment sequence:**
  1. Deploy the code as is: renewal stays dormant, and sessions last one hour with the Batch 2A expiry handling.
  2. After owner approval, move the file into `database/migrations/` and redeploy; `npm run migrate` creates the table before the app starts. The owner can also apply it with `psql` first; the runner then applies it again (`IF NOT EXISTS`, a safe no-op) and records it.
  3. Renewal starts on the next sign-in, and existing refresh cookies convert on first use. No restart or code change is needed.
  4. Rollback: the table can stay unused; dropping it returns to one-hour sessions.
- **Verified:**
  - Unit tests: 46 pass, 0 fail, 2 PostgreSQL tests skipped. The 6 new tests cover rotation, reuse, expiry, the cap, legacy tokens, logout, magic login, a storage failure and the middleware fail-safe.
  - Browser, isolated harness with a stand-in DB that serializes transactions like row locks: 12/12 renewal checks, 24/24 Batch 2A checks and 94/94 Batch 1 regression.
- **Known limits:**
  - Not tested against real PostgreSQL; the SQL ran only against the stand-in.
  - Real Google sign-in and real phones were not tested.
  - The renewal failure throttle is per process and in memory, like `authRateLimit`.
  - A logout CSRF can still clear cookies; the refresh token is not revoked in that case. This existed before 2B.
- **Next:** launch-readiness only (see the launch-priority entry above). Batch 3 is paused by the owner.

### 2026-11-20 — Batch 2A: session expiry and recovery (uncommitted)

- **Completed:** roadmap P0-3 (audit AUTH-02, AUTH-03).
  - New `backend/utils/returnPath.js`.
  - `requireAuth` redirects to `/login?next=`, adding `&reason=expired` when a session existed.
  - `/login` shows the French notice and honors `next`; `redirectIfLoggedIn` uses the exported `verifyToken`.
  - `auth-entry.js` and `google-auth.js` return to `next`. On iPhone/iPad Google, a `synta_next` hint cookie scoped to the callback path is validated again server-side.
  - New `public/js/session-guard.js`, loaded from `head.ejs` together with a `synta-session-expires-in` meta tag: an expiry dialog, a 5-minute warning banner, and replay of failed progress and quiz saves.
  - The catalog, offers and wallet no longer auto-redirect on 401.
- **Unchanged:** token lifetimes, cookie flags, signing, and the unused refresh cookie (read only as a presence hint).
- **Verified:**
  - Unit tests: 40 pass, 0 fail, 2 PostgreSQL tests skipped.
  - Browser, isolated harness with the real `auth-api`, `pages` and `user-api` routes and a stand-in DB: 24/24 Batch 2A checks at 390 and 1440 px, plus a 94/94 Batch 1 regression run.
- **Known limits:**
  - An in-progress quiz restarts after re-login; its answers already sent are kept.
  - Unsaved profile and wallet form fields are not stashed.
  - The real Google sign-in (popup and iPhone redirect) was not exercised.
  - Login is rate-limited to 30 attempts per 15 minutes per IP.
- **Next:** propose roadmap P0-4 (refresh-token renewal) for owner approval, then Batch 3 (P1-1 resume next lesson, P1-2 90% completion).

### 2026-11-20 — Student experience audit and first quick-win batch

- Full read-only audit and roadmap: `docs/SYNTA_PLATFORM_AUDIT.md` (issue IDs) and `docs/STUDENT_UX_ROADMAP.md` (P0–P3). The audit's "Known Bugs" notes supersede the older table below where they differ.
- Owner decisions: a video lesson is complete at about 90% watched; XP, levels and badges are hidden; refresh-token renewal is approved; students cannot change class or section; students can join live sessions 10 minutes early.
- Implemented and covered by the regression suite (37 pass, 2 opt-in PostgreSQL skipped), syntax checks and EJS compilation:
  - Live sessions stay listed until their scheduled end.
  - The calendar uses `turboReload`, the 10-minute join window and `duration_minutes`.
  - Profile saves cannot change class or section and validate the phone number.
  - Catalog category chips use the stored values, and the empty results state and phone card widths are fixed.
  - The quiz has a close button and closes on Escape.
  - Offers link to the wallet when the balance is insufficient, and the stray CSS brace is fixed.
  - The favicon, sidebar logo, offer fallback and slogan use the lighter images.
  - The sidebar has Profile and Contact entries and sets `aria-current`.
- Browser-verified on 2026-11-20 with headless Chrome against an isolated local harness (synthetic data, stand-in DB, no `.env`): 94/94 checks pass, covering 8 pages × 5 widths plus calendar, profile, catalog, quiz, offers, wallet and sidebar actions. Details are in `docs/SYNTA_PLATFORM_AUDIT.md` Section 11.
- Not yet verified: the live-session duration SQL on real PostgreSQL, and real phones. Uncommitted; nothing has been deployed.
- New pre-existing findings: OFF-08 (offer cards show no offer name) and PRF-06 (mobile profile form sits below the stats).
- Next: roadmap P0-3 (session-expired handling) and P0-4 (refresh tokens), then P1-1 and P1-2 (resume the next lesson; complete at 90% watched).

### 2026-11-14 — Project-wide audit and bug fixes

- Fixed: receipt XSS (deposit receipts must be PNG/JPEG/WebP/GIF/AVIF by magic bytes, max 20 MB; the admin proxy serves only raster types with nosniff and sandbox CSP), refresh/magic token reuse as sessions, unescaped profile values in `head.ejs`, server-crashing admin handlers, NaN debt payments, `.env` load order in `server.js` and `scripts/migrate.js`, startup crash without `RESEND_API_KEY`, CRLF-sensitive migration checksums, 500s for CORS rejections and malformed JSON, and negative or NaN admin page sizes.
- Fixed: Turbo re-execution of page scripts. The courses, course details, dashboard, offers, profile, contact and wallet pages pass `turboReload: true` to `head.ejs` and fully reload. Remove that flag only after their scripts are made idempotent.
- Fixed: missing course-thumbnail endpoint, course back link, calendar course title, missing `showToast` in admin students, admin login for non-admins, the Skulpt load-failure spinner, sidebar outside-click, session-form timezone, invalid AI calendar sources and the `push_notification.js` syntax error.
- Verified: 35 regression tests pass (2 opt-in PostgreSQL tests skipped), plus syntax checks and scripted receipt, JWT and template checks. Browser, staging and production were not exercised.
- Owner-approved: an expired permanent enrollment no longer blocks course re-purchase or free re-enrollment. The existing row is reactivated with the new payment. Not yet exercised against PostgreSQL.
- Removed the unused lesson-feedback flow from the course player and API. The old table is left untouched.
- Lesson progress is saved only when the student can access the lesson.
- The wallet history no longer shows the broken Ouvrir button. The contact form opens the student's mail app instead of pretending the message was sent.
- Code Pratique loads the Python editor only. The deferred Web editor source stays in the page and its extra language scripts are not downloaded.
- Kept for the student journey: registration, Bugi, Code Pratique Python, courses with video and live sessions, and the révision, monthly and annual offers.
- Open, needs owner decision: `PUT /api/user/me` accepts unvalidated class/branch; ~~there is a global 50 MB JSON body limit~~ (fixed 2026-12-04: 1 MB default, see `middleware/bodyLimits.js`); `TRUST_PROXY_HOPS` must be 1 behind Coolify for per-client rate limits.

- Annual offer cards show « Abonnement annuel » followed by the academic year configured by the administrator.

- Eligible monthly offers open a renewal dialog with a fixed-price receipt submission, a link to wallet payment details and an existing wallet checkout option. Receipt submission enters the existing pending deposit review flow.

- Removed the examples dropdown from Code Pratique and updated the empty-editor prompt.

- Student offer cards use the access label in the title slot. Annual cards show the configured academic year, while exact expiry and installment options remain in checkout.

- Chapters and Replays tabs are hidden when their respective content is empty. A replay loading error remains visible to enrolled students so they can retry.

- The Replays tab lists and counts available recordings only. Upcoming live sessions remain in the calendar.

- Replay-only course details open on Replays. Chapter and replay updates show red dots for students with course access until they open the affected tab. Revisions are compared in the student's browser without a time limit.

- The course editor clarifies that Niveau is difficulty. Linked offers target discovery by class and section, and published courses with no linked offer are visible to all users.

- The historical enrollment form defaults the Tunis access start to the payment date. Admins can unlock the field to enter a different start date.

- Admin installment receipts support an optional reference and optional raster attachment. Historical dates and admin verification remain required for backdating. Attachments use the existing transaction receipt field and admin viewer.

### 2026-11-13 — Admin offer assignment

- Timed offers without linked courses are explained in student details and excluded from the enrollment picker.

- Student details now uses the same class and branch matching as the student catalog. Admins can prepare a monthly enrollment and use the existing verified external payment form to enter the original payment and coverage dates. Full-payment monthly offers require the full price.

- Student offer cards share a centered row when the available content width fits them and stack on narrow phones. Card styling and checkout are unchanged.

### 2026-11-12 — Original offer styling restored

- Restored centered prices, rounded gradient buttons, full-width featured banner and original card colors. Cards stay in a responsive grid with natural page scrolling. Checkout and access terms are preserved.

### 2026-11-12 — Monthly and academic-year offer terms

- The catalog distinguishes access modes, shows manual monthly renewal and the configured annual cutoff, and displays installment options when scheduled checkout is enabled. Exact student-specific amounts and expiry remain in checkout and purchase history.

### 2026-11-12 — Student offer cards

- Replaced the clipped offer carousel with a responsive grid. Cards display all features and one purchase action, and use the saved featured status. Monthly prices display `DT / mois`.
- Validated responsive rendering and checkout in local Chrome with synthetic data and disposable PostgreSQL. Production verification remains pending.

### 2026-11-11 — Offer editor viewport

- Kept the title, header close button and form buttons outside the scrolling fields. Chrome verified the Save button stays visible with 30 features in short mobile and desktop windows.

### 2026-11-11 — Admin course images and visual fixes

- Added course image selection from associated offers and recent Courses-th R2 images, upload and removal. Students can load the same references in the course list and detail views. No schema change.
- Improved the admin toolbar and profile icon, Live Sessions heading contrast, and offer dialog sizing and footer.
- Verified 31 regression tests with one opt-in PostgreSQL test skipped, and the course editor image flow in Chrome with synthetic responses. Live R2 permissions and deployment remain unverified.

### 2026-11-11 — Placement and thumbnail rendering

- Fixed the approved placement interpolation and course thumbnail URL assignment. Headless Chrome verified literal text, a valid image, rejected schemes and the failed-image placeholder. The regression suite passed 29 tests with one opt-in PostgreSQL test skipped.
- The audit records the unused raw EJS configuration fragment and UUID-bound inline actions as separate findings. No deployment or backend schema changes.

### 2026-11-11 — Approved admin offer and rendering fixes

- Added an admin-only offer activation switch and corrected the active-offer KPI. Existing purchase eligibility and grants use their current rules.
- Encoded untrusted text and bound actions safely in Students and Payments, and encoded the Offers list fields. Other admin views were audited only. Verified 27 regression tests and local Chrome checks. One opt-in PostgreSQL test was skipped. No deployment.

### 2026-11-11 — Admin dashboard UX and audit

- Modernized the existing admin shell and pages with shared styles, responsive tables and keyboard navigation. See ADMIN_DASHBOARD_AUDIT.md for route inventory, test coverage, security findings and pending owner decisions.

### 2026-11-11 — Deep analysis deployment QA

- Audited credential isolation and added a guarded one-request synthetic staging smoke command with sanitized output. The full 26-test PostgreSQL suite passed. No Coolify access, live request or deployment was performed.

### 2026-11-11 — Separate Gemini key for deep learning analysis

- Added an internal on-demand analysis service that uses only LEARNING_GEMINI_API_KEY. It skips accounts without supported weaknesses and never runs from Bugi chat. LEARNING_GEMINI_ENABLED=false disables it.
- All 26 tests passed, including disposable PostgreSQL and mocked key isolation, provider failure and quota backoff. No live provider validation or production changes.

### 2026-11-11 — Bugi cross-device clear

- Added account history revisions and atomic PostgreSQL transactions for clearing and saving Bugi history. A reply from a previous revision can return to the requesting device but cannot be stored or restore learning evidence.
- The disposable PostgreSQL suite covers simultaneous clears, stale and fresh replies, interrupted provider calls, concurrent saves and evidence consistency. Migration 202611110003 follows the two Bugi transcript and evidence migrations.
- Prepared a staging-only Gemini validation command with six multilingual synthetic cases. The dry run passed. Live provider validation remains pending.

### 2026-11-11 — Bugi learning QA

- Ran the full migration runner twice on disposable PostgreSQL 18 with the repository base schema. All 25 tests passed, including synthetic conversations, account isolation, concurrent evidence writes, foreign keys, indexes and cascades.
- Tightened evidence validation and deduplication and prioritized practice recommendations by evidence count then recency.
- A reply already in progress on another device can be saved after a history clear. Existing committed messages and derived evidence are deleted together. Confirm cancellation semantics before production.
- Live Gemini metadata accuracy, provider token counts and production-scale query performance remain unverified. The synthetic database was dropped and the local server stopped.

### 2026-11-11 — Bugi learning intelligence

- Added account-scoped learning evidence and read-time profiles for topic interest, difficulties, demonstrated progress and explicit preferences. Bugi uses a bounded, relevant subset. Gemini can supply evidence metadata in the same reply.
- Apply migrations 202611110001 (transcript) then 202611110002 (learning evidence). The migration runner sorts and records both. Production has not been changed. Next verify against staging PostgreSQL and measure real Gemini metadata quality.

### 2026-11-11 — Bugi conversation history

- Implemented the approved Bugi transcript migration, signed-in history pagination and deletion, and topic-based personalization with no additional Gemini call. Successful exchanges are saved. Legacy browser-only history and raw attachments are not imported.
- Mocked provider and history route checks and all 16 regression tests passed. The migration has not been run on production. Next verify on PostgreSQL and across two signed-in devices.

### 2026-11-11 — Proposed Bugi history and study topics

- Documented the proposed account-scoped Bugi transcript and topic labels in DATABASE_SCHEMA.md. Current history still keeps up to 20 bubbles in the browser. Awaiting schema confirmation before adding a migration.

### 2026-11-11 — Bugi status badge

- Added a green En ligne pill around the label and dot. The Hors ligne state for exhausted free replies depends on the pending account allowance.

### 2026-11-11 — Bugi chat controls

- Restyled the popup in blue with French controls. Students can attach editor code or a local .py file, copy reply snippets, and load and run Python snippets in the editor with the green Play button. Template and snippet action checks passed. Desktop and phone visual checks are pending.

### 2026-11-11 — Bugi typing and repeat explanations

- Replaced visible typing text with three staggered dots. The debugger answers locally if the editor still contains the last successfully explained code. Failed requests remain retryable. Verified template rendering and debugger decisions with a mocked request.

### 2026-11-11 — Bugi chat palette

- Tinted the chat and composer blue-gray, raised contrast between message surfaces, and removed extra whitespace around code snippets. Browser visual verification is pending.

### 2026-11-11 — Bugi offer setup

- Added an admin offer checkbox that stores a Bugi feature in the existing offer JSON. Updated the expired-login copy.
- Five-reply enforcement is pending confirmation of the proposed durable account counter in DATABASE_SCHEMA.md. Then connect the feature to existing offer entitlement checks and render the offer action when the allowance runs out.

### 2026-11-11 — Bugi character

- Centralized Bugi's Tunisian Darja tutor prompt and offline messages in backend/services/bugi-character.js. The popup maps expired sessions, quota limits and service failures to local copy without another model call.
- Verified six fallback cases and all 16 regression tests. Live Gemini tone remains to be checked.

### 2026-11-11 — Bugi chat popup

- Replaced the drawer with a Messenger-style popup, a phone layout, a typing indicator, and an unread dot when minimized.
- Both entry points share one request flow. Fixed launcher input, duplicate history loading, overlapping requests, and late replies after clearing history. Session and quota errors have distinct messages and failed typed questions return to the composer.
- Verified rendering, mocked chat behavior and all 16 regression tests. Next check the authenticated popup on desktop and with a phone keyboard and test live Gemini responses.

### 2026-11-11 — Bugi Gemini usage

- Use Gemini 3.5 Flash-Lite first with a 480-token output budget and minimal thinking. Fall back to 3.5 Flash only if Flash-Lite returns 404. Honor provider quota cooldowns.
- Deduplicate and reuse identical requests for five minutes within the same account and backend process. Limit each authenticated account to 15 requests per five minutes.
- Mocked provider tests verified cache isolation, deduplication, model fallback and quota handling. All 16 existing regression tests passed. Live free-tier quotas and answer quality remain to be checked.

### 2026-11-11 — Bugi tutoring

- Shortened Tunisian Darja replies to a focused diagnosis and correction. Direct questions work without code, follow-ups include the last reply, and debugging omits stale console errors.
- The student UI greets by first name. Gemini receives academic level, branch and up to two existing weak-topic labels. History uses account-scoped JSON and safe text rendering. Legacy shared HTML history is no longer loaded.
- Verified template rendering, mocked provider fallback and request validation, and 16 regression tests. Next verify live answer quality with Gemini and sample student exercises.

### 2026-11-11 — Code Pratique readability and results

- Matched the login code window's font stack and switched Python to a dedicated CodeMirror theme so the Dracula background cannot override the academy palette. Increased editor and console type and enabled visual wrapping.
- Phones open the console when a Python run finishes if the student is still on the editor tab. Python receives the original indentation.
- EJS, script syntax, mobile result routing and 16 regression tests passed. Next verify the authenticated layout, interactive input and live output in a desktop and phone browser.

### 2026-11-11 — Code Pratique workspace design

- Matched the editor, console and variables to the login code window using shared navy, cyan and orange styles. Improved the variables empty state, focus rings and tablet panel sizing.
- Verified EJS rendering, inline script syntax, existing event handlers and 16 regression tests. Python runtime logic and the deferred Web mode were preserved.
- Next check the authenticated workspace visually on desktop, tablet and phone and exercise Python input and a course-file handoff in the browser.

### 2026-11-11 — Navbar logo spacing

- Constrained the official navbar logo to 56px high on desktop, 50px on tablet and 44px on phones. Block image layout removes the inline-image baseline gap; 8px navbar padding keeps the logo vertically centered within the existing header heights.
- Homepage stylesheet hash refreshed. Browser visual verification remains pending.

### 2026-11-11 — Footer/menu pre-release review

- Fixed a closed-menu visibility inheritance conflict and reserved the footer logo's intrinsic aspect ratio to avoid a lazy-load layout jump.
- Review checks include visible text/image preservation, balanced homepage HTML, asset hashes, script syntax and the full regression suite. Actual mobile-browser animation remains a manual follow-up.

### 2026-11-11 — Unified mobile menu transition

- Grouped the existing navigation and account links in one header-menu container. Desktop keeps its flex layout through display:contents. Mobile uses one fixed scrollable panel with a short coordinated fade/6px transition.
- Removed separate fixed positioning and transition behavior from the mobile navigation/account sections. Account buttons now sit inside the panel and remain reachable on short screens. Selected links use a restrained navy/orange highlight.
- Kept the 44px toggle, Escape/Tab handling, scroll restoration, reduced-motion support and existing link text/destinations. Expanded state now controls the combined panel and closed panels are inert.
- Browser animation verification remains pending. The regression suite covers the combined panel state, DOM grouping, focus and scroll behavior.

### 2026-11-11 — Footer alignment follow-up

- Fixed the screenshot's heading/social-icon misalignment by aligning the RTL social row to its contact heading. Constrained the footer width and sized its brand/link/contact columns deliberately.
- Set consistent logo sizing, description width, readable link spacing and 44px social targets. Tablet layout groups the brand above two columns; phone layout centers the brand/contact blocks and arranges quick links in two columns.
- Existing footer copy, imagery, destinations and copyright content are preserved. Refresh the homepage stylesheet hash after stylesheet edits. Browser visual verification remains pending.

### 2026-11-11 — Homepage UI refinements

- Retained all visible homepage text, images, section order and the existing animated hero concept. Added root-only styles for consistent spacing, aligned course cards, balanced feature/testimonial grids, restrained hover feedback and higher-contrast orange buttons.
- Improved phone layouts, 44px menu targets, visible keyboard focus and reduced-motion styles. The existing About links now target the existing academy features section.
- Mobile navigation preserves the page scroll position, exposes expanded state, excludes closed links from focus, contains keyboard focus while open, closes with Escape and resets on desktop resize/browser return. No new front-end dependency or asset was added.
- Existing homepage content hashes were refreshed and the delivery middleware continues computing them after deployment. All 16 tests pass, including menu scroll/focus/resize behavior. Visible text, image descriptions and content hashes were checked. Browser visual verification is still pending.

### 2026-11-11 — Homepage delivery optimization

- The root/index homepage now references the existing WebP conversions instead of original PNG/JPG/JFIF/GIF assets. Original files remain available. Its 177-frame course animation retains every frame duration, the 5900 ms total and looping. A 64px PNG favicon replaces the 3507px icon download for this page.
- Total referenced image bytes, including the favicon and below-fold images, decrease from 24,348,129 to 674,635 (97.23%). These are file payload measurements, not a live page-load or Lighthouse score. The hero image has an explicit preload and high fetch priority; below-fold images keep lazy loading and gain async decoding.
- Homepage HTML, style.css and main.js use cached Brotli/gzip encodings through a narrowly scoped public-file middleware. HTML remains revalidated; content-hashed static URLs use one-year immutable caching. Hashes are recomputed when the homepage is loaded after an app restart/deployment. Other static URLs keep normal Express cache behavior; authenticated APIs and EJS pages are outside the compression middleware.
- CSS, interaction scripts and visible UI markup/text compare unchanged against HEAD after normalizing only image delivery attributes and asset URLs. Existing image conversions are lossy/resized; their transparency, animation timing and source-file availability were checked.
- Fifteen tests pass, including actual loopback HTTP checks for encoding negotiation, ETags/304, HEAD, range fallback, cache headers and private-route isolation. The live website was inaccessible to the web tool, so actual browser layout/performance and post-deployment cache behavior still need verification.
- No database migration, new npm dependency or deployment environment variable is required. Next step is staging verification of homepage/mobile menu, animation and HTTP headers before publishing these changes.

### 2026-11-11 — Registration-style verification email

- Signup and resend verification emails now mirror the registration confirmation screen with a centered official logo, pale envelope badge, cyan eyebrow, navy headline, light slate background and full-width orange confirmation button. French copy is adapted for an email already in the learner's inbox.
- Uses responsive presentation tables, inline styles, an Outlook width wrapper and a plain-text alternative. Recipient/name/URL HTML is escaped; verification URLs are built with URL/searchParams.
- Email payload checks and all 14 regression tests pass. Live Gmail/Outlook rendering and delivery remain unverified. Next step is a staging mailbox check of the signup and resend messages.

### 2026-11-11 — Restore academy branding on authentication pages

- Auth pages now reuse the official logo.webp and whiteorangeweb.webp assets. Removed the invented s. mark.
- The shared auth palette follows public/css/style.css brand tokens: navy #013047, orange #F6851F, cyan #219EBC, neutral slate and white. Typography follows the shared site head using Tajawal with display=swap. The French login and signup copy remains in place.
- No separate graphic charter document was found in the repository; existing brand tokens, shared typography and supplied logo assets were used as the source of truth.
- All 14 security tests pass. All five auth templates render with the official logos, French copy and no Arabic characters in the rendered test pages. Verification emails also use the official logo and palette. Browser visual verification remains pending.

### 2026-11-10 — Legacy payments deployment recovery

- Production logs confirmed migration 202611100003 failed because the existing payments table lacks status. This prevents Node startup and causes the proxy's Bad Gateway response.
- Added 202611100002_ensure_offer_payment_status.sql, ordered before the failing index migration. It adds the documented status column with pending as its default and preserves existing rows. Already-applied migration contents are untouched.
- Redeploy the recovery commit through Coolify. Verify the compatibility migration and active-offer index both apply, then confirm the server starts and /health responds.

### 2026-11-10 — French authentication experience

- Login, two-step email signup, Google profile completion, email confirmation and account recovery guidance use a shared French layout with responsive styling and reduced-motion support. Native cross-document transitions progressively enhance navigation.
- Signup separates account details from the learning profile. School learners choose an existing year and section; independent learners use the existing other/other profile values. Phone normalization accepts the Tunisian country prefix. Signup and Google onboarding share server-side profile validation.
- Removed the unused Supabase SDK and external font/icon downloads from these pages. Verification email copy is French. The unavailable password-reset form is replaced by direct support guidance. The old terms checkbox linked to an absent /terms page; that dead control was removed pending real terms content.
- Thirteen regression tests, five EJS auth template renders and JS syntax checks pass. Desktop/mobile browser visual verification is incomplete because Computer Use could not reliably identify the Windows browser URL. Verify the two signup steps, focus, Google handoff and mail resend on staging before claiming visual sign-off.

### 2026-11-10 — Critical security remediation and payment integrity

- Placement registration returns generic acceptance and sends a 30-minute email proof for eligible new users. Email confirmation consumes the signed proof by atomically changing the registration revision. The resulting HttpOnly cookie authorizes quiz submission and one account activation. Activation never changes an existing user's password, requires quiz completion and links `auth_user_id` in a transaction. Old UUID-based placement credentials are rejected. TASK-007 is complete.
- Legacy enrollment permits free courses only. Paid course access uses the authenticated wallet checkout and a recorded debit. User-submitted wallet requests are forced to pending deposits.
- Offer purchases lock the user before duplicate checks, record an independent offer grant and debit the configured database price atomically. A repeat active user/offer pair returns success without a charge. Admin installment enrollment uses the same lock and independent offer grant. Shared course enrollment no longer drops a newly purchased offer's live benefits.
- Migration `202611100003_unique_active_offer_payments.sql` adds uniqueness for new active offer grant statuses without rewriting historical rows. Existing active offer enrollments retain access. Older overlapping purchases with no reliable stored offer ID need operator review; no balances or historic charges were modified.
- Live lists, replays, resource code, calendar and eligible student selection share the same authorization predicate. Cancelled sessions are hidden. Cancellation preserves records and only deletes a shared Zoom meeting after its final active local date, or for an explicit series cancellation. Zoom errors abort the local operation; retries accept Zoom's already-deleted code.
- Thirteen regression tests use Node's test runner and service/database doubles and pass locally. Actual PostgreSQL locking/SQL, real Resend delivery, browser behavior and Zoom integration still need isolated staging verification. No production operations were performed. Run `node --experimental-vm-modules --test backend/tests/security.test.js` from the repository root, or `npm test` in backend when npm is installed.
- Configure `RESEND_API_KEY`, `APP_URL` and exact `TRUST_PROXY_HOPS` for the deployment topology. Auth rate limits are per process. Existing JWT sessions are not globally revoked by password changes; TASK-003/TASK-006 should address session renewal and revocation. Admin password changes clear pending email verification credentials.
- Next step is isolated staging validation of the migration, duplicate checkout from separate connections, new placement activation, overlapping offers and cancellation retries. Do not deploy or push these changes without the user's release instruction.
- API compatibility changes are intentional. Placement registration no longer returns an ID/token; email confirmation creates an HttpOnly session before the quiz. Legacy paid enrollment returns 403; paid browser callers use the wallet endpoint. Admin session JSON returns `has_host_link` instead of the host URL; the host button uses a protected page redirect. Existing no-fixed-time Zoom meetings have no stored occurrence identifiers, so cancellation of one date is local while its shared meeting remains for other dates.

### 2026-11-10 — Google sign-in and learner journey review

- Login and registration use Google's visible button and the same `GOOGLE_CLIENT_ID` as the backend. The iPhone/iPad callback validates Google's CSRF token. The numbered migration reconciles existing auth fields that previously depended on legacy SQL scripts.
- The temporary public database initialization and admin promotion routes were removed. After deploying, review existing admin accounts since older builds exposed the promotion route.
- Verify both existing and new Google users on desktop and iPhone after Coolify deployment. Check the exact production origins and redirect URIs in Google Cloud. Then prioritize TASK-003 for session renewal and TASK-012 for password recovery.
- Learner journey reviewed across public entry, registration/placement, profile, dashboard, catalog, wallet, course player, live/replay, progress and Python practice. The next product decisions are an explicit onboarding path for learners outside school and reusable cohorts. Define paid individual access and offer-included group access separately before changing billing or enrollment. Per-session audiences shipped as the first step toward TASK-013.

### 2026-11-10 — Individual and group session audiences

- Admin → Sessions → Participants supports selecting one or several currently eligible students when scheduling a Zoom session. Recurring dates share the selected audience. This is a per-session selection.
- Student session lists, calendar entries, replays and resources enforce the audience alongside enrollment. Existing sessions keep their course and offer access.
- The production Docker command applies migration `202611100001_add_live_session_audience.sql` before starting Node. After deploying, verify a restricted session with one selected and one unselected student account. TASK-013 remains open for reusable cohorts.

> **Last updated:** 2026-11-06  
> **Updated by:** Auto  
> **Next recommended task:** Deploy and verify dashboard continue/parcours on a student with no courses, one unstarted enrollment, and a last-watched course; then continue TASK-004 in `IMPLEMENTATION_PLAN.md`

---

## Project Status: OPERATIONAL — CRITICAL PURCHASE AND AI AUTHORIZATION FIXES APPLIED

The backend is running in production on Coolify. Core features (login, course access, payment flow) work. Purchase identity and the AI debugger endpoint require cookie JWT authentication. Course details now show real enrolled-course live sessions and replay state; other open issues remain listed below.

### 2026-11-06 Google Sign-In iPhone Fix
- Custom Google button no longer nests GIS controls inside a `<button>` (invalid HTML that blocked iPhone taps).
- Overlay uses non-zero opacity and `pointer-events: none` on the ripple layer so taps reach Google’s iframe.
- iPhone/iPad uses GIS `ux_mode: 'redirect'` to `POST /api/auth/google/callback` (needs that URI in Google Cloud Authorized redirect URIs).
- Failed redirect sign-in returns to `/login?google_error=…` with a visible message.

### 2026-11-06 Dashboard Continue / Parcours Fix
- Continuer ton apprentissage now features the last-watched / started course (`last_accessed` or lesson activity), with Commencer vs Continuer CTAs. Empty enrollments show an offers CTA and hide parcours.
- Unpublished courses (`Publier le cours` unchecked) are excluded from student my-courses / dashboard cards and student course detail access; enrollment alone no longer surfaces them.
- Empty modules and load errors get explicit empty states. Offer purchase clears dashboard SWR cache keys so enrolled courses appear after buy.

### 2026-11-06 Code Pratique UX Update
- Reworked the Code Pratique page layout for responsive desktop, tablet, and mobile panel navigation; added dedicated mobile tabs for editor/console/variables and editor/preview.
- Added local draft persistence for Python and Web editors, an approachable default Python example, clearer French guidance, and run-button progress/error states.
- Course-file startup remains idempotent; queued lesson files populate the editor and filename after CodeMirror mounts.
- **Verification pending:** static checks and visual checks at 1920×1080, 1440×900, 1366×768, 1024×768, 390×844, and 360×800. Changes are local and require deployment before production verification.

### 2026-11-06 Mobile Control Density Update
- On mobile, workspace tabs now remain in one row; narrow phones use icon-only tabs with accessible labels/tooltips.
- Python Run and Export are compact icon-only buttons on mobile; screen-reader labels/tooltips remain. Redundant status/subtitle copy is hidden only on the narrowest screens.
- Lesson resource download/preview/Code Pratique actions were already icon-only and accessible.
- Visual verification on-device remains pending; deploy before checking real mobile behavior.

### 2026-11-06 Desktop Controls and Deferred Web Mode
- Run and Export are compact icon-only controls on desktop and mobile, with accessible labels and tooltips.
- The Code Pratique header shows a green readiness dot beside the product name; the “Python prêt” text is screen-reader announced only.
- Python/Web mode tabs are hidden. Python remains the active student workspace; the existing HTML/CSS/JavaScript editor code is retained but dormant.
- **Product decision:** Web mode and its “Aperçu” tab are intentionally hidden until the rest of Synta’s student website is stable. Do not resume or expose either until the user explicitly asks to continue Code Pratique Web development. This decision is recorded in `AGENTS.md`.
- The Python editor now receives the largest desktop column; console and variable panels have wider minimums and the code font scales slightly larger. Tablet keeps a full-width editor above the two output panels.
- On mobile, the editor panel now expands to fill the available viewport below the compact header and three panel tabs. “Aperçu” is removed from the visible tabs while Web mode is deferred and will return with Web mode.

### Python Curriculum Compatibility — Implemented, Browser Verification Pending
- Basic snippets remain on Skulpt. Snippets containing imports or `match/case` use a lazily initialized Pyodide 0.29.2 sandbox, with package loading from imports; NumPy is included in Pyodide's package distribution.
- The Pyodide runner is in `backend/public/pyodide-runner.html` and `backend/public/js/pyodide-runner.js`. It runs in a sandboxed iframe (`allow-scripts allow-modals`), returns stdout/stderr and a variable snapshot, and uses the browser's native prompt for `input()`.
- Parent page hardens iframe creation with a shared promise, keeps Skulpt-style success/error/Bugi feedback, and only shows the first-load NumPy message until Pyodide has completed once.
- Course `.py` handoff and normal Skulpt input behavior remain unchanged. The first advanced run requires downloading the Pyodide runtime; NumPy is loaded only when imported.
- **Known limitation:** synchronous Pyodide code runs in the sandbox iframe's main thread, not a Web Worker. Very long/infinite loops may affect responsiveness. A worker input bridge is future hardening work.
- **Verification pending:** run a NumPy + `match/case` exercise on the live Code Pratique page and test multiple `input()` prompts. Routing regex and runner syntax checks pass locally; full browser execution against a running server is still pending.

---

## 1. Working Features (Verified in Source Code)

### Authentication
- ✅ Email/password registration with email verification (Resend)
- ✅ Google OAuth sign-in (google-auth-library)
- ✅ JWT-based sessions (HttpOnly cookies: `synta_access` 1h, `synta_refresh` 7d)
- ✅ Email verification flow (token-based, 24-hour expiry)
- ✅ Logout (cookie clearing)
- ✅ Admin magic login (impersonate any student)
- ✅ Google onboarding (collect phone/class/branch after Google sign-in)
- ✅ Placement quiz session (register → quiz → score → account creation)

### Course Content
- ✅ Course catalog (published courses, category/level filter)
- ✅ Module and lesson structure (course → modules → lessons)
- ✅ Video content via Cloudflare R2 signed URLs (5-minute expiry)
- ✅ PDF content via Cloudflare R2 signed URLs
- ✅ Preview lessons (accessible without enrollment)
- ✅ Thumbnail signed URLs

### Enrollment & Progress
- ✅ Course enrollment (via purchase or admin)
- ✅ Offer enrollment (enrolls in all associated courses)
- ✅ Free course enrollment
- ✅ Enrollment access control (checks enrollment before serving content)
- ✅ Lesson progress tracking (completion %, last position for video resume)
- ✅ Course progress % (automatically recalculated on lesson completion)

### Financial System
- ✅ Internal wallet (users.balance)
- ✅ Deposit requests with proof upload (image → Cloudflare R2)
- ✅ Admin payment confirmation (credits balance atomically)
- ✅ Admin payment rejection
- ✅ Course purchase (balance deduction + enrollment)
- ✅ Offer purchase (balance deduction + all-course enrollment)
- ✅ Partial enrollment with debt tracking (admin-managed installments)
- ✅ Debt payment (admin-managed)
- ✅ Transaction history (student view)

### Offers
- ✅ Offer catalog with class/branch targeting
- ✅ Offers bundled with multiple courses
- ✅ Offer features (live_access, exams, community) stored as JSONB
- ✅ Best seller flag and offer image

### Live Sessions
- ✅ Zoom session scheduling (admin creates via Zoom S2S OAuth)
- ✅ Recurring session creation
- ✅ Student upcoming sessions (filtered by enrollment)
- ✅ Session replay listing (past sessions with replay_url)
- ✅ Zoom meeting deletion
- ✅ `zoom_start_url` correctly excluded from student responses

### Admin Panel
- ✅ Student list with search, pagination, class/branch filters
- ✅ Student detail view with enrolled offers
- ✅ Student deletion
- ✅ Student password change
- ✅ Course CRUD (via admin API + admin HTML panel)
- ✅ Offer CRUD (via admin API + admin HTML panel)
- ✅ Payment queue management
- ✅ Payment receipt viewing (R2 proxy)
- ✅ Admin notification polling (pending payments, new signups)
- ✅ Placement quiz question management (CRUD)
- ✅ Session config management (date, subject)

### AI Assistant
- ✅ Bugi code debugger (Python code analysis in Tunisian Darja; requires authenticated JWT cookie)
- ✅ Gemini model fallback chain (3 models)

### Other
- ✅ Lesson feedback submission
- ✅ Quiz response recording
- ✅ Weak topics listing (table exists, reads fine — writing is broken)
- ✅ Notifications (per-user, stored in DB)
- ✅ Calendar events (static + live session events)

---

## 2. Partially Working Features

| Feature | Status | Issue |
|---------|--------|-------|
| Refresh token renewal | ✅ 2026-11-20 | Rotating hashed refresh tokens renew sessions automatically (Batch 2B, in code). Dormant until the owner approves `database/pending-migrations/202611200001_create_refresh_tokens.sql`; sessions last one hour until then. |
| Weak topics tracking | ⚠️ PARTIAL | Table exists, read endpoint works, but nothing writes to it. Always returns empty. |
| Session → User link | ⚠️ PARTIAL | `session_registrations.auth_user_id` is never updated after account creation in `set-password` route. |
| Live session status | ⚠️ PARTIAL | `status` field exists but always stays `'scheduled'` — never updated to `'live'` or `'completed'`. |
| Password reset | ⚠️ PARTIAL | EJS page exists (`/password-reset`) but backend endpoints do not exist. |

---

## 3. Known Bugs (Critical First)

| ID | Severity | File | Description |
|----|----------|------|-------------|
| BUG-001 | ✅ FIXED 2026-11-05 | `routes/purchase.js` | Both purchase endpoints use `authApiMiddleware` and take the purchaser ID from `req.user.id`; browser callers no longer send `userId`. |
| BUG-002 | ✅ FIXED 2026-11-05 | `routes/ai-api.js` | `POST /api/ai/debug` uses `authApiMiddleware`. |
| BUG-003 | ✅ FIXED 2026-11-20 | `services/sessions.js`, `middleware/requireAuth.js` | Refresh tokens now rotate and renew sessions automatically (Batch 2B, uncommitted). |
| BUG-004 | 🟡 HIGH | `routes/admin-api.js`, `routes/user-api.js` | Schema columns added at runtime via `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`. Fragile and unversioned. |
| BUG-005 | 🟡 HIGH | `routes/session.js` | `POST /api/session/set-password` creates user account but does NOT update `session_registrations.auth_user_id`. |
| BUG-006 | 🟡 HIGH | No backend files | Password reset flow is not implemented. The `/password-reset` EJS page has no backend support. |
| BUG-007 | 🟡 HIGH | `routes/tracking.js` | `GET /api/tracking/weak-topics` reads from `user_weak_topics` which is never written. Always returns empty array. |
| BUG-008 | 🟠 MEDIUM | `backend/public/admin/` | Admin HTML pages served as static files with no server-side authentication. API-level auth works, but HTML is accessible to anyone. |
| BUG-009 | 🟠 MEDIUM | `server.js` | No rate limiting on any endpoint. Brute-force and abuse possible. |
| BUG-010 | 🟠 MEDIUM | `routes/live.js` | `live_sessions.status` is never updated. `GET /api/live/upcoming` could show sessions that have already occurred (relies on `scheduled_at >= NOW()` filter). |
| BUG-012 | ✅ FIXED 2026-11-05 | `public/js/course-details.js` | Course details previously substituted a random live count and had no session list. Count now matches the student's accessible course sessions; past sessions remain listed while replay is pending. |
| BUG-013 | FIXED IN SOURCE 2026-11-06 | `views/pages/code/index.ejs` | Lesson Python file banner could appear while CodeMirror remained empty. CodeMirror boot is now idempotent and the starter remains queued until the editor is available; deploy and verify with an actual lesson file. |
| BUG-011 | ✅ FIXED 2026-11-10 | `server.js` | Removed the temporary public database initialization and admin promotion routes. Production protection takes effect after deployment. |

---

## 4. Database State

**Primary schema file:** `database/schema_postgres.sql`

**Applied migrations (required for full functionality):**
- `add_google_auth.sql` — Adds `google_id` column, makes `password_hash` nullable
- `add_email_verification.sql` — Adds `email_verified`, `verification_token`, `token_expires_at`
- `add_offers_targeting.sql` — Adds `target_classes`, `target_branches` arrays
- `add_offers_features.sql` — Adds `features` JSONB
- `add_feedback_table.sql` — Creates `lesson_feedback` table

**Columns added at runtime (may or may not exist in production DB):**
- `users.debt` — added by `ensureUsersSchema()` on first admin student detail request
- `offers.discount_percentage`, `offers.is_best_seller`, `offers.image_url` — added by `ensureOffersSchema()` on first offer POST
- `transactions.status`, `transactions.payment_method`, `transactions.transaction_code`, `transactions.is_confirmed`, `transactions.processed_at`, `transactions.receipt_url` — added by `ensureTransactionsSchema()` on first deposit

**Tables created at startup:**
- `notifications` — created by the numbered deploy migration

---

## 5. Architecture Issues

1. **Two auth middleware systems** (`auth.js` with Bearer+Cookie, `requireAuth.js` with Cookie only) are used inconsistently across routes.
2. **No versioned migrations** — SQL files are unordered, unreversible, and un-tracked.
3. **No group/cohort concept** — placement quiz classifies students as beginner/advanced but this has no effect on live session access.
4. **No automated tests** — zero test coverage.
5. **Static events** — calendar events are in a `.js` static file, not database-managed.
6. **Duplicate financial tables** — `purchases`, `payments`, `transactions` overlap in purpose.

---

## 6. Environment Variables Required

> **NEVER put real values here.** See `.env.example` for template.

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | Signs/verifies JWT tokens |
| `CLOUDFLARE_ACCOUNT_ID` | R2 endpoint construction |
| `R2_ACCESS_KEY` | R2 credentials |
| `R2_SECRET_KEY` | R2 credentials |
| `R2_BUCKET` | R2 bucket name |
| `ZOOM_ACCOUNT_ID` | Zoom S2S OAuth |
| `ZOOM_CLIENT_ID` | Zoom S2S OAuth |
| `ZOOM_CLIENT_SECRET` | Zoom S2S OAuth |
| `GOOGLE_CLIENT_ID` | Google OAuth client |
| `GEMINI_API_KEY` | Gemini AI for Bugi |
| `RESEND_API_KEY` | Email delivery |
| `APP_URL` | Base URL for email links (e.g., `https://syntaacademy.tn`) |
| `ALLOWED_ORIGINS` | CORS whitelist (comma-separated) |
| `ADMIN_EMAILS` | Comma-separated admin email bypass |
| `PORT` | Server port (default 3000) |
| `NODE_ENV` | `production` or `development` |
| `DB_SSL` | Set to `true` to enable Postgres SSL |
| `SIGNED_URL_EXPIRY` | R2 signed URL lifetime in seconds (default 300) |

---

## 7. Last Verified Milestone

**Date:** 2026-11-05  
**Activity:** Complete codebase audit for documentation purposes  
**Source-reviewed:** Purchase endpoints now enforce authenticated identity; AI debug endpoint now requires a valid cookie JWT. The endpoints were not manually exercised in this session.  
**Not verified against live database:** Actual runtime column existence (debt, offers columns, transaction columns)

### 2026-11-06 — Course Player UX and Loading
- Replays now use the same in-page player area and chapter sidebar as lesson playback; player buttons switch between the live-session list and chapters.
- Lesson playback resumes from the saved position and saves periodically, on pause, and before switching to live sessions. The position route checks enrollment/preview access and preserves completion state.
- While a replay plays, the course sidebar now lists only available replays grouped by month, highlights the active session, and lets the student switch recordings without returning to the course session list.
- Course details now request access status alongside course data, then load live sessions, resources, and progress concurrently. A failed secondary request no longer blocks the other sections.
- Added `min-width: 0` constraints to the course grid and responsive player controls.
- `node --check` passed for `course-details.js`, `courses.js`, and `api-client.js`.
- Production page baseline captured on 2026-11-06: navigation duration 1,333 ms, HTML transfer 11,054 bytes; course API timing 111 ms, access 103 ms, live 83 ms, course resources 80 ms, progress 65 ms. These individual durations are not additive network timings. Lighthouse mobile audit: accessibility 97, best practices 100, SEO 92; CLS 0.096, with heading order, main landmark, and meta description flagged.
- **Not yet verified:** the modified files have not been deployed to production, so browser interaction and after-change performance are pending deployment. The authenticated session was used to inspect production baseline data only.

### 2026-11-06 — Code Pratique Lesson File Handoff
- Reproduced the production symptom using temporary sample code: filename notice rendered but editor value was empty; invoking the starter loader after mount inserted the code.
- Made `boot()` preserve an already-mounted CodeMirror instance, and made Turbo page load consume a queued file only after the active editor is confirmed.
- `loadPracticeStarterFile()` now leaves session storage untouched until the editor exists.
- EJS template compilation and inline JavaScript syntax checks pass. The production fix remains pending Coolify deployment and a live test with an uploaded `.py` resource.

---

## 8. Current Development Priorities

1. **TASK-004 / BUG-004:** Move runtime schema changes to migration files
2. **TASK-003 / BUG-003:** Implement refresh token redemption endpoint
3. **TASK-012 / BUG-006:** Implement password reset flow
4. **TASK-005 / BUG-009:** Add rate limiting

---

## 9. Next Recommended Task

TASK-001 and TASK-002 are complete. Continue with TASK-004 in `IMPLEMENTATION_PLAN.md`.

Admin course management now supports shared chapters, lesson management, and lesson documents. Admin → Sessions supports Zoom scheduling and uploaded recordings. Students see their enrolled courses, course documents, live sessions, and authorized replays. There is still no separate cohort/group entity; live access remains course/offer enrollment based.

---

## 10. Incomplete Work

- TASK-001 and TASK-002 are implemented; automated and manual endpoint verification has not been run in this session.
- Admin chapter/lesson/document and live recording workflows are implemented in source; they have not been manually exercised against production Postgres, Zoom, or R2.
- Direct browser uploads require the production Synta origin in the R2 bucket CORS policy. Upload limits: lesson documents 25 MB; replay videos 1 GB.
- Remaining work is tracked in `IMPLEMENTATION_PLAN.md`; TASK-004 is the next recommended task.

## 11. Course Module Reuse and Deployment Migrations (2026-11-05)

- Added `course_modules`, a many-to-many course/module mapping with per-course ordering. Existing module placements are copied into it by `202611050002_create_course_modules.sql`.
- Course catalog/detail, lesson access, progress tracking, and user stats now read course membership through the join table.
- Added `backend/scripts/migrate.js`; it serializes concurrent runs with a PostgreSQL advisory lock, runs new SQL migrations transactionally, records file checksums in `schema_migrations`, and stops the app launch when a migration fails.
- Docker now expects repository root as build context and `/backend/Dockerfile`; it includes SQL migrations and runs them before starting Express. See `backend/QUICK_DEPLOY.md`.
- `202611050001_create_notifications.sql` replaces notifications DDL previously performed at runtime in `backend/config/db.js`.
- No live database migration was run. On first deploy, the existing Postgres DB must already contain the base schema. Back up before deploying.
- Admin can now create a chapter once and attach it to other courses. Keep legacy `modules.course_id` and `order_index` for compatibility while new reads use `course_modules`.
- Student course pages replace placeholder resources with enrolled-only signed document links; the dashboard lists all enrolled courses and available replays.
- Uploaded replay object keys are stored in existing `live_sessions.replay_url`; students receive expiring signed links. External replay URLs remain supported.
- **Deployment prerequisite:** set R2 CORS for the exact admin site origin before testing browser uploads.
- **BROKEN/RISK:** Other runtime `ALTER TABLE` calls remain, so TASK-004 is still in progress.

---

## 12. Important Files to Inspect

| File | Why |
|------|-----|
| `backend/routes/purchase.js` | Purchase endpoint authorization and transaction behavior |
| `backend/routes/ai-api.js` | AI endpoint behavior and Gemini fallback chain |
| `backend/routes/auth-api.js` | Auth flow, verify logic, magic login |
| `backend/routes/admin-api.js` | Full admin operations, payment confirmation, enrollment |
| `backend/config/db.js` | Shared DB connection pool |
| `database/schema_postgres.sql` | Base schema — always reference before schema changes |
| `backend/middleware/requireAuth.js` | Cookie auth system |
| `backend/middleware/requireAdmin.js` | Admin auth — dual mechanism |
| `backend/utils/zoomClient.js` | Zoom token caching, meeting creation |
| `backend/routes/session.js` | Placement quiz onboarding flow |

## 13. Admin Content and Student Course UX (2026-11-05)

- Admin → Courses now includes a chapter manager: create a chapter, attach an existing shared chapter, reorder it, edit its title, and remove its placement without deleting shared chapter content.
- The chapter manager creates, edits, reorders, and deletes lessons; admins can upload a lesson document (PDF/DOC/DOCX, 25 MB limit) directly to private R2.
- Admin → Sessions includes replay upload after a session (MP4/WebM/MOV, up to 1 GB) or external replay URL. Uploaded object keys use existing `live_sessions.replay_url`; student endpoints convert keys to expiring signed download links and enforce course, offer, and enrollment expiry.
- Student course pages show actual lesson/quiz counts, enrolled-only downloadable lesson documents, live join links, and replays. Student dashboard lists each enrolled course plus recent eligible replays and the student's class/branch.
- Lesson progress totals now exclude quiz items to match the dashboard's separate lesson/quiz counts.
- **R2 prerequisite:** configure bucket CORS to allow `PUT` from the exact production site origin with the `Content-Type` request header; setup details are in `backend/QUICK_DEPLOY.md`.
- **Verification:** JavaScript and embedded admin scripts pass syntax checks. Production database, Zoom, browser interactions, R2 CORS, and actual file uploads remain unverified.

### Student course navigation update (2026-11-05)

- The course page now opens on a **Chapitres** tab and has a separate **Séances en direct** tab.
- Upcoming sessions and past sessions/replays are grouped by calendar month. Each month can be expanded or collapsed; the newest month is open initially.
- Session visibility and replay URLs still come from the existing enrollment-protected API. No database/API changes.
- Course details JavaScript syntax was checked. Browser visual behavior and production session data were not manually verified.

### Offer-targeted student course visibility (2026-11-05)

- The student course catalog and direct course-detail API now show offer-linked courses only when at least one linked active offer matches the student's class and branch targets and is within its validity dates.
- Active enrollments preserve visibility and access even if offer targeting is later edited. Expired enrollments no longer appear in `my-courses`.
- Published courses with no `offer_courses` link remain visible as open formations (for example, AI or web development); existing free-enrollment rules still apply.
- `/api/offers` now filters targeted offers strictly when the student profile lacks class/branch, and excludes offers outside validity dates.
- No database changes. Runtime behavior still needs verification against representative student accounts and offer configurations.

### Chapter drag ordering and interactive quizzes (2026-11-05)

- Admin chapter manager supports drag-and-drop ordering for chapters and for lessons/quiz items within a chapter; existing numeric order controls remain available.
- Admins can create/edit a three-question quiz and choose among multiple choice, true/false, code-word drag and drop, ordering, and matching pairs.
- Student course player supports the five formats, answer feedback, progress through all three questions, result screen, and quiz completion tracking.
- Added `202611050003_add_lesson_quiz_content.sql` for `lessons.content` JSONB; the migration has not been run manually. Coolify applies it on deployment.
- Verification is limited to source/syntax checks; no DB migration, browser interaction, or live student/admin flow was exercised.

### Replay player and lesson/session practice files (2026-11-05)

- Course-page replays now open in an in-page video modal; YouTube and Vimeo links use embeds, while direct recording URLs use the native video player.
- Replay modal can display and download files attached to that live session. Lesson videos can show attached practice files below the player.
- Admin course and session pages can upload multiple Python, HTML, CSS, JavaScript, JSON, TXT, and ZIP files (25 MB each) to private R2 and remove attachments.
- Student file routes enforce lesson/course/session enrollment and return signed URLs with attachment disposition.
- Added migration `202611050004_create_learning_resources.sql` and base schema table. No DB migration was executed manually; Coolify will apply it on deployment.
- JavaScript syntax checks pass. Browser interaction, deployed DB migration, R2 CORS, and actual downloads remain unverified.

### Quiz launch and chapter-list polish (2026-11-05)

- Fixed course chapter clicks so quiz lessons route to the interactive quiz player instead of attempting to open a video URL.
- Reused the already-loaded authenticated lesson payload to avoid fetching the quiz twice.
- Quiz checkpoints now have a compact lavender row, smaller bolt/check icon, and a “Mini-défi · 3 questions” badge, visually separating them from video lessons while keeping them discoverable in sequence.
- JavaScript syntax checked; browser interaction still needs verification after deployment.

### R2 upload error clarity (2026-11-05)

- Lesson and live-session practice-file upload UIs now identify a rejected browser-to-R2 request as an R2/CORS upload failure instead of displaying the unhelpful browser “Failed to fetch” message.
- A successful upload still requires the R2 bucket CORS rule to allow `PUT` from the exact admin page origin and allow the `Content-Type` header. This bucket-side setting cannot be changed from the application code.
- No database changes. Actual upload still needs verification against the configured production bucket.

### Course quiz layout integration (2026-11-05)

- Root cause: the quiz was rendered as a generic `video-modal` without course-page modal layout styles. Its 680px card defaulted to the viewport's left edge, while the fixed dashboard sidebar covered it.
- The quiz overlay now measures `#main-section` and is centered/bounded inside that content area; it recalculates on resize, closes on Escape/backdrop/button, and closes the mobile drawer when launched.
- Added responsive width/height limits and overflow-safe question/options/code/matching controls; no quiz logic or question schema changed.
- JavaScript syntax checks and browser verification at requested viewport sizes are pending.

### Course replay player layout integration (2026-11-05)

- The replay player had the same missing outer modal positioning as the quiz, plus an 1100px panel that could exceed the available space beside the fixed sidebar.
- Replay overlay now measures `#main-section`, centers the player within that area, resizes with the viewport, constrains player height, and closes on Escape/backdrop/button while pausing direct video playback.
- Mobile navigation closes before opening the replay. Playback and attached resource behavior are unchanged.
- JavaScript syntax checked; visual browser verification remains pending because no Synta app session is available locally.

### Show lesson attachments in the student player (2026-11-05)

- Root cause: course lesson rows call `playLesson()` and render into `showVideoInMainArea()`, which previously never requested or rendered `learning_resources`; a separate unused modal path did.
- The active course lesson path now loads the entitled signed resource list and shows all attached files below the lesson content. Lessons with files/documents but no video show a file-only view rather than a video-unavailable error.
- The admin course and session pickers already use `input.multiple = true`; batch uploads remain sequential and now continue after one file fails, refresh the resource list after successful files, and report partial success.
- JavaScript syntax checks pass; actual student/admin browser flows and production resource records remain unverified.

### Multi-offer course editor (2026-11-05)

- The course API and `offer_courses` already supported linking a course to several offers; the old modal used a native multi-select that required Ctrl/Command-click and was easy to miss.
- Replaced it with a searchable checkbox list, selected-offer count, and clear-all action. Existing links are checked when editing; save submits every checked offer ID in the existing `offers_ids` array.
- No database or API changes. Syntax checked; admin browser save/visibility behavior still needs live verification.

### Open lesson Python files in Code Pratique (2026-11-05)

- Lesson resource lists retain a working named download action and add “Ouvrir dans Code Pratique” for Python files.
- The selected file is fetched from its existing signed resource URL and passed to the Code Pratique page through same-origin session storage. The existing Python editor loads it as editable starter code; students choose when to execute it.
- No schema or API changes. Browser flow and R2 CORS behavior need live verification.

### Unify lesson documents and resources (2026-11-06)

- Replaced the separate single-document upload control with the existing multi-file lesson resource flow. New lessons can also upload multiple resources at creation.
- Existing legacy PDF attachments remain visible in the same lesson resource list; students no longer see the oversized standalone “Voir le document” button. PDF resources have compact preview and download actions.
- Expanded the validated resource allowlist to common PDF/Office/ODF documents, slides, spreadsheets, images, text/notes, programming files, and ZIP archives. Each file remains limited to 25 MB and private behind signed R2 links.
- No database migration. Syntax checks pass; admin upload, student downloads, and R2 CORS still need browser verification.

### Lesson resource UX and Python editor loading (2026-11-06)

- Resource rows now use compact aligned download, PDF-preview, and Python-editor icon buttons.
- Python editor loading uses authenticated same-origin endpoints for lessons and live sessions, verifies the matching lesson access or course enrollment, and reads the private R2 object server-side. This avoids browser-to-R2 CORS for editor loading. Files over 1 MB can still be downloaded but are not loaded into the editor.
- No database changes. Browser interaction and deployed API/R2 behavior still need verification.


## 2026-11-12 — Timed offer access

Implemented monthly and academic-year access, independent course grants, installment management, signed checkout quotes, wallet history and expiry reminders. The migration was tested on a disposable production-shaped PostgreSQL schema. Both runtime feature flags default off. Production rollout and live calendar verification are pending separate authorization. Follow [the technical plan](OFFER_ACCESS_TECHNICAL_PLAN.md) for activation and compatible rollback.

## 2026-11-12 — Student course navigation

The catalog cards now use native links. Course details group the description, counts and lesson action above the content tabs. Directs et replays links both player modes, and Google Drive file shares use a preview with an external fallback. Validate playback and permissions with an actual shared recording in staging.

- Course players now discard outdated lesson requests, show video loading and failure states, and request fresh media links on retry. Real-device playback remains a staging check.

- The course catalog reloads when browser Back restores a cached page, preserves existing cards during refresh, and provides a retry state on catalog failures.

- Course quizzes now appear as lightning buttons on the preceding lesson row, with icon-only access for quiz-only chapters.

- Student quiz shows authored titles and corrections and advances independently of response tracking. The admin editor keeps save controls visible and preserves commas inside answer choices.

- Course quizzes run over the mounted lesson with a configurable orange time bar. Legacy quizzes default to 90 seconds. Admins can opt a quiz into free preview. Results lead to the next lesson or the existing offers page.

- The quiz time bar starts at 4% and fills left to right. Authored French and Arabic quiz text uses automatic direction with Inter and Tajawal.

- On desktop the course overview and resources share a sticky right sidebar. On narrower screens the overview appears above the chapters.

- The course overview Resources card lists distinct file formats from course lessons and live sessions the student can access. File links stay with the lesson or replay.

- Course chapter and replay panels override the shared mobile section height so they scroll within the main course page with Resources below.

- Admins can upload or replace a video lesson's MP4/WebM via private R2 upload, or remove its video reference while retaining the lesson and stored objects. Verify a real R2 upload in staging.

- Student dashboard uses fresh authenticated data, actual chapter completion, and course player replay links. Responsive cards wrap long titles and actions.

- Replays and lessons share the course player frame and details card. Drive replays stay embedded with the standalone Drive link removed.

- First-login dashboard now leads to the free session, course previews and targeted offers. Chapter connectors fill using completed lesson counts. Historical external payment dating awaits approval of an additive audit field.

- Academic-year checkout now displays the school year, estimated remaining access, inclusive cutoff, and Tunis timezone. The monthly expiry rule remains as originally approved. Historical payment entry and financial reconciliation are documented for approval.

## 2026-11-12 — Timed offer reconciliation

Implemented inclusive short-month expiry, audited historical external payments, receipt deduplication, external installment reversals and separated financial KPIs. Local validation uses synthetic records. Staging browser tests and provider checks remain required before activation.

## 2026-11-12 — Final timed-offer staging audit

Local loopback Chromium tests exercised the actual student and admin templates at 1280px and 390px against disposable PostgreSQL. The fixture uses synthetic JWTs and disables remote assets. The protected lesson response now explicitly prohibits caching. A real staging R2 bucket, hosted deployment and real-device playback remain unverified. Keep timed sales off for real students.

## 2026-11-12 — Offer upgrades

Implemented locally behind TIMED_OFFER_UPGRADES_ENABLED, which defaults off. Scheduled annual checkout, verified source credit, wallet collection, admin external confirmation and audited credit corrections reuse the existing timed access paths. Disposable database and browser fixtures exercise the upgrade. Production configuration and staging provider checks remain separate.

- Upgrade audit added tampering, stale quote, revoked/reversed credit, forced rollback, cutoff, and accounting checks. Checkout shows remaining access and exact Tunis expiry. Hosted staging still needs a designated URL and synthetic access.

- Offer editor now displays the API validation reason inline, including incompatible timed terms and unavailable migrations.

- The offer calendar accepts a public source URL via Gemini URL Context, and the editor displays consecutive school years as YYYY/YYYY.

- Admin upgrade rules use an expandable source checklist with aligned controls and conditional deadline and partial-payment fields.

- Installment suggestions now display a French recovery message for plain-text gateway failures.

- Student offer cards now show a single checkout action. The scheduled checkout uses a centered responsive dialog and separates credit, due-now amount, and the remaining schedule.

### 2026-11-24 — Focused Zoom recording code audit and local validation

- See ZOOM_RECORDING_AUDIT.md for exact findings and safe activation plan. No application code/schema/production changes. Occurrence UUID is stored but matching uses meeting ID/time; lease ownership is not fenced; queue insertion is not atomic; activation diagnostics can misidentify request failures as missing migration; R2 deletion precedes DB commit.
- Executed zoom-recordings, session-manager and live-multi-audience suites: 29 passed, 0 failed/skipped, disposable PostgreSQL and local Chrome synthetic fixtures (360/390/1440). Zoom/R2 mocked; no live recording or production verification. Disposable PostgreSQL stopped afterward.
- Next: read-only Coolify/schema/webhook evidence; approve focused safeguards and any additive migration before implementation/activation. Existing preview/publish pipeline retained. Production readiness remains BLOCKED.

2026-11-24 final recovery-extension validation: 84 focused tests passed, zero failed/skipped (18.7s), disposable PostgreSQL and mocked Zoom/R2; Chrome 360/390/1440 including no-Zoom local refresh, on-demand discovery and Corbeille restore. Held migration 202611240002 not promoted. Full suite not rerun for extension; previous unrelated offer assertion remains. Disposable server stopped after tests; no deployment/live calls.

### 2026-11-24 — Local deployment commit prepared

- Owner approved promotion of exactly 202611200003_create_zoom_recording_imports.sql, 202611240001_zoom_recording_reliability.sql and 202611240002_recording_trash_retention.sql to database/migrations. SQL contents retained unchanged; startup runner will apply them on the next deployment. Imports flag does NOT disable migrations.
- Refresh-token migration 202611200001 and live-audience migrations 202611200002/202611200004 remain pending. Updated recording regression paths for promoted files; included all recording implementation/runtime/test files. No production access, migration execution, push or deployment.
- Production gate: backup, stop all old backend workers, deploy initially with ZOOM_RECORDING_IMPORT_ENABLED=false, verify schema/replays and then separately activate. Existing real Zoom/R2 validation and the previously documented unrelated offer-card full-suite failure remain outstanding. See ZOOM_RECORDING_IMPLEMENTATION.md.

Release packaging verification 2026-11-24: post-promotion focused suite 84 passed, zero failed/skipped (20.1s), with the actual startup migration runner against disposable PostgreSQL and synthetic Chrome. SQL checksums match the reviewed files; exactly three recording migrations promoted; refresh-token/audience pending files unchanged. Implementation was captured in concurrent local commit f3ad840; final packaging notes follow without rewriting it. No push/deploy/production execution.

### 2026-11-24 — Admin Zoom recording presentation refresh (local)

- Owner reports deployed manual occurrence discovery works. This local follow-up changes presentation only: selectable occurrence cards sorted newest-first, session/topic/date metadata, collapsed UUID details, chronologically numbered segment cards, HH:MM:SS durations, Mo/Go sizes, view types, statuses, summaries and selected-count import/publication actions.
- Byte-based progress uses existing bytes_transferred/file_size; unknown totals render native indeterminate progress. No automatic provider polling or additional per-occurrence Zoom calls. Corbeille is a compact native details section with a count from the existing local endpoint and unchanged restoration/48-hour rules. Manual uploads/external links/previews retained.
- New shared public/admin/js/recording-ui.js is loaded before the manager; manager JS v5/CSS v3. Discovery response forwards available topic/duration/count/size metadata only, uses actual session title as fallback, and reports MP4 format. No schema migration, worker/queue changes, credentials, deployment or push. Session times display in the platform Africa/Tunis timezone.
- Validation: see latest test result below. Synthetic desktop/mobile previews and API/security/concurrency regressions cover safe text, null metadata, occurrence selection, counts, measured/indeterminate progress, publication, retry, uploads and trash restore. Real production UI/provider behavior was not exercised by this task.

Recording UX validation 2026-11-24: final focused suite 86 passed, zero failed/skipped (20.3s), disposable PostgreSQL and mocked Zoom/R2. Synthetic Chrome 360/390/1440 validated occurrence cards, no raw UUID visibility, full-width desktop discovery, safe text, part summaries, selected import counts, progress, compact trash, manual uploads/external links and existing authorization/concurrency. Saved phone/desktop screenshots visually inspected. No production UI/provider testing, push or deployment; no new migration or worker changes. Full project suite not rerun; prior offer-card assertion remains outside this change.

### 2026-12-15 — Free session booking confirmation (local)
- Updated responsive campaign layout, official horizontal logo and free-event dialog. Account returns with reserver=1 now follow a confirmed reservation to /dashboard. The dashboard matches the exact ID against authenticated upcoming free sessions and consumes the confirmation once. Manual bookings without that flag stay on the campaign.
- Added booking-status retry, cleared withdrawn dates and removed the join action at session end. No schema or access changes.
- Chrome with mocked APIs checked 320–1440px, retry, selection among two sessions, reload and unknown ID. Next: run free-session-funnel.test.js with disposable PostgreSQL and Chrome, then verify a new account on staging before deployment.

### 2026-12-16 — Local dashboard greeting
Restored desktop greeting layout and full name with the blue gradient. Chrome checked at 1280, 1440, 360 and 390 px with a new QA student. Next, compare a returning student with progress before release. No deployment.

### 2026-12-16 — Dashboard language
Local Darija welcome and greeting with French actions. Nine welcome tests passed. Chrome checked new QA student at 360, 390, 1280 and 1440. Next check returning student copy with progress.

### 2026-12-16 — Returning student verified locally
French dashboard card, Darija popup retained. Disposable ensemble_qa_save16 student 2 has 8/10 synthetic lessons completed (no video files). Chrome verified 80% and Continuer at 360, 390, 1280 and 1440. Student 1 remains a new learner. Next review locally.

### 2026-12-16 — Responsive greeting
Dashboard CSS uses a dedicated Bugi column and container queries. Both QA students passed local Chrome geometry checks at 14 widths (320–1920) with normal and long mixed text. Next check on physical phones before release.

### 2026-12-16 — Entraînement local preview
Updated practice hero, solved ring and mode cards. Existing Studio importer published six Python activities in bac-info-local only on disposable ensemble_qa_save16. QA1 solved one, QA2 opened daily quiz. Chrome checked 320–1440. Four focused suites passed 30/30 on rerun. Watch intermittent XP celebration count (two vs one on first browser run). Next review local student UX. No migration or deployment.

### 2026-12-16 — Programme and achievement verification
Programme detail now highlights the first open unsolved exercise and progress. Fixed the practice-hub test expectation using daily quiz membership (wrong first answer may be outside the quiz). No XP logic change. Five suites 54/54. A local clone ensemble_qa_awards16 with seeded awards showed one and two successes respectively, all acknowledged once after reload. Temporary 4533 process stopped, main QA stays on 4530. Next review programme layout on a physical phone.

### 2026-12-16 — Connected programme path
Student path uses existing programme order and competency labels, with nonblocking suggestions and topic filtering. Studio bank now reads and saves per-programme sortOrder. No migration. Both local students opened exercise six out of order and filtered 6→3→6, widths 320–1440. Five regression suites 54/54 on rerun including admin save. Next investigate intermittent daily quiz resume timeout (test assumes at least three items, planner allows two).

### 2026-12-16 — Local release calendar
Pending 202612160001_learning_releases.sql applied only to disposable local QA and regression databases. Both QA students saw 6 exercises and were denied all 5 future Boucles exercises before and after restart. Four Tableaux drafts remain for testing. 55 focused tests passed including migration replay, separate audiences, concurrent confirmation and time boundary. Local Studio enabled on 4530. Before deployment review pending migration, coordinate gate-aware app rollout, and check shared programme targeting. No production change.


### 2026-12-17 — Free session access before email confirmation

Eligible signed-in students with complete profiles can claim their own guest quiz and reserve and join a free session regardless of signup source. This does not verify email. Paid live joining and offer purchases, upgrades and installment payments still require verified email. No migration required.
