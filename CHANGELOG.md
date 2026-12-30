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

« Mes séances » shows « Publier le replay » once a Zoom recording of the teacher's past session is on Synta: watch it, tick the parts, publish. Same handler as the admin (`POST /api/live/admin/recordings/publish`), so the replay keeps the session's access rule and the usual Zoom trash step. Recordings that match no session, deletion, retry, sharing and Zoom cleanup stay admin only. No migration.

## 2026-12-26 — Espace enseignant (migration approved)

A teacher account (`users.role = 'teacher'`) has its own space at /enseignant with two tabs. « Mes séances »: next session, list, create (single or weekly, Zoom room created automatically), start as host, postpone, cancel, files, replay. « Mes cours »: Synta Studio in teacher mode (chapters and their order, lessons, videos, mini-défis, files). The admin creates the account and ticks its courses in the new page Étudiants et enseignants → Enseignants (password, deactivation, audit log).

A teacher reaches only the courses ticked for them. Payments, offers, prices, publication, « aperçu gratuit », students, recordings and settings stay closed. A chapter also used in another course is read-only.

## 2026-12-26 — « Nettoyer Zoom » for every live at once (committed, not deployed)

Gestion des Séances Live has a « Nettoyer Zoom » button left of « Nouvelle Séance ». It checks every published Zoom replay (read-only), lists what is still on Zoom, and moves the ticked replays' files to the recoverable Zoom trash after one confirmation. Same per-file rules as before; unpublished lives are never touched. New `public/admin/js/zoom-cleanup.js`; it uses the two existing zoom-cleanup endpoints, which now also return `permitted` and `problem`.

« 0 sur 7 fichiers » came from the Zoom app: its token has no `cloud_recording:delete:recording_file:admin` scope (checked with the local credentials). The site now says so, with the steps, and stops at the first refusal. A scope added on Zoom works without a redeploy.

## 2026-12-26 — Cadeau du Nouvel An (migration approved, off by default)

A yearly pop-up on /dashboard: Bugi, fireworks drawing the year, a box to open. Each student opens it once per season and gets XP (100 by default) and a permanent badge « Nouvel An 2027 » in Mes succès. Paying students read a thank-you; free students get « Voir les offres ». No discount and no free session (owner decision). Closed without opening, it stays as a button on the dashboard until the end date. Admin → Gamification → Cadeau du Nouvel An: on/off, dates, XP and message per class and status, preview, results.

Same day, second commit, visuals only: a winter-night scene (new-year-gift.css/js). The year is made of light, streams into the gift and comes out as the badge; one achievement sound (learning-sounds.js, the student's choice respected); final actions « Merci Bugi ! » and « Découvrir les offres » (« Voir mon badge » for paying students). Default message is now « إن شاء الله عامك الجديد يكون مليان نجاحات! », still editable in the admin.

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

## Faculté profile

Hide lycée fields on university profiles and support reviewed licence changes with migration 202612220001.

## Student checkout and welcome

Green subscription buttons open manual wallet recharge when funds are missing. The checkout uses the wallet’s payment details and receipt workflow. Added locally hosted Cairo for Darja guidance in the checkout and welcome dialogs.

## Bugi tutoring

Added grade-specific Tunisian computing references, shorter Darja explanations and three exchanges of context. Faculté remains open across computing topics.

## Winter visual identity

Extended Hiver to the student catalog and welcome sheet. Added a removable scarf, mountain scenery and icy header accents. Preserved original Bugi artwork, mobile layout and reduced-motion support.

## Faculty courses

Added Faculté under Public cible, a shared searchable Licence picker, course filtering and labels in admin tools. Migration 202612210002 adds course-to-program links without reclassifying courses.

## Faculty offers

Admins can search and select several Licence programmes on a new, copied or existing offer. The offer list, checkout, linked unclassified courses and locked session suggestions use the saved student programme.

## Faculté registration

Added searchable Licence choices to signup and Google profile completion. Student profiles and the admin student list identify the chosen program. The catalog includes informatique de gestion, digital commerce and marketing.

## Per-date free session pause

Admin → Séances gratuites → Dates et réservations can pause each scheduled or live occurrence independently. Pause suppresses student discovery, booking, calendar, reminders and new joins. The campaign link, scheduled time, reservations, Zoom meeting and completed replays stay intact. The campaign link has its own activation control.

## Fix offer save « Montant invalide. »

Saving an offer with « Conditions existantes » no longer fails with « Montant invalide. » when the payment rules panel is open. An empty custom installment plan no longer validates the price. No schema change.

## Optional winter dashboard

Admin → Configuration controls the student dashboard only. The default is off. Migration 202612180003_winter_theme.sql creates the singleton setting. CSS snowfall respects reduced motion. No mascot assets changed.

## Short free replay links

Local only. Migration 202612180002_replay_links.sql reserves aliases for existing and future free shares. Admin edits and copies the link under Replays. Students share through the player. Verify clipboard and native sharing on a phone before rollout. No production changes.

## Free replay navigation

Dashboard cards open the course player for a published, visible linked course. Standalone recordings keep a widescreen dialog. Course previews allow only server-authorized free recordings alongside locked previews. No schema or entitlement changes.

## Free replays on the student dashboard

Added free replay targeting and sharing, a responsive dashboard library with recent recordings and Nouveau badges, and an in-page player with resources.

## External session replays — YouTube

Admin forms accept public or unlisted YouTube video links alongside Drive. The player recognizes watch, short links, Shorts, Live and embedded links. YouTube must allow embedding. Unlisted URLs can be shared. Local checks use synthetic links, with real playback still to check. The separate archive width test expects a 66rem cap while the page uses 100% width.

## 2026-12-17 — Free campaign class groups

Added independent class and section selections to free campaigns, including the editable Bac scientifique shortcut.

## 2026-12-17

Added opt-in, file-specific Zoom Trash cleanup after verified R2 publication, with partial failure feedback and no historical sweep.

### 2026-12-17 — Student profile completion

Require phone, class and section before student access. Show « Profil incomplet » in the admin list and preserve saved academic information during completion. Approved first-year changes use the existing common-core section.

### Free-session admin navigation

Restored page scrolling and added a student shortcut, roster counts and scrollable tables with sticky headings.

### 2026-12-16 — Free campaign audiences

Added editable section checkboxes and an optional Bac scientifique shortcut in the admin popup. An empty custom selection requires an explicit choice before saving.

### 2026-12-16 — Exercise scheduling release preparation

Promoted the scheduling migration into the startup inventory. Restored the Entraînement greeting, teal theme and compact progress summary while keeping the responsive exercise path and XP controls.

### 2026-12-16 — Local scheduling and campaign review

Refreshed Studio chapter choices before scheduling, cleared saved selections and guarded campaign details against out-of-order responses. Updated daily time-budget, booking confirmation and calendar timing regression coverage.

### 2026-12-16 — Ensemble checkpoint regression resolved locally

The old synthetic room-load-50 produced PostgreSQL 22P02 on the generated UUID column. Local fixtures now use UUID-backed practice_rooms with independent synthetic owners. No changes to application persistence, authorization or migrations. Relay regression passed including offline merge, two forced relay restarts, fresh second-client exact text recovery, stale writers, outage/retry and 10/25/50 rooms. Both Chrome tests passed including four-client convergence and Pyodide. PostgreSQL 18.6 restart preserved revision 12 and the snapshot SHA-256. Next step is separate hosted validation and safeguarding review before activation.

### 2026-12-11 — Free sessions: link sign-ups counted as new students

- A student who creates an account (e-mail or Google) from a free-session link is now recorded as « Inscrit via séance gratuite », and their booking counts as a new sign-up in the campaign's list.

### 2026-12-11 — Students list: who has an offer, call notes

- Each student shows « Abonné · <offre> » or « Sans offre », and a new filter « Avec offre / Sans offre (à appeler) » works with the other filters. The phone number is larger and opens the dialer.
- « Notes d'appel »: private admin notes per student (what was said on each call), with the latest note shown under the phone number. Migration `database/migrations/202612110001_student_call_notes.sql` (owner-approved 2026-12-11) is applied by the next deploy; until then the notes stay hidden.

### 2026-12-10 — Synta Studio and grouped admin menu

- New « Synta Studio » admin page: pick a chapter and see its linked courses, lessons, revision sheets, mini-défis and files, plus the training activities, code challenges and replays of those courses. Link, unlink, rename, create and delete chapters there.
- Training activities and code challenges can be created and edited from Studio, in the Banque d'activités editor opened in a dialog.
- Studio course pickers are split into « Cours » and « Formation », and every course shows its class, so same-named courses can be told apart.
- Mini-défi questions can show code in a code block (« Code affiché »), as in Entraînement, in the Synta Code Palette (keywords, functions, strings and comments coloured the same way in Python and algorithm).
- Mini-défi builder: one field per answer choice, and the right answer is picked from a dropdown of those choices.
- Mini-défi « Associer les éléments »: one row per pair in the builder, and optional wrong answers mixed into the student's list.
- Studio lists the chapter's lessons, each with its own mini-défis and documents; lessons are created and edited in a popup with drag-and-drop uploads and a progress percentage per file. The lesson tools are shared with Gestion des cours.
- The admin sidebar is grouped into Pédagogie, Séances, Étudiants, Commercial and Gamification.

### 2026-12-09 — Admin dashboard and live page layout polish

- The admin dashboard uses the full width, highlights next month's forecast with a breakdown bar, and shows session titles inside the calendar. The live sessions replay archive now fills the screen, with a tighter phone layout.

### 2026-12-09 — Admin planning dashboard

- Added month-by-month revenue forecasts, a calendar for upcoming classes, and an activity feed with alerts for registrations and offer purchases.

### 2026-12-09 — Published replays grouped by course

- The admin sessions page separates upcoming work from the replay archive. Published replays are searchable and listed under their linked courses and months.

### 2026-12-09 — Share a finished replay with additional courses

- Session details can share a private recording with additional courses and remove those shares later. The original meeting and resource permissions are preserved.

### 2026-12-09 — Course deletion and timed offer access in admin

- Review active students before deleting a course. Shared chapters retain their lessons and files through their remaining course links.
- Remove a timed installment offer’s access from the student record. The payment, receipt and payment reversal history stay visible.

### 2026-12-09 — Entraînement: finished sessions no longer come back as « Continuer »

- Back or forward onto a finished session's address returns to the hub. It no longer starts a new revision with « 0 sur 6 faits ».
- A session whose exercises are all answered (sheet closed before « Voir mon bilan ») counts as finished, so the hub offers « Réviser mes exercices ».
- A revision starts only when the student clicks. An unfinished session still resumes after a reload or navigation.
- « Défis de code » card: 16 px gap above it.

### 2026-12-09 — Security: production dependency updates (lockfile only)

- `npm audit fix --omit=dev --package-lock-only` in `backend/`, no `--force`, `package.json` unchanged, Express stays on 4.x.
- Updated: express 4.22.1 → 4.22.3, body-parser 1.20.4 → 1.20.9, proxy-addr 2.0.7 → 2.0.8, path-to-regexp 0.1.12 → 0.1.13, qs 6.14.1 → 6.16.2, ws 8.21.3 → 8.23.1, @aws-sdk/xml-builder 3.972.2 → 3.972.44.
- Supporting updates: @smithy/types 4.12.0 → 4.21.0, side-channel 1.1.1, side-channel-list 1.0.1, object-inspect 1.14.0, es-object-atoms 1.1.2.
- Removed: fast-xml-parser and strnum, no longer needed by the XML builder.
- `npm audit --omit=dev` before: 8 (2 critical, 4 high, 2 moderate); after: 0.

### 2026-12-09 — Replays: share a recording with several courses

- In Séances Live → Gérer la séance → Détails, an existing replay open to its course can now be linked to more courses, from any class or branch, without copying the recording or its resources.
- Replays restricted to an offer, chosen students or invitations keep a single course.

### 2026-12-09 — Profile menu: progression in the identity card; Entraînement hero without Mini Bugi

- Profile menu: the rank badge, level, XP bar and remaining XP now sit in the identity card. The row still opens « Ma progression ». The « Ma progression » heading is removed, and « Mes succès » moves to « Mon espace », after « Mes camarades ».
- Entraînement: the Mini Bugi illustration in the « À toi de jouer ! » hero is hidden for now, without leaving empty space. The asset is kept for a new design.

### 2026-12-09 — Catalogue: corrected « empty course » rule

- A course shows « Les leçons arrivent bientôt » only when it has no chapter and no published replay (BR-06a).
- Replay-only courses and courses whose chapters have no lesson yet show their normal card and action again.

### 2026-12-09 — XP economy migration promoted

- `202612100001_xp_economy_launch.sql` (SHA-256 `b29ca471…471a`) moved unchanged to `database/migrations/`. The next deploy applies it and turns on the launch economy.
- Test setups adapted.

### 2026-12-09 — XP economy migration fixed for the deploy runner (held)

- The promotion of `202612100001` was reverted (`9de4516`): its `DELETE FROM xp_levels` would have been refused by the deploy runner's safety guard, stopping the deploy.
- The held file now updates the level thresholds in place (sha256 `b29ca471…471a`). Its test now runs it through the real runner, including rollback and re-run checks.

### 2026-12-09 — Launch XP economy (code pushed; migration held)

- New level curve XP(L) = (L − 1)(L + 23), and ranks rebalanced (Apprenti at 8, Légende at 92). Same badges and labels.
- One-time discovery bonuses, 80 XP at most in total:
  - +20 for the first solved practice activity;
  - +15 for the first verified video;
  - +15 for the first mini-défi;
  - +30 for the first completed Quiz du jour.
- Bonuses are outside the daily caps, idempotent and safe under concurrency.
- Existing students are credited once from reliable evidence, with no catch-up celebrations. Held migration `202612100001_xp_economy_launch.sql`.

### 2026-12-09 — Entraînement: level-up celebrated once, in the session summary

- During an Entraînement session, XP, header progression, streak and successes update as before. The « Niveau N atteint » note no longer appears mid-session: the summary celebrates it once. A session left early still shows it once on the next page.
- `docs/learning-pilot/code-challenges-pilote-maj-numeric.json` updates only « Maximum de trois entiers » and « Somme des chiffres » to numeric comparison.

### 2026-12-09 — Code challenges: output comparison modes (local, not pushed; no migration)

- `evaluation.compare` can now be `lines-trimmed` (default, unchanged), `whitespace` or `numeric`.
  - Numeric accepts `print("Le plus grand est :", m)` but refuses several numbers, malformed or non-finite numbers, and outputs with no number.
  - One shared module, `public/js/code-output-compare.js`, is used by the browser verifier and the authoring/import validation.
  - Unknown modes are refused with a French error.
- Pilot file: « Maximum de trois entiers » and « Somme des chiffres » switch to numeric and show a one-line note under the statement. Already published copies change only after a « Mettre à jour le brouillon » re-import (or a Studio edit) and « Publier ». Earlier attempts keep their version.
- `docs/LEARNING_ACTIVITY_IMPORT_FORMAT.md` now documents `code_challenge` (§4.1). The Studio preview shows the mode.

### 2026-12-09 — Official learning sounds installed (local, not pushed; migration still held)

- The seven official Synta MP3s (`Synta_Official_Sounds_V3.zip`) are in `public/source/sounds/` and registered in `learning-sounds.js`. Nothing else changed: same service, priorities, volumes and « Sons » preference.

### 2026-12-09 — Phase 3D final adjustments (local, not pushed; migration still held)

- Compact streak popover: the flame beside the number and record, then the week, then one status line.
- A completed Quiz du jour counts for the streak as soon as its last answer is graded, even when every answer was wrong and the student does not go back to the hub.

### 2026-12-09 — Phase 3D UX and sound polish (local, not pushed; migration still held)

- New successes and ranks get one centered celebration with the official badge and « Continuer ». It shows right after the action, including in Code Pratique and both Focus Modes, and simultaneous unlocks share one card.
- XP rises as a small bolt from the header; a new streak day lights the flame. The XP toast is gone.
- Streak popover reduced to the flame, the number, the record and the week; the rule sits behind an (i) button.
- « Mes succès » is now a badge gallery with a details dialog.
- Learning sound service (`learning-sounds.js`): highest-priority-only, after actions only, with a « Sons » toggle in the profile menu. No audio file yet: official files are awaited.
- Fix: a direct « Défi de code » link loaded the challenge twice and could silently abandon « Vérifier ma solution » (the mobile test timeout).

### 2026-12-09 — Phase 3D: achievements, learning streak and header progression (local, not pushed; migration held)

- « Mes succès » (`/app/succes`): 7 achievements with the official artwork. Premier code is a personal, browser-checked milestone.
- Learning streak: Africa/Tunis days, current and record, last 7 days, encouraging messages only.
- Student header: the wallet balance is removed for everyone. Pilot students see XP and streak with popovers. The wallet page, checkout and balances are unchanged.
- Celebration: one note with the artwork for everything unlocked together; history is credited quietly.
- Held migration `202612090001_learning_achievements_streaks.sql`. Report: `docs/LEARNING_ENGINE_PHASE3D_REPORT.md`.
- Tests: the two Phase 3C suites now read the promoted `202612080001` from `database/migrations/`.

### 2026-12-08 — Code Pratique: split workspace and Focus Mode (local, not pushed)

- **Solo layout:** the editor sits over one Console / Tests / Variables panel. In a challenge, the statement is a resizable, collapsible column on the left. The catalogue opens as a drawer.
- **Controls:** maximize the editor, expand the console, reset the layout. Preferences are remembered.
- **Phones:** Énoncé / Code / Résultats views. Exécuter and Vérifier stay one tap away.
- **Focus Mode** (« Mode focus »): native fullscreen where allowed, otherwise an immersive mode. It hides the site navigation, also works in Ensemble, and keeps code, cursor, undo history, output and results.
- **Unchanged:** engines, verification, drafts, migration, XP. Report: `docs/CODE_PRATIQUE_WORKSPACE_REPORT.md`.

### 2026-12-08 — Phase 3C v1: « Défis de code » in Code Pratique (local, not pushed; migration held)

- New activity type `code_challenge`, authored with the existing bank and JSON importer. Students open « Défis de code » in Code Pratique Solo and from an Entraînement entry that follows the matière filter.
- « Vérifier ma solution » runs the tests in a terminable browser worker with pinned, vendored Skulpt 1.2.0 (checksums in `backend/public/js/vendor/skulpt/README.md`). Infinite loops, excessive output and missing input are stopped and explained. Results are history only: no XP, event or mastery.
- Held migration `202612080001_learning_code_challenge.sql` (type CHECK only). Four free pilot challenges in `docs/learning-pilot/code-challenges-pilote.json` (not published anywhere).
- Tests: `learning-code-challenges` 8/8 with Chrome; learning regressions green. Report: `docs/LEARNING_ENGINE_PHASE3C_REPORT.md`.

### 2026-12-08 — Dashboard: contextual free-session event card (local, not pushed)

- A compact « Événement spécial · 100 % gratuit » ticket under the welcome banner, only while a free session for the student's class is bookable, reserved or joinable (free and premium students). One action: reserve (same booking path as the popup), see details (free popup) or join. No session → dashboard unchanged.
- No new API, migration or dependency; same data as « À venir ».

### 2026-12-08 — Free session popup: special-event design (local, not pushed)

- Free-session popups (calendar/dashboard/reminder) get their own look: orange hero with Mini Bugi, « 100 % gratuite », date, j/h/min/s countdown, one main action and a discreet « Plus tard ». Premium and included popups unchanged.
- All popup countdowns show days and keep value and unit on one line (« 02 j 01 h 25 min 04 s »).
- Fix: a bookable free or locked premium popup no longer turns into « Séance terminée » after the background reminder refresh.
- Tests: free-session-funnel (popup at 320/375/390/1440 px, states before/after booking, join window, ended), live-discovery, calendar-design, important-popup, live-reminder — 34/34.

### 2026-12-08 — Free session: simple reservation with the student account (local, not pushed)

- Reservation no longer needs the quiz: `GET /api/session/member/booking`, `POST /api/session/member/book` (JWT identity, audience check, idempotent, no class change). No migration.
- Public `/session/<slug>` page redesigned as a mobile-first « ticket » (date, duration, Zoom, free) with Mini Bugi; states: visitor, reserve, reserved, joinable, other class, profile incomplete, no date. Visitors go through normal `/register` or `/login` with `next` and are booked on return. Quiz kept as an optional diagnostic for signed-in students; old guest results/e-mail links still complete.
- `/register` now honours a safe `next` (same `safeReturnPath` as login); login/register tabs keep it.
- Calendar/dashboard: « Gratuite » label, one-click booking in the calendar popup, « Gratuite · réservée » badge. Discovery offers each new date to past participants who have not booked it.
- The date saved in the campaign form is now published on the public page automatically (unless another valid date is already published).
- Sign-up reached from a free session uses a compact « Réserve ta place gratuite » form that fits on a phone screen (Google below the form).
- Tests: `free-session-funnel` 20/20 (new API + browser booking tests, legacy browser tests adapted), `live-discovery` updated; focused regression 111/111.
### 2026-12-08 — Entraînement by matière (local)

- `GET /api/learning/hub` returns `subjects`: per-matière plans for the existing « Matières & formations » matières, listed only when the student can open content there. Activities are deduplicated.
- Student page:
  - a compact matière filter (`?matiere=`);
  - « Mes matières », « Autres programmes » and « Programmes libres » sections;
  - completed states.
- Studio: a school programme requires an academic matière (enforced on the server), and a non-blocking warning flags a level mismatch.
- No migration. New test `learning-practice-subjects.test.js`.

### 2026-12-08 — Learning engine Phase 3B: « Quiz du jour » (local)

- New quiz card under the Entraînement hero, with three states: « C'est parti ! », « Continuer mon quiz » and « Quiz du jour terminé ! ». It is played in the Phase 3A session player.
- `dailyQuiz` and `tunisDay` in `practice-modes.js`: up to 5 activities and about 5 minutes, deterministic per student and Africa/Tunis day.
  - Priority: mistakes and never-tried activities, then the oldest revision. Formats are mixed.
  - Premium is never planned without the entitlement.
- `GET /api/learning/hub` now includes `dailyQuiz`: the selection comes from the state before today and the status from today's attempts.
- No migration and no XP change. New test `learning-daily-quiz.test.js`.

### 2026-12-08 — Learning engine Phase 3A: « Entraînement » practice hub (local)

- `GET /api/learning/hub` and the pure `services/learning/practice-modes.js`: quick session (unsolved first, mixed formats, about 10 minutes at most), competencies with factual counts, « Logique algorithmique » and « Trouve l'erreur » when there is enough content. Premium activities are never planned.
- Redesigned `/app/entrainement`:
  - progression hero (official rank badge, level, XP, Mini Bugi) and one recommended action;
  - mode tiles and programme cards;
  - a session player (steps, skip, leave/resume, summary) on the existing attempt endpoints;
  - amber « Pas encore » feedback for wrong answers.
- Fixed in passing: practice results were keyed by an id missing from the public activity view. The single-activity sheet had a URL fallback; sessions now remember the opened activity.
- New test `learning-practice-hub.test.js`. No migration, no XP change.
- Polish:
  - Mini Bugi has its own hero column;
  - the mobile hero is more compact;
  - the session modal has an adaptive height;
  - the summary celebrates level/rank progression once and acknowledges it, with no stacked toasts;
  - singular/plural copy is fixed;
  - inline SVG for the close button, mode icons and status marks, so they work without the icon CDN.

### 2026-12-08 — Phase 2 production verification and staff pilot plan (docs only)

- Production verified on `9b2bdc5`: Phase 2 code live and migrations applied; studio, practice, XP and quiz-grading flags off.
- `docs/LEARNING_ENGINE_PHASE2_PILOT.md`: verified state, read-only owner checks, the proposed pilot configuration (pilot list first), rollback, and the acceptance checklist. Not activated.

### 2026-12-08 — Promote Phase 2 XP migration 202612070001 (unchanged)

- Owner confirmed `202612060003_learning_core.sql` applied in production (2026-12-07 23:38:43 UTC) and authorized the promotion.
- `202612070001_learning_xp.sql` moved from `database/pending-migrations/` to `database/migrations/`, content unchanged (sha256 `b82b6f67…2d7b`).
- Tests: pre-Phase-1 fixtures exclude the XP file; `learning-xp` asserts the approved checksum.
- Release docs updated. Flags stay off; not pushed or deployed; no Phase 3.

### 2026-12-08 — Phase 2 approved; XP migration promotion pending a production check of Phase 1

- Docs only:
  - thresholds marked approved; lifetime XP after level 100 confirmed;
  - report §2.6: migration readiness (sha256, dependencies), the deployment sequence, the staff-pilot steps, and the known pre-existing and intermittent test failures.
- The migration stays in `database/pending-migrations/` until Phase 1 is confirmed applied in production.

### 2026-12-07 — Phase 2 owner review: accessible curve, Arabic ranks, total XP, pilot safety (local, migration held)

- Level curve `25·n + 2·n·(n − 1)`: L11 = 430, L91 = 18 270, L100 = 21 879. It is seeded in the held migration and stays editable in « XP et niveaux ».
- Arabic rank labels seeded: مبتدئ … أسطورة.
- Progression card:
  - shows total XP with the official bolt;
  - shows « Aujourd'hui : +N XP » instead of « N sur 150 ».
- Pilot safety: Phase 2 features with an empty `LEARNING_PILOT_USER_IDS` stay off unless `LEARNING_XP_ALL_STUDENTS=true`.
- Report §2.4–§2.5:
  - clarifications on the staging assertion, the +5 XP and the blank icons;
  - how achievements can use level and rank milestones.

### 2026-12-07 — Learning engine Phase 2: XP, levels and ranks (BR-36) — local, migration held, flags off

- XP for verified learning, each source rewarded once:
  - practice activities: 5, 10 or 20 XP by difficulty;
  - mini-défis passed 2 out of 3: 15 XP;
  - watched video lessons: 10 XP.
- Per-rule caps and a global cap of 150 XP per day (Africa/Tunis day). A cap never blocks learning.
- No backfill. There is no paid multiplier, and XP is private.
- Mini-défis can be graded by the server (`LEARNING_QUIZ_SERVER_GRADING`): the browser no longer receives the answers.
- Video watch evidence (`LEARNING_LESSON_EVIDENCE`).
- 100 levels in 10 ranks, seeded from the proposal, which awaits owner approval. Official rank, shield, bolt and level-up assets.
- Student side: « Ma progression » in the profile menu, a profile panel, a private history, and non-blocking toasts for XP, level-ups and rank-ups.
- Admin « XP et niveaux »: settings, rules, levels with an impact preview, rank labels, and audited adjustments and reversals.
- New: `services/learning/{xp,lesson-quiz-attempts,lesson-evidence}.js`, `routes/learning-xp-api.js`, `public/{css/xp.css,js/xp.js}`, `public/admin/pages/learning-xp.html` and `public/admin/js/learning-xp-admin.js`.
- Held migration `database/pending-migrations/202612070001_learning_xp.sql`.
- Tests: `tests/learning-xp.test.js`. Report: `docs/LEARNING_ENGINE_PHASE2_REPORT.md`.

### 2026-12-07 — Studio audience warning (R1); mini-défi answers graded by the server

- Studio: an activity with a school (« academic ») audience linked to an independent programme shows a non-blocking « À vérifier » warning in the editor (open, save, publish) and in the import report. Publication and import are still allowed.
- `POST /api/tracking/response`:
  - requires access to the lesson (preview or active enrollment): 403 without access, 404 for an unknown lesson;
  - validates ids and answers (400, never 500);
  - grades the answer on the server from the lesson's own questions (`services/learning/lesson-quiz.js`); the client's `isCorrect`/`pointsEarned` are ignored and `points_earned` is always 0.
  - `/api/tracking/position` validates the lesson id too.
  - Rows written before this date stay client-reported and untrusted.
- Tests: `tests/tracking-response.test.js` (new); R1 cases in `tests/learning-engine.test.js`.
- Docs: `docs/LEARNING_XP_THRESHOLDS_PROPOSAL.md` (100 levels / 10 ranks, simulations; awaiting owner approval).

### 2026-12-07 — Learning engine Phase 1 verified; migration promoted

- `database/migrations/202612060003_learning_core.sql` promoted unchanged from `pending-migrations/` (owner approval). Applied by the next deploy; learning flags stay off by default.
- Fix: deleting a matière still used (course links, learning programmes/competencies/activities) answers 409 instead of 500 (PostgreSQL 23001 now mapped).
- Tests: timed-offers fixture matches production (`users.email_verified`); course-catalog and session-compat inventories updated for the promotion; four new learning-engine checks (timed grant revoke/expiry, class change, account deletion, matière 409).
- Docs: `docs/LEARNING_ENGINE_PHASE1_REPORT.md` (verification, failures, staging, rollout, rollback, GO/NO-GO) and `docs/LEARNING_ENGINE_PHASE2_PLAN.md` (plan only).

### 2026-12-06 — Learning engine Phase 1: programmes, activity bank, Studio, JSON import/export, « Entraînement » (BR-35, TASK-029)

- New held migration `database/pending-migrations/202612060003_learning_core.sql` (14 additive tables, immutable versions/attempts/events). Not applied anywhere.
- Services `backend/services/learning/` (9 server-graded activity types, flags, Studio, import/export, practice) and routes `routes/learning-api.js` (`/app/entrainement`, `/api/learning/*`) and `routes/admin-learning-api.js` (`/api/admin/learning/*`).
- Admin « Banque d'activités » and « Programmes & compétences » pages: filters, keyset pagination, bulk actions, JSON editor with student preview and « Tester la correction », versions, history, import dry-run/import/export/template.
- Student « Entraînement » page: programmes, join/leave, activity sheet as a history entry, locked premium items with « Découvrir l'offre ».
- Shared edits:
  - `listAdminActions` filters by subject;
  - `attachUserProfile` sets `profile.learning`;
  - sidebar entry is conditional;
  - dashboard nav is probed;
  - `server.js` mounts the routes and feature-gates the new admin files.
- Off by default: `LEARNING_STUDIO_ENABLED`, `LEARNING_PRACTICE_ENABLED`, `LEARNING_PILOT_USER_IDS`.
- No XP, rank, challenge or achievement. No dependency, no bundler.
- Tests: `tests/learning-types.test.js` (9) and `tests/learning-engine.test.js` (19, PostgreSQL 18 + Chrome). Full suite 2026-12-06: 383 tests, 371 pass, 12 fail — the same 12 pre-existing failures as before the change (course-catalog, profile-menu-browser, session-migration-compatibility, sidebar-rail-browser, timed-offers).

### 2026-12-06 — Premium lives visible but locked; free sessions to book (BR-17)

- New `GET /api/live/discover` (`services/live-discovery.js`, JWT, students only, `Cache-Control: private, no-store`):
  - locked premium sessions: upcoming, for courses the student's catalogue shows them (class/branch, multi-class), that `liveSessionAccess` does not open, each with the active offers targeting the student that would open it;
  - free campaign sessions they can still book, linking to the public `/session/<slug>` page.
- Visibility never grants access: no Zoom link, join path, replay or resource is returned; descriptions are stripped of links and meeting codes (`publicDescription`); `/session/:id`, `/join`, replays and resources are unchanged and still 404 for locked sessions. Private sessions (per-student audience, invitation-only OR sessions) stay hidden; a locked session with no buyable offer is hidden.
- `/api/live/upcoming` now tags each joinable session `access: 'included' | 'free'`. The live reminder popup keeps reading `/upcoming` only, so locked sessions never trigger reminders.
- Session popup (`live-session-popup.js`, `popups.css`): « Premium » / « Gratuit » / « Inclus dans ton offre » chip; locked → lock, short explanation and « Découvrir l'offre » (several offers listed when several apply); free campaign → « Réserver ma place ». No « Ajouter au calendrier » for sessions the student cannot join yet.
- Dashboard: upcoming list shows joinable sessions first, then discovered ones with a « Premium » lock or « Gratuit » badge (rows open the Calendar on that session); helpful empty state linking to the courses. Calendar: locked events in grey with a lock, free ones in green; « Prochaine séance » counts only included sessions.
- Offers page: `/app/offers?offer=ID` scrolls to and highlights that offer (`focusRequestedOffer`).
- Welcome sheet main button: first lesson → else « Réserver ma séance gratuite » → else class courses; « Voir les prochains lives » only when a session exists for the student.
- AGENTS.md conflict: purchase CTA in Dashboard/Calendar was explicitly requested by the owner; it is contained in one helper (`pathLink`, `/app/offers` and `/session` paths only).
- Tests: new `tests/live-discovery.test.js` (database double); `student-welcome.test.js` updated; DB suite `live-multi-audience.test.js` gains a discovery subtest (free, paid, invited, expired students, private and course-only sessions, expired/inactive offers, 401, no leaks, 404 on join). Harness fix: `security.test.js` and `live-multi-audience.test.js` were missing `services/live-attendance.js` since commit 66ec04f.
- No migration, no dependency.

### 2026-12-06 — « Bienvenue » sheet refinement (premium onboarding pass)

- **Fix (eligibility):** the first lesson must be one the lesson access check opens: a free preview lesson (`is_preview`) or an enrolled course. A course flagged `is_free` without enrollment no longer counts, because its lessons answer 403 until the student enrolls.
- Content order:
  - class pill (« 2ème Informatique »);
  - « Bienvenue Melki ! », with the first name capitalised for display only (`displayFirstName`);
  - subject line (« Prêt à progresser en informatique ? … »);
  - lesson card with « Ta première leçon », the title, « Accès gratuit » (or « Dans tes cours » when enrolled) and a chevron;
  - « Commencer ma première leçon → »;
  - discreet links: « Poser une question à Bugi » and « Essayer Code Pratique » (Informatique branches only, `welcomeTrack`), and « Explorer mon espace » (closes the sheet).
- Bugi link: opens Code Pratique with Bugi's conversation open, through a one-shot `sessionStorage` flag `synta:open-bugi` (`openQueuedBugi` in `pages/code/index.ejs`, same handoff style as course `.py` files).
- Layout:
  - Flying Bugi is 23% larger on desktop (212px), 168px on phones and 148px at 360px or less.
  - The card is centered together with the mascot. The overlay is navy at 45% with a 2px blur.
  - Content scrolls inside the sheet on short screens, so Bugi is never clipped. Safe areas and `dvh` are respected, with a `vh` fallback for iOS 15.
- Motion: backdrop 200ms, card 300ms, Bugi diagonal fly-in 550ms, then a 5px hover over 3s. Everything is off under reduced motion, and the buttons are usable immediately.
- Main button: the brand orange deepened (`#f2700f → #d9560a`) at 19px bold, so white text keeps ≥ 3:1 contrast. The light `#ff7b1a → #ffa500` gradient fails with white text.
- Behaviour:
  - No duplicate history entry.
  - Links pop the sheet's entry before navigating, so Back from the lesson doesn't hit a stale entry.
  - Focus returns to the dashboard heading. The lesson card is mouse/touch only (`tabindex=-1`), and keyboard users use the button.
- Proposed, HELD: `database/pending-migrations/202612060002_welcome_dismissed.sql` (`users.welcome_dismissed_at`) for an « already closed » flag per account. Not applied and not used.

### 2026-12-06 — « Bienvenue » sheet for new students (activation step 1)

- `/dashboard` opens a welcome sheet for a student whose account is under 14 days old and who has not opened a lesson yet (`services/student-welcome.js`, BR-02).
- It shows the flying Bugi (`public/source/flying-bugi.webp`, cape, gentle up-and-down hover that is off under reduced motion), « Bienvenue {prénom} ! », the student's class, and ONE first lesson they can really open, with the orange « Commencer ma première leçon » and « Voir tous mes cours ». With no open lesson: « Voir les cours de ma classe » and « Voir les prochains lives ».
- Layout: bottom sheet on phones, a centered card on wider screens (`public/css/welcome-sheet.css`). Behaviour is in `public/js/welcome-sheet.js`: closes with ×, Escape, a tap outside, or Android back (a history entry is pushed while it is open), and is remembered per browser.
- No migration. Database errors hide the sheet and never fail the dashboard.
- Tests: `tests/student-welcome.test.js` (database double), added to `npm test`.

### 2026-12-06 — Sign in without confirming the e-mail first

Owner decision: the confirmation step was losing new students (they registered, never confirmed, and could not log in again).
- `POST /api/auth/register` now signs the student in right away, and the sign-up page goes straight to the dashboard. `POST /api/auth/login` no longer refuses unconfirmed accounts.
- New guard `requireVerifiedEmail` (`services/account-status.js`) answers 403 `EMAIL_NOT_VERIFIED` on money actions:
  - `/api/purchase/course` and `/api/purchase/offer` (wallet and timed offers);
  - offer-upgrade confirm and installment payment;
  - wallet deposit requests (`POST /api/user/transactions`).
- Price quotes stay open.
- `GET /api/live/:id/join` shows a French notice for unconfirmed students, except for free-session campaign lives.
- New « Confirme ton e-mail » banner on app pages (`partials/header.ejs`, `public/js/email-confirm-banner.js`, `public/css/email-confirm-banner.css`). It is one slim line (≈52px): « Confirme ton e-mail pour acheter et rejoindre les lives. », a « Renvoyer » button and a close button that hides it for the session. Phones show only the title and buttons. `attachUserProfile` now exposes `emailVerified`.
- Tests: fixtures that buy, deposit or join a live now create confirmed students. Added a new security test, and the free-session login test now expects 200.

### 2026-12-06 — « Activité de l'étudiant »: lives, replays, e-mail confirmation

- New migration `202612060001_live_session_activity.sql` (additive table `live_session_activity`; runs on the next deploy).
- Joining a live through Synta's « Rejoindre » button (`GET /api/live/:id/join`) records a `join` row. Starting a replay records a `replay` row through the new `POST /api/live/:id/replay-view` (auth + live access required). Logic is in `services/live-attendance.js`: fire-and-forget, and skipped until the migration is applied.
- `public/js/replay-player.js` reports the replay on first playback (`<video>`) or on open (Drive/YouTube/Vimeo). Calendar and course pages pass the session id.
- Admin popup (`admin/pages/students.html`, `services/student-activity.js`) now shows:
  - an « E-mail confirmé / non confirmé » badge, with a warning when the e-mail is not confirmed;
  - a « Dernier live » stat;
  - a « Séances live récentes » list (Rejoint / Absent / En cours / Non suivi, plus « Replay vu »);
  - « Live rejoint », « Replay » and « Inscription » events in the timeline.
- Students list: a red « E-mail non confirmé » badge under the e-mail, plus a new filter « Tous les e-mails / E-mail non confirmé / E-mail confirmé ». It uses `verifiedFilter` on `GET /api/admin/students`, which now also returns `email_verified`; any other value gets a 400.

### 2026-12-04 — « Bientôt disponible » teaser courses

- A published course with no lesson, quiz or live session yet now shows in the catalogue as a teaser: full-colour card with « Bientôt disponible », a « Les leçons arrivent bientôt » footer, no link, no button. Teasers are placed after the ready courses in each section. The card becomes a normal one by itself when the first lesson is added; no admin setting and no schema change (`public/js/courses.js`, `public/css/courses.css`).
- A direct link to such a course shows « Bientôt disponible » in the chapters panel instead of a blank page (`public/js/course-details.js`, `course-details.css`).

### 2026-12-04 — Content-Security-Policy in report-only mode

- New `middleware/contentSecurityPolicy.js`: a `Content-Security-Policy-Report-Only` header on every response, covering the sources the site uses:
  - Turbo/Pyodide on jsDelivr, CodeMirror and Font Awesome on cdnjs, Google Fonts and sign-in, Skulpt;
  - YouTube-nocookie, Vimeo and Drive replays; R2 links;
  - the collaborative relay and runner when configured.
- Also sets `object-src 'none'`, `base-uri 'self'` and `frame-ancestors 'self'`.
- Browsers block nothing; they report.
- Server-rendered pages get a nonce kept per browser (httpOnly cookie `synta_csp`), so Turbo page changes keep the same one. Every inline `<script>` in the EJS views (head, sidebar, free-session page, Code Pratique) carries it, and `<meta name="csp-nonce">` is added for Turbo.
- `'unsafe-eval'` and `'wasm-unsafe-eval'` are allowed only on `/app/code-pratique` and `/pyodide-runner.html` (Skulpt and Pyodide).
- New `POST /api/csp-report` (`routes/csp-report.js`):
  - accepts both report formats;
  - limited to 120 reports per 10 minutes per IP and 16 KB bodies;
  - logs each distinct violation once, without query strings;
  - answers 204.
- Tests: `tests/content-security-policy.test.js` (added to `npm test`).

### 2026-12-04 — Profile page (« Mon profil ») account pass

- The empty « Calendrier » box is now a next-session card linking to `/app/calendar` (from `/api/live/upcoming`: « En direct maintenant », relative day in Africa/Tunis time, or « Aucune séance prévue »).
- The « Progression » placeholder circles are replaced by real figures from `/api/user/stats` (courses opened, lessons completed, overall progress bar); one line keeps the future badges/rank/XP slot.
- New « Compte et sécurité » section: « Changer mon mot de passe » sends the existing reset link to the account email (`/api/auth/forgot-password`, 429 handled), and « Se déconnecter » logs out from the page.
- « Enregistrer » stays disabled until the name or phone changes; Enter saves; toasts restyled. `profile.js` rewritten without debug code.
- Phones show identity, then the next session/progress, then the form. `logout()` messages are now French and the redirect waits 600 ms instead of 2 s (`user.js?v=20261204-logout1` on every page).

### 2026-12-04 — Security quick wins (audit points 1–3)

- Removed `GET /api/offers/:offerId` and `GET /api/enrollment/offers`: public, unused, and they exposed every offer and course column (inactive offers, unpublished courses). README updated.
- Password minimum raised from 6 to 8 characters for new passwords (registration, password reset, free-session account, admin reset) through one shared rule, `utils/passwordPolicy.js`; register/reset/session forms, hints and client checks say 8. Existing passwords are unaffected at login.
- Request bodies limited to 1 MB instead of 50 MB on every route. Only deposit requests (receipt photos ≤ 20 MB) and admin requests carrying an admin token accept up to 28 MB (`middleware/bodyLimits.js`); the parser now runs after session renewal. Oversized API requests answer 413 « La requête est trop volumineuse… ».
- Tests: `tests/security-quick-wins.test.js` (added to `npm test`); `tests/security.test.js` loads the new password module.

### 2026-12-04 — Wallet page (« Mon portefeuille ») balance-first layout

Student wallet (`/app/paiement`), no API, schema or payment-flow change (same `POST /api/user/transactions` deposit request, still credited only by an admin). Order is now: navy balance card (page h1, « Solde disponible » from the server-rendered profile balance, pending deposit requests « X DT en cours de vérification (N demandes) », primary « Recharger mon solde » opening the existing dialog) → « Comment recharger » (three numbered steps) and the three accounts with their logos (D17 with QR code, Carte E-Dinar, Virement bancaire) → « Achats d’offres » (hidden while the student has none) → « Historique ». Copy: « Nombre » → « Numéro de téléphone » / « Numéro de carte », « Compte »/« Nom » → « Titulaire », « 1 / 1 de 0 » → « N opérations » (hidden at 0), empty history in the page font without column headers, table « Référence » / « Moyen de paiement » (requests filed without a method show « Non précisé »), dialog « Recharger mon solde » / « Envoyer la demande » and a toast that says the balance is credited after verification. 44px copy buttons; numbers never wrap; Inter font dropped for Tajawal like the other pages. The static « Paiement en ligne » tile (no instructions behind it) was removed. Recharge dialog redesigned: close button, large amount field with « DT » inside (accepts « 25,5 »), a styled receipt picker (photo preview, « Retirer », JPG/PNG/WebP/GIF/AVIF ≤ 20 MB checked before upload, PDF/HEIC refused with a clear message) instead of the browser's « Choose File », orange primary « Envoyer la demande » + quiet « Annuler »; it stays open while sending (« Envoi en cours… ») and shows server errors inline (e.g. the 1500 DT maximum) without losing what was typed; Escape, the backdrop, Tab trap and Android/browser Back (one history entry while open, course-player pattern) close it; phones keep the bottom sheet with a grip. Files: `views/pages/wallet/index.ejs`, `public/css/paiement.css`, `public/js/paiement.js` (v9), `public/js/offer-purchase-history.js` (v3), `views/partials/head.ejs`.

### 2026-12-04 — Calendar agenda pass (desktop + tablet)

Student calendar (`/app/calendar`), no API or schema change. Title « Calendrier des séances », counts « Aucune séance / 1 séance / N séances cette semaine ». New agenda rail (`.calendar-rail`): a navy « Prochaine séance » / « En direct » card (relative day + time, course · duration, live countdown refreshed every 30 s, « Voir la séance » / « Rejoindre la séance » opening the existing popup, « Revenir à cette semaine » when the session is in another week); ≥1200px it sits right of the timetable with a « Cette semaine » list grouped by day; 700–1199px the card sits above the day list. Desktop timetable: 60px per hour (was 90), opens on the pending sessions (or the next one, or 17:00) instead of the morning, overlapping sessions cascade instead of splitting into slivers, short sessions keep a one-line title, orange « now » line on today. Empty week (desktop): a centred card explains it and jumps to the next session's week. Phones unchanged except the empty day, which now offers « Prochaine séance : … » to jump there. Files: `public/js/calendar.js`, `public/css/calendar.css` (AGENDA PASS block), `views/pages/calendar/index.ejs`, `views/partials/head.ejs`, `tests/calendar-design.test.js`.

### 2026-12-04 — Mobile course catalogue, « Mes cours scolaires », Study Mini Bugi

Phones only (desktop ≥600px, course page and learning workspace unchanged): two compact cards per row from 300 to 599px (at 320: 144px cards, 14px titles, meta ≥11.5px, 44px actions, tighter padding/gaps), one card per row only on fold-type screens under 300px; 16:9 pictures kept full card width; summaries hidden on phones (still clamped to three lines in the markup, shown again from 600px); smaller status pill, subject, two-line title box, progress, counts (« 1 live » instead of « 1 séance live » in two columns) and a bottom-aligned 44px action (« Découvrir » / « Revoir » in two columns, full text kept for screen readers); section title, level and count kept on one line (level visually hidden under 360px, the banner chip already names it). Section rule: the first section is always « Mes cours scolaires » + level with school courses only; owned trainings stay in « Autres formations » (first, with their « En cours » pill) instead of renaming the section « Mes cours ». Banner: the owner's Study Mini Bugi (`public/source/study-mini-bugi.webp`, 395×440, 37 KB, transparent, master `source/study-mini-bugi-original.png`) replaces the old robot on all widths, integrated like the dashboard's Hello Bugi: same navy → teal gradient, plus a turquoise « reading light » halo centred on him and a faint warm glint at the book; desktop he is sized from the banner (room above and below, banner ≈164px at 1920, search pulled toward him); phones keep the banner compact (≈175–180px, about a fifth of the screen, owner request): level chip, title and search only (subtitle from 600px), Bugi in the top-right beside the title with his feet fading behind the search field. Tests: `tests/course-catalog.test.js` is now in `npm test` and checks 1280/390/320 (3+ / 2 / 2 columns, hidden summaries, 44px actions, section title). Files: `public/css/courses.css`, `public/js/courses.js` (v14), `views/pages/courses/index.ejs`, `views/partials/head.ejs`, `BUSINESS_RULES.md`, `package.json`, tests.

### 2026-12-04 — Course catalogue and course page design evolution

Visual evolution only; sections, audience filtering, access rules, purchase flow and the learning workspace are unchanged. Catalogue (`/app/courses`): compact navy banner in the dashboard's gradient family (≈150px from 1100px wide, never taller on large screens) with wording per learner (academic: level chip « Bac Informatique », « Tes cours et formations »; independent: « Apprentissage libre », « Apprends à ton rythme »); search moved into the banner (beside the message on desktop); Tajawal like the dashboard; section title + level + count with that section's own filters underneath (navy active chip, 36px with a mouse, 44px on touch); wider container (1560px, up to 5 columns at 1920); cards with a light ownership pill (dot colour = state), subject cover when a course has no picture, sentence-case subject line, two-line title and summary, progress (orange, green when finished), only non-zero counts (« 7 séances live » instead of « 0 live »), one action (orange Continuer/Commencer, green « Revoir le cours » when finished, outline « Découvrir le cours »), no appended arrows; phones get content-height cards. Course page (overview only): counts as numbers with dividers, neutral progress box with the orange bar, brand-coloured buy button, navy/orange tabs, navy number for the open chapter and a short open animation, replay list with turquoise accents and sentence-case status, Ressources as file rows. All overview rules are scoped (`.course-hero`, `.course-content-tabs`, `#chapters-panel`, `#live-panel`, `.resource-format-list`); the player, its outline, replay picker, Code Pratique and PDF tabs are not restyled. Mascot slot ready for the Study Mini Bugi (old robot stays until the owner supplies the art); the Code Pratique assistant icon (`/source/icons.jpg`) waits for the new Mini Bugi profile image. Files: `views/pages/courses/index.ejs`, `public/js/courses.js` (v13), `public/css/courses.css`, `public/css/course-details.css` (appended block), `views/partials/head.ejs` versions.

### 2026-12-03 — Student dashboard design evolution

Visual and layout evolution of `/dashboard`, no new sections, data or business logic. Navy welcome banner with Bugi as the one bold element, real course progress (« 43 % · 3 / 7 leçons », or « N leçons à découvrir » before the first lesson), Tajawal for the whole page, two content-fitting columns from 1280px (no more stretched empty cards), stats as large numbers with dividers, replay rows with a video-shaped play button and two-line titles, turquoise date blocks for upcoming sessions, today in navy in the calendar, empty states that explain what will appear, Accès rapide as a list (desktop) / 5-icon app row (phones), press/hover feedback, reduced motion respected. Dashboard overrides removed from `styles/student-ui.css` (rebuilt). Files: dashboard EJS/JS/CSS, student-ui source + build, head.ejs versions.

### 2026-12-03 — Personalized course catalogue + admin « Public cible » (migration held)

Student « Cours » page reorganized by relevance instead of ownership: « Mes cours scolaires — Bac Informatique » (every course for the student's level, owned and available in one grid), « Développe tes compétences » (general training; « Explore nos formations » for independent learners), « Autres cours » (unclassified courses + owned courses outside the current level, access kept). Hardcoded category chips removed; each section builds its own filters (« Toutes les matières | Algorithmique | STI », « Toutes les formations | Marketing | … ») from the courses shown; search works across sections without refetching; empty sections hidden. Cards, badges, progress, thumbnails, banner and purchase flow unchanged. Visibility is server-side (`services/course-catalog.js`) for the list and the course page. Admin course editor: « Public cible » (Cours scolaire = several levels + matière, Formation libre = several training categories, À classer), « Gérer les matières / catégories », « Public cible à classer » status filter and a per-row audience line. New: `database/pending-migrations/202612030001_course_catalog_audiences.sql` (held), `services/course-catalog.js`, `routes/admin-course-categories.js`, `public/admin/js/course-audience.js`, `tests/course-catalog.test.js` (11 checks: migration safety/idempotency, constraints, admin API + real admin UI, multi-level matching, independent learners, owned vs available, access preservation, profile change, desktop/mobile Chrome). `tests/security.test.js` gets the new module in its route dependency map. Same day, admin aligned on the new structure: new « Matières & formations » page (create/rename/delete matières and training categories, link each matière to the classes where it is taught, filter by class); the course editor only offers matières taught at every ticked level (server-checked: STI cannot be used for Bac Sciences unless linked); old « Catégorie » field hidden after the migration (value kept); « Niveau » renamed « Difficulté »; list filter « Public cible » (scolaire / formation / à classer / matière); Classe/Branche filters use a classified course's own levels. Migration file extended with `course_subject_levels` (still held, never applied outside tests).

### 2026-11-30 — Admin « Activité de l'étudiant » popup (no schema change)

New action button (chart icon) in Admin → Étudiants opens a read-only popup: last activity, lessons completed, courses, and the 30 latest events (sign-ins, lessons with progress, course opens, course access, purchases, deposit requests, Bugi questions grouped per hour without their text, level change requests). `GET /api/admin/students/:id/activity` (requireAdmin) in new `routes/admin-student-activity.js` + `services/student-activity.js`; sources whose table is missing are skipped. Tests in `academic-requests.test.js` (12/12) + admin page suites 49/49.

### 2026-11-30 — FIX (outage): restored applied migration 202611300003

Production 503: `202611300003_user_last_active.sql` had been edited after it was deployed (b7db519 → e02fc3b), so the runner refused to start. Restored byte-for-byte (a24bc6e); the backfill moved to new `202611300004_backfill_last_active.sql`. Rehearsed on a disposable database: b7db519 OK → e02fc3b fails exactly like production → fixed inventory applies only 202611300004 → repeat run applies nothing. Rule: never edit a committed migration.

### 2026-11-30 — « Demander un changement » (class/branch reviewed by an admin) + admin « Dernière activité »

Students request a class/branch change from the profile (selects unlock only while writing the request, optional message); nothing changes until an admin accepts it in the new « Demandes de changement de niveau » panel of the admin students page (Accepter / Refuser with optional reason, Historique). Approval updates `users.class/branch`, notifies the student and writes `admin_audit_log` in one transaction; one pending request per student, withdrawable, max 5 per 30 days. Admin students list: « Dernière activité » column (En ligne / il y a … / date) and filter (activité récente, en ligne, 24 h, 7 jours, inactifs 30 jours). New: migrations `202611300002_academic_change_requests.sql`, `202611300003_user_last_active.sql`; `routes/academic-requests.js`, `services/academic-requests.js`, `services/activity.js`, `public/js/academic-request.js`, `public/admin/js/academic-requests-admin.js`; test `tests/academic-requests.test.js` (10/10, API + Chrome). Full suite 322/322 (PostgreSQL 18.6 + Chrome). Follow-up the same day: « Dernière activité » back-filled in migration 202611300003 from existing activity and falls back to the sign-up date (no more « Aucune activité »); « Changer d’avatar » on the profile identity card opens the avatar section on the first tap on phones (`profile-tabs.js` v2 intercepts same-page links that Turbo handled without a hashchange). Suite 324/324. Later: opening a live join link (`/api/live/:id/join`, own auth guard) also records activity; `touchStudentActivity` can no longer throw on an unexpected database client.

### 2026-11-30 — Profile page redesign (identity card + tabs)

`/app/profile`: identity card (large avatar, name, @pseudo, « Bac Informatique » chip, « Membre depuis », « Changer d’avatar »), quick facts (« Mes cours » = courses the student can open now, calendar link) and a reserved « Progression — bientôt » slot for the future gamification phase. Sections become tabs — Informations / Avatar (personal avatars) / Camarades — that are real links (`#account-settings`, `#mon-avatar`, `#camarades-profile`), so each switch is a history entry (Android back) and existing deep links (`#camarades-privacy`, `#camarades-avatar`) open the right tab. Desktop: 300px left column; phones: identity, tabs, then facts. Form in two columns on ≥640px. New files `public/css/profile.css` (plain CSS, no Tailwind rebuild) and `public/js/profile-tabs.js`; `pages.js` adds the two read-only stats (failure hides them). No schema or API change. Tests: personal-avatars (new tab/layout/back assertions), social-profile-browser (opens the Camarades tab); full suite 312/312 with Chrome + PostgreSQL 18.6.

### 2026-11-30 — FIX: courses added to a monthly/annual offer reach existing buyers

Bug: a course linked to a timed (monthly/annual) offer after a student bought it stayed locked for that student, because timed grants keep a course snapshot (`offer_access_grant_courses`) and only legacy offers were back-filled. `POST /api/admin/courses` now also adds the course to every non-revoked, non-expired grant of each linked offer and writes the matching `timed_access_only` enrollment (same shape as purchase). Additive, idempotent, no schema change. To repair students already affected: open the course in admin and save it again. Display: class + branch now read « Bac Informatique » (no « · ») in the profile menu, Camarades cards, profile preview and dashboard. New test in `timed-offers.test.js`; timed-offers + security + shared-course 59/59; profile/social browser suites 58/58.

### 2026-11-30 — Multiple courses per live session / replay (migrations promoted with owner approval)

`202611200002_extend_live_session_access.sql` and `202611200004_live_session_multi_audience.sql` promoted unchanged to `database/migrations/` (applied at next deploy; existing sessions stay `legacy`). Enables the existing OR mode: one live can target several courses, offer optional; any student with access to one selected course or offer can join and watch the replay. `POST /api/live/replays` accepts `courseIds` (several courses, `any_selected`, transactional, idempotent); « Ajouter un replay » shows a course checklist when the mode is active (`historical-replay.js?v=2`). Tests moved to the promoted paths, production-ledger expectations updated, new multi-course replay test. Live/migration DB suites 67/67 (PostgreSQL 18.6, disposable).

### 2026-11-30 — Admin « Créer une séance »: class labels on offers and courses (UI only)

Offer options read `[Bac · Info] <titre> — Mensuel/Annuel · prix DT` (`target_classes`/`target_branches`, `access_mode`, « désactivée » when inactive), sorted by class. Course options show the classes inherited from the offers that include them (`… — Bac + 2ème · 2 offres`, or « aucune offre »). Same labels in the multi-course/offer pickers and extra-offer checkboxes. Titles wrapped in Unicode isolates so Arabic titles keep the label order. No backend, schema or access-rule change. File: `public/admin/pages/sessions.html`. Checked with sample data in the static preview; not tested against a live admin session.

### 2026-11-30 — Profile page: « Mon avatar » moved to the right column (UI only)

« Mon avatar » merged with the profile-picture card in the right column (≈ 60/40 on desktop, stacked on mobile): large preview, roomier avatar grid, clearer selection, full-width orange save button. Shared picker reused; no backend, schema or variable change. Tests 40/40.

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

### 2026-11-29 — Android compatibility guidelines (docs)

Documented the future Google Play app (PWA + Trusted Web Activity): compatibility rules in AGENTS.md, ANDROID_PWA_COMPATIBILITY.md and deferred TASK-028. No code change.

### 2026-11-29 — Code Pratique Together Phase 4C (local only)

Added the compact Solo/Ensemble selector and local collaborative rooms, Camarades invitations, participant management, private Variables and personal copies within the existing Code Pratique workspace. Added a pending room migration and disposable PostgreSQL/Chrome coverage.

### 2026-11-29 — Code Pratique Together Phase 4B (local)

- Promoted the reviewed username skeleton index unchanged and updated the migration runner rehearsals.
- Added a loopback-only synthetic collaboration prototype with CodeMirror 6, Yjs, Hocuspocus, binary PostgreSQL checkpoints, optional IndexedDB recovery and an isolated Pyodide worker.

### 2026-11-29 — Profile menu redesign and Camarades navigation (local)

Light, sectioned student profile menu with identity header, deep links to the avatar picker and privacy settings, incoming-request counter without extra requests, keyboard and mobile support; Camarades removed from the sidebar. profile-menu-browser 11/11; full regression 293/293 on the second run (first run 290/293: intermittent free-session-funnel and learning-player browser waits, both passing 3/3 alone); handover in DEVELOPMENT_HANDOVER.md. No commit, push or deployment.

### 2026-11-29 — Social migrations promoted; Camarades page, connection workflow and admin moderation (local)

Promoted both social migrations unchanged (applied at next deploy). New /app/camarades page (lists, discovery, search, profile sheet, full connection workflow, block/report, presence, notification links), admin moderation page with audited, confirmed sanctions, look-alike username protection (+ held unique index migration), free avatar categories. Fixed report-queue pagination duplicates and a stale dialog-close race. full regression 282/282 twice on PostgreSQL 18.6 + Chrome (student-social 46/46, camarades-browser 18/18, social-profile-browser 17/17, avatar-admin-browser 8/8; free-session-funnel and videojs-mobile passed both runs). No commit, push or deployment.

### 2026-11-29 — PostgreSQL 18.6 validation, Camarades profile and shared avatar component (local)

Held social migrations verified on PostgreSQL 18.6 (no change needed). New optional Camarades onboarding and profile settings on /app/profile, avatar picker, shared avatar component (header, profile, notifications), atomic onboarding privacy settings, avatar-image rate limit, image-hash avatar URLs. Fixed double-encoded social-api.js error text. Full regression 262/262 on the final run; two earlier full runs each had load-sensitive 10 s browser waits time out in untouched suites (free-session-funnel, videojs-mobile) that pass alone. No commit, promotion or deployment.

### 2026-11-28 — Social hardening, current-role admin checks, avatar administration UI (local)

Acceptance revalidation with row locks; explicit notification projection with social redaction; requireAdmin and the admin page guard read the current DB role/status; held migrations revised (octet_length checks, content-addressed avatar keys). New « Gestion des avatars » admin page (bulk upload with bounded concurrency, idempotent retries, previews, filters, pagination, safe deactivation). Fixed offers carousel rapid-tap desync (offers.js?v=25) and the live-multi-audience test harness stub. Full regression 243/243 (PostgreSQL 17.6 + Chrome). PostgreSQL 18.6 not yet verified. No commit, promotion or deployment.

### 2026-11-28 — Student social infrastructure Phase 1A (local, disabled by default)

Added opt-in student profiles, centralized eligibility, one-row-per-pair connection state machine (auto-accept of reciprocal requests, silent decline with 30-day cooldown, stale pending after 30 days), blocking, reporting, admin moderation, approximate PostgreSQL presence, admin-managed R2 avatar catalog, durable PostgreSQL rate limits, admin audit log foundation (TASK-010) and notification integration. Two held migrations (202611280001, 202611280002) — not promoted. Fixed BUG-008 (server-side admin page guard). Flags off by default; production additionally requires SOCIAL_PRODUCTION_ACK. Tests: tests/student-social.test.js 32/32 on disposable PostgreSQL 17.6. Full regression (npm test list, PostgreSQL 17.6 + Chrome, --test-concurrency=1): 211 tests, 207 pass, 4 fail, 0 skipped. The failures are live-multi-audience (missing lesson-thumbnails stub, already documented) and the timed-offers 320px Chrome layout assertion (+2 parent tests). Both reproduce on an untouched copy of HEAD b010970; timed-offers passes 17/17 when run alone on the current tree. Synthetic plan check (20,000 students, 40 courses, local laptop, not a capacity claim): discovery ~13 ms median, connection list ~3.5 ms. No deploy, commit or production change.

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
### 2026-11-27 — Lesson thumbnails from the lesson videos (dashboard « Continuer l’apprentissage »)

Dashboard lesson cards now show a frame of each lesson video instead of a blank/grey box. Frames are captured in the ADMIN browser (no server video processing, no ffmpeg): a random non-black frame (15–75 % of the video) is drawn to a canvas and saved as a ≤512 KB JPEG at the fixed R2 key `lesson-thumbnails/<lessonId>.jpg` (no schema change). Captured automatically after « Ajouter/Remplacer la vidéo » (from the local file), per lesson with the new « Nouvelle miniature » icon, and for existing videos with « Créer les miniatures manquantes » in the programme modal — those two need the R2 bucket CORS to allow GET from the admin origin (uploads already need PUT). New service `services/lesson-thumbnails.js`; new routes `GET /api/content/lesson-thumbnails?ids=` (authApiMiddleware, enrolled/preview lessons only, read-only — does not log lesson access), `GET /api/admin/lessons/:id/video-url`, `POST /api/admin/lessons/:id/thumbnail-upload-url`, `POST /api/admin/lessons/thumbnail-status` (requireAdmin). Removing a video keeps stored objects (existing rule); its frame is no longer served. Dashboard only applies an image once it has loaded (frame → course image → illustrated placeholder), which also fixes the grey cards caused by a course image that failed to load. Tests 52/52 incl. new `tests/lesson-thumbnails.test.js`; security test harness gained a stand-in for the new service. Not verified against real R2 (local stack has none).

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

### 2026-11-26 — Code Pratique beside the lesson video; icon-only lesson buttons

Lesson buttons are now icons with their name on hover. A « Code Pratique » tab (and the resource code button) opens the Code Pratique editor itself beside the video, in cinema mode on desktop, so students can watch and code on the same page; the editor is reused through an embed mode, ready for another language later.

### 2026-11-26 — Refresh keeps the lesson; player no longer jumps while loading

The open lesson is now in the URL (`?id=…&lesson=…`), so refreshing reopens the same course and lesson at the saved position; a missing course id falls back to the last course opened on the device, and the legacy `/course-details.html` redirect keeps its query string. The video frame is a fixed 16:9 box, the loading message is an overlay inside it, and the browser's native controls no longer flash before the player skin appears.

### 2026-11-26 — Course player fits the screen (front-end only)

On desktop the lesson page now fills the screen without page scrolling: the lesson and the chapter outline scroll independently, the outline stays fully visible, the video is sized to the screen height, and on wide screens the Aperçu/Ressources card sits beside the video. Phone and tablet layouts are unchanged.

### 2026-11-26 — Course player focus layout (front-end only)

- `/app/course-details` lesson view: app menu as a remembered icon rail, one header row (Retour au cours · Chapitre · name), title + « Leçon n / total », Précédent / Passer au quiz / Suivant row, Aperçu / Ressources tabs with labelled actions, sticky outline with course progress, « En cours » state, empty circles, compact ⚡ mini-défi badges, cinema mode, next-lesson overlay, per-lesson « Reprendre à », smaller video shade and the play shortcut hint in the native tooltip. No API/database change. Course/player/security tests 50/50.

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

## 2026-11-26 — Independent free campaigns and preserved public links (local only)

Retained unlimited per-class campaigns and existing admin/quiz/Zoom flow. Added authoritative Google onboarding via shared profile saver, read-only targeting, complete open-profile validation, held immutable slug aliases, temporary canonical redirects and rename-safe guest drafts. Focused 68 passed; full regression 150 passed /0 failed /14 skips. No alias/funnel promotion, push or production change. See FREE_CAMPAIGN_FLEXIBILITY_IMPLEMENTATION.md.


### 2026-11-26 — Security batch finalization

- Migrations 202611260003 and 202611260004 promoted (owner approval); not run in production.
- Bugi: 15 questions/day with a Bugi offer (3 free), shared platform budget with priority for Bugi-offer students, graceful Gemini quota handling.
- Deactivated students lose access to every authenticated page and API immediately.
- New payment receipts get a random file name and only the storage key is saved (no public link is generated); students no longer receive receipt locations. Not private by itself: if public access is enabled on the R2 bucket, a receipt is still reachable by anyone who obtains its address. Bucket and folders unchanged; stronger receipt privacy is a follow-up.

### 2026-11-26 — Financial-history protection, deposit limits, Bugi daily quota

- Admins can no longer hard-delete a student with a balance, debt or payment history; a « Désactiver le compte » option (held migration 202611260003) blocks sign-in and spending while keeping all records.
- Deposit requests: max 1500 DT, two decimals, max 5 pending per student, validated method/reference/description, duplicates refused; parallel submissions cannot bypass limits. Admin confirmation shows the amount to credit.
- Bugi: 3 questions/day, 30 with an active offer including « Tutorat Bugi »; enforced before Gemini, failed answers free, Tunis-midnight reset; remaining count shown in the drawer (persistence: held migration 202611260004).
- Investigated, unchanged: receipt storage URLs and the disabled Content-Security-Policy (report to owner).

### 2026-11-26 — Password reset by email (BUG-006)

- Students can reset a forgotten password from « Mot de passe oublié ? »: branded email with a button and link (valid 1 hour, single use), new-password page, and a "password changed" security notice.
- Any password change (reset or admin) logs the account out of every device. No database migration needed.

### 2026-11-26 — Student UX fixes: staying signed in, join link, proxy-aware rate limits

- Promoted (owner approved) `202611200001_create_refresh_tokens.sql` to `database/migrations/`; session renewal activates after the next deploy. Students stay signed in until 30 days without a visit, and at most 90 days after signing in (was 14 / 30).
- Live join link redirects signed-out/expired students to login and back to the session in the calendar instead of returning JSON 401.
- Production defaults `trust proxy` to 1 hop when `TRUST_PROXY_HOPS` is unset, so login rate limits apply per student rather than to everyone behind the proxy.

Final repeat evidence: non-browser suite 159 tests /143 passed /2 failed /14 skipped; failures were one exact five-minute join-boundary assertion plus parent, while isolated live suite passed 17/17 and full Chrome run passed that case. Full Chrome run remains 164 /163 pass /1 intermittent Video.js speed failure; isolated Video.js rerun passed 1/1. Compatibility suite 10/10, original CHECK conflict absent. These intermittent results remain explicit NO-GO risks; no player/join logic or security assertions changed. See SESSION_MIGRATION_COMPATIBILITY.md.


Validation update for the compatibility fix: final full PostgreSQL+Chrome run 164 tests /163 passed /1 failed /0 skipped. All former migration failures pass. Remaining intermittent Video.js speed assertion passed on isolated rerun (1/1); precise cause unproven, player code/tests unchanged. Dedicated compatibility 10/10, corrected replay-management fixture/browser 5/5. Keep production NO-GO pending this test classification, schema evidence and hosted staging. No production changes.

### 2026-11-26 — Session migration compatibility corrected locally; production NO-GO

The conflicting direct-course CHECK is replaced by an exact-hash-pinned compatibility SQL at the original dependency position. Original 202611250002 SQL/checksum and existing ledger rows remain unchanged. Fresh/unapplied databases use a compatible bootstrap; already-applied originals receive constraint-only repair. OR relationship triggers and student authorization remain unchanged. No held migration promoted.

Owner supplied the production ledger: all 20 filenames/checksums match local source, including original free campaigns and custom installments. Production therefore needs only the constraint repair, not a repeated bootstrap/backfill. Missing pending ledger entries do not prove physical schema absence; deployment still requires schema verification, staging and approval.

The former 14 live failures are resolved in local regression. See SESSION_MIGRATION_COMPATIBILITY.md for final test results, supported ledger states, safe sequencing and rollback. Original BROKEN notes below are historical. No production SQL, push or deployment. TASK-FREE-FUNNEL compatibility coding completed locally; remaining work is authorized staging/promotion review.

### 2026-11-26 — Free-session funnel: implemented locally; production NO-GO

Guest-first French quiz, private immutable server-scored attempts, verified email/Google result recovery, exact-date reservations and admin occurrence/reuse controls implemented in existing pages. Historical memberships, paid rights, profiles and acquisition sources preserved. Unverified Google email linking blocked.

Owner approved database/pending-migrations/202611250004_free_session_funnel.sql for local implementation/testing only. Applied/repeated with actual runner on disposable PostgreSQL; remains HELD, not promoted. No new dependencies/environment variables, production SQL, commit, push or deployment.

Validation: focused integration/security/readiness/browser run 70/70; final affected funnel rerun 11/11. Chrome public 320/375/390/430/768/1440px; admin 360/390/1440px. Mocked email/Google/Zoom and synthetic data only. Full final regression: 145 tests, 117 passed, 14 failed, 14 skipped.

BROKEN: remaining 13 live leaf failures plus parent trace to the existing free-session/multi-audience constraint conflict. Existing any_selected rows can block the free migration, or valid creation fails afterward. Do not waive security assertions or rewrite applied checksums. Next TASK-FREE-FUNNEL: approve ledger-aware compatibility repair, rehearse combined manifest, then separately authorized hosted provider validation. See FREE_SESSION_FUNNEL_IMPLEMENTATION.md.

## 2026-11-25 — Custom installment amounts and automatic deadline buffer (local only)

- Existing offer editor gains independent custom 2/3-payment plans and automatic/manual dates.
- Exact totals/minimums constrained in PostgreSQL; price and rules can save atomically. New quotes fingerprint policies; existing financial schedules stay unchanged.
- Automatic annual deadlines respect a one-calendar-month collection buffer; late purchases require full payment with explicit reconfirmation.
- Additive migration 202611250003 validated on disposable PostgreSQL. No deployment or production data changes. See CUSTOM_INSTALLMENT_VALIDATION.md for results and baseline failures.

## 2026-11-25 — Premium calendar refinement

- Refined desktop weekly timetable, header, event cards and scrolling; preserved and polished mobile date selector/daily agenda. Added keyboard date controls and data-driven lifecycle labels.
- Reused existing authorized refresh for changed sessions without new polling. Existing popup/join/replay/resource flows preserved. No database changes. 62 affected tests passed with eight-width browser validation.

## 2026-11-25 — Add professional popup icon accents

- Added small decorative SVG icons and orange accents to the existing LIVE popup without changing layout, text or actions. Existing responsive browser tests pass.

## 2026-11-25 — Shared popup design and automatic LIVE reminders

- Reused calendar event popup across student pages with compact horizontal countdown and shared reschedule-card styling. Preserved manual calendar/replay/resource actions.
- Unified joining at five minutes using server timestamps. Added browser-persistent upcoming/LIVE phases, same-origin tab coordination, critical-dialog deferral and status refresh. No schema changes.
- 60 affected tests passed, including disposable PostgreSQL and six-width browser checks. No production action.

## 2026-11-25 — Important session-change popup and automatic migration verification

- Added persistent, independent popup acknowledgments to existing reschedule notifications and a responsive, accessible modal with calendar navigation.
- Approved additive 202611250001 migration is now in the automatic deployment directory. Reused ledger/checksum/locking runner; blocked common destructive SQL and sanitized failure logs.
- 56 affected tests passed on disposable PostgreSQL and synthetic Chrome. No production action.

## 2026-11-24 — Refine notification dropdown

- Added compact category icons, cleaner flat rows, French timestamps and responsive panel styling. Simplified reschedule notification copy for existing and new messages.
- Removed visible Tunis timezone annotations across app/admin while preserving timezone calculations. Safe text rendering and read/navigation functionality retained. Two focused regressions pass; browser visual checks pending.

## 2026-11-24 — Fix unnecessary Zoom read dependency during rescheduling

- Rescheduling standalone meetings now uses direct Zoom PATCH; shared recurring meeting schedules remain local. Added safe actionable French errors and structured diagnostics. Five focused mocked regressions pass. No production operation.

## 2026-11-24 — Finish live sessions and edit replay titles

- Added Terminer la séance in existing manager Details, independent of nominal ending time. Completed sessions close platform joins and unlock replay editing immediately.
- Enabled upcoming session metadata editing; future time changes retain the dedicated reschedule workflow. Zoom recordings and manual publication pipeline unchanged. Five focused mocked regressions pass; full integration/browser checks pending.

## 2026-11-24 — Reschedule upcoming sessions

- Added admin reschedule form in the current session popup, Tunis date/time handling, stale-edit protection and deduplicated in-app notifications for eligible students. Existing Zoom meeting identities, recurring dates and replay pipeline preserved.
- Local mocked regression passes; PostgreSQL/browser validation remains blocked by local runner restrictions. No production operation or migration.

## 2026-11-24 — Edit imported replay details and remove finished sessions

- Enabled the existing replay metadata editor for finished Zoom sessions, including multiple associated courses. Preserved recording identity, selected offers and invitations.
- Finished-session removal now hides the session/replay locally without depending on Zoom availability or deleting original video files. No database migration.

## 2026-11-24 — Refine admin Zoom recording UX

- Replaced raw UUID selection with chronological occurrence cards and collapsed technical details. Added shared safe segment rendering, HH:MM:SS duration/size summaries, selection counts and measured/indeterminate progress.
- Made Corbeille compact/collapsible while preserving restore/retention. Existing upload, link, preview, retry and publication actions retained. No schema or import-worker changes, provider polling, push or deployment.

## 2026-11-24 — Prepare Zoom recording deployment commit

- Promoted only the three reviewed recording migrations, preserving SQL bytes/checksums. Updated regression paths and packaged existing runtime/admin recovery/retention implementation.
- Refresh-token and audience migrations remain pending. No push, deployment, production database changes or activation.

## 2026-11-24 — Event-driven recording search and retained Corbeille

- Added Rechercher sur Zoom with automatic exact occurrence lookup, ambiguous selection, safe MP4 metadata and selected import; no provider polling. Actualiser stays local.
- Added minimum 48-hour soft deletion, local restoration and deletion audit history through held additive migration 202611240002. No deployment or production changes.

## 2026-11-24 — Fenced Zoom recording imports and explicit review

- Added durable occurrence associations, per-claim fencing/keys, transactional multi-segment intake and admin review for every new import. Existing published replays and Zoom originals retained.
- Added recoverable deletion intent, completed-transfer reconciliation, safe redirect/DNS handling, expired metadata refresh, accurate readiness diagnostics and exact-UUID selected historical recovery in the existing admin popup.
- New additive migration 202611240001 remains held for review; no production migration, deployment or credential changes. Full-suite results and activation instructions: ZOOM_RECORDING_IMPLEMENTATION.md.

## 2026-11-23 — Restore 90% lesson completion tracking

- Mark native lessons complete at 90%, coalesce repeated saves, retry failures and refresh course/sidebar checkmarks, chapter counts and progress only after success. Reuse existing authorized API; player design unchanged.
- 37 targeted browser/security/player regressions passed, zero failed/skipped. No migration or deployment.

## 2026-11-23 — Video.js mobile-first player replacement

- Replaced hand-maintained controls with pinned self-hosted Video.js 10.6.0, retaining native video identity, progress/resume, quiz flow, resources and provider embeds.
- Added mobile sizing/visibility refinements, library touch gestures and speeds through 1.75×, caption controls and official orientation-controller cleanup. Native controls remain a library-load fallback.
- Versioned vendor assets cache immutably; no build tool, schema, production migration or deployment. Final affected suite: 44 passed, zero failed/skipped. Native fullscreen/physical rotation require device validation because available headless Chrome rejects fullscreen.

## 2026-11-23 — Educational video player and quiz flow

- Added custom native-video controls, click-to-play fallback, paused next lessons and local replay resume while preserving Drive embeds and page layouts.
- Linked quizzes open at native lesson end; correct answers advance after feedback, incorrect answers wait for Continue. Timer cleanup prevents duplicate navigation.
- 39 affected security/API/browser regressions passed with disposable PostgreSQL and 1440/390/360px Chrome checks. No deployment or migration.

## 2026-11-22 — Course copy and clearer offer selection

- Added reviewed draft-course settings copy, class/branch badges in linked offers, and existing-offer dropdown filtering with audience labels. Chapters remain explicitly outside the copy and can be reused through the chapter manager.
- 35 targeted security/browser tests passed, including same-name offers and desktop/mobile copy saves. No deployment.

## 2026-11-22 — Simplify admin Courses and Offers management

- Added persistent class/branch/search/status filters, course offer/category selection, counts, reset and clear audience labels within existing pages. No student-access or database changes.
- Verified actual desktop/mobile admin navigation, filters and retained actions; 36 targeted tests passed. No deployment.

## 2026-11-22 — Remove thumbnail proxy bottleneck

- Supersedes buffered thumbnail delivery with direct R2 signed downloads. Cache image responses and redirects for 23 hours within a 24-hour image-only signature. Keep protected-media expiry unchanged. 35 targeted tests passed, including Chrome cache reuse. Live R2 latency not measured; no deployment.

## 2026-11-22 — Course thumbnail browser caching

- Serve course thumbnails at stable authenticated URLs with private 24-hour caching and ETags instead of expiring R2 redirects. Verified repeat desktop/mobile navigation avoids a second R2 read; 34 relevant tests passed. No deployment.

## 2026-11-22 — 14-day inactivity policy

- Revised normal session renewal from 48 hours to 14 days at owner request. Existing 30-day cap and revocation remain. All 35 targeted authentication tests passed locally; no deployment.

## 2026-11-22 — Session renewal reliability

- Normal renewal uses a 48-hour inactivity window; preserve the 30-day cap and short admin impersonation sessions.
- Clear stale Turbo expiry countdowns and diagnose missing renewal storage. Added real HTTP/PostgreSQL and browser tests. Production migration/deployment remain unapproved.

## 2026-11-22 — Orange annual subscription badge

- Matched the annual badge to the monthly style in orange, with school year and configured inclusive access cutoff. Badge-only change verified on desktop/mobile.

## 2026-11-22 — Consolidate monthly offer badge

- One blue monthly subscription badge combines access duration and manual renewal, replacing the duplicate notice. Desktop/mobile verified; no checkout or pricing changes.

## 2026-11-22 — Remove local video compression

- Removed the local compression tools, jobs and temporary outputs at the owner’s request. Original recording preserved and checksum-verified; media folder remains excluded from Git/Docker. No production changes.

## 2026-11-22 — Limit dashboard replay list

- Show only the most recent accessible replay on the dashboard instead of five; retain all replays within courses. Verified renderer and unchanged empty/error states. No deployment.

## 2026-11-22 — Show locked historical replays

- Show course-wide historical replay metadata to catalogue viewers instead of hiding the Replays tab when unenrolled. Paid playback and files remain protected; individually restricted sessions are excluded. Full suite: 88 passing; desktop/mobile checked. No migration or deployment.

## 2026-11-22 — Add dated historical replays

- Add old Drive or uploaded recordings with original Tunis dates, course association and teaching files, without scheduling Zoom. Reuses protected replay/resource APIs, adds retry identity and responsive popup. Full suite: 88 passing; final browser checks passed. No schema changes or deployment.

## 2026-11-22 — Lesson preview switch

- Added a simple free/paid switch per lesson using existing preview permissions and admin API, with immediate save and failure recovery. Browser checks passed at desktop/mobile widths. No database changes or deployment.

## 2026-11-21 — Compact session actions and plain course previews

- Course cards strip Markdown into normalized plain text, clamp to three lines and reserve consistent description heights. Complete safe formatting remains on details.
- Added gear/green host/red delete icons to admin session cards, including completed sessions. Existing cancellation protects source files and removes student session access after confirmation.
- Full regression: 86 passed, no failures/skips; mobile and desktop browser checks passed. No deployment.

## 2026-11-21 — Safe course description formatting

- Render bold, italic, paragraphs and lists using an attribute-free sanitized Markdown subset; preserve original descriptions and plain-text compatibility.
- Added short course-card previews, complete course-details formatting and admin field guidance. Desktop/mobile and XSS regression checks pass; full suite: 86 passed, no failures/skips.

# CHANGELOG.md — Synta Academy

## 2026-11-21 — Admin live-session management

- Added a responsive session management dialog with Replays, Ressources and Détails tabs, retaining existing recording and upload APIs.
- Added replay replacement confirmation, source visibility, private admin previews, file downloads and accessible dialog behavior.
- Fixed old Zoom segments being attached after manual replay replacement. All 84 local regression tests passed.

## 2026-11-21 — Multiple audiences for live sessions

- Implemented searchable course/offer selections and individual session invitations with server-side OR authorization and legacy compatibility.
- Added session replay/file access through the Calendar for invited students, without enrolling them in paid courses.
- Validated pending migrations and 82 automated tests using disposable local PostgreSQL and synthetic external services. Production activation remains held.

## 2026-11-20 — Drive replay frame

- Fixed viewport-sized iframe minimum height cropping embedded replays and added Drive media permissions.

## 2026-11-20 — Student desktop calendar

- Added a seven-day desktop timetable with hourly lines and overlap placement while preserving the mobile day view.

## 2026-11-20 — Contact navigation

- Removed the empty standalone Contact page and its student navigation entry. Contact links now target the public footer’s social links, and previous URLs redirect there.

## 2026-11-20 — Mon Portefeuille redesign (uncommitted)

- Transactions show as a table on wide panels and as cards on phones and narrow layouts, with no sideways scrolling. The add button moved into the history header.
- Achats d’offres: one card per purchase with a status badge. The installment button is 44px tall.
- Accounts sit beside the content from 1200px, with the D17 QR code beside its details.
- The deposit popup is styled with classes, closes with Escape, shows validation errors inline and is a bottom sheet on phones. Its request and the installment payment are unchanged.

## 2026-11-20 — Cours pages redesign (uncommitted)

- Course list: compact cards on phones and a grid on larger screens, "Mes cours" and "Découvrir" groups, progress on each card, and the course initial when there is no thumbnail. The banner no longer overlaps the mascot.
- Course page: numbered chapters with lesson counts and progress, a readable category name, and a sticky course card on wide screens. The inline styles moved to `course-details.css`.
- Lesson and replay players: the title, a clear "Terminer & suivante" button and the files sit in one card under the video. The current lesson is highlighted in the chapter list. Fixed the stretched replay title.
- Quiz popup: the timer line stays at the top, joined by a countdown that turns red in the last 15 seconds, step progress, A/B/C/D answers with right and wrong marking, a fixed check button, and a score ring. It opens as a bottom sheet on phones.
- Phone pages no longer stretch inner sections to full screen height.

## 2026-11-20 — Calendar responsive layout (uncommitted)

- Phones show a week strip with distinct day labels and the selected day's sessions, instead of three stacked week buttons and a clipped week.
- Tablets, older square screens and desktops show the whole week as rows, so session titles stay on one line.
- Opening a date from a link highlights that day, and changing weeks keeps the same weekday selected.

## 2026-11-20 — Dashboard responsive redesign (uncommitted)

- Fixed the mobile dashboard rendering 815px wide and cut off. It is now one clean column on phones, a balanced two-column grid on tablets and older 4:3 or 1:1 screens, and two independent columns on wide desktops.
- All content kept. Larger tap targets, lighter replay buttons, no hover jumping, a scrollable chapter stepper centered on the current chapter, and styled empty states.
- App pages now fill the screen exactly on phones (`100dvh`, no 10px gap under the 60px phone header), including Code Pratique.

## 2026-11-20 — Live sessions: multiple offers, individual access, automatic Zoom replays (uncommitted; migrations held)

- A live session can accept several offers, and the admin can invite individual students without a purchase. Until held migration `202611200002` is applied, access stays exactly as before.
- Students no longer receive the Zoom link in page data. « Rejoindre » opens `/api/live/:id/join`, which checks access and the join window (10 minutes before the start until the scheduled end) on the server.
- Zoom cloud recordings are imported automatically into private R2 after `recording.completed`:
  - A single segment is published straight away.
  - Several segments wait for the admin, who chooses what to publish (shown as « Partie 1 », « Partie 2 ») and can delete unwanted segments from R2.
  - Failures retry automatically or with « Réessayer », and imports resume after a restart.
  - Zoom recordings are never deleted.
  - This needs held migration `202611200003` and `ZOOM_RECORDING_IMPORT_ENABLED=true`.
- The replay player fetches a fresh private link automatically when one expires.
- Verified with fake Zoom and fake R2 on disposable PostgreSQL 17.6: 71/71 unit and database tests, 20/20 API end-to-end checks, 19/19 browser checks at 360, 390 and 1440 px, plus restart recovery.

## 2026-11-20 — Launch fixes (feature freeze)

- Wallet history lists each money movement once; course and offer purchases are no longer repeated from enrollments.
- Removed three publicly downloadable scratch files, including an old events file containing past Zoom links.
- The admin payments page shows older « approved » deposits as « Confirmé » instead of « Rejeté ».
- Hid the synthetic XP, levels and badges on the dashboard and profile. The course page now labels its counter « Replays » and no longer shows a hard-coded language.
- Verified the launch flow end to end on a disposable PostgreSQL 17 database (36/36): registration, offers with several courses, chapters, video replays and quizzes, wallet purchase, targeted Zoom sessions on the Dashboard and Calendar, and admin–student sync.

## 2026-11-20 — Automatic session renewal (Batch 2B)

- Students stay signed in while they keep using Synta. The session ends after 7 days without a visit, and always 30 days after signing in. An expired access token is renewed on the next page or API request, with no dialog or reload.
- Refresh tokens are now random values stored only as SHA-256 hashes in the new `refresh_tokens` table, and each one works once. Reusing an old token ends every session from that sign-in; logout revokes the session on the server.
- Session cookies use `SameSite=Lax`, so links from WhatsApp or email keep students signed in.
- Refresh tokens from before this release are accepted once and converted, so the release logs nobody out. Admin "log in as student" sessions do not renew.
- New migration held in `database/pending-migrations/202611200001_create_refresh_tokens.sql` (additive) so deployments cannot apply it. Renewal activates only after the owner moves it into `database/migrations/`; until then, sign-in works as before with one-hour sessions.

## 2026-11-20 — Session expiry and recovery (Batch 2A)

- Students whose session has ended are sent to `/login?next=<page>` with a French notice and return to that page after logging in with email, Google popup, or Google on iPhone/iPad. Destinations are limited to `/dashboard` and `/app/...`.
- While studying, an expired session opens one « Session expirée » dialog instead of silently failing or redirecting. A banner warns 5 minutes before the end. Lesson-progress and quiz-answer saves that failed are replayed once after re-login.
- `/login` and `requireAuth` now share one token check, so they can never redirect a student back and forth. Old login redirects in the catalog, offers and wallet no longer pull the student off the page.
- Unchanged: token lifetimes, cookie flags and signing. Session renewal is still pending approval (roadmap P0-4).

## 2026-11-20 — Student experience audit and quick wins

- Audit: added `docs/SYNTA_PLATFORM_AUDIT.md` and `docs/STUDENT_UX_ROADMAP.md`.
- Live sessions stay listed on the dashboard and calendar until their scheduled duration ends. Students can join 10 minutes before the start. The calendar fully reloads under Turbo, uses `duration_minutes`, and shows French countdown and status text.
- Students can no longer change their class or section. Profile saves validate the Tunisian phone, keep it when the field is empty, and show the server's error message.
- Catalog chips use the stored categories. A search or filter with no results offers to clear the filters, and finished courses show « Terminé ». Cards fit 360 px phones.
- Quizzes can be closed with a button or Escape. Offers with insufficient balance link to the wallet, and the stray CSS brace hiding the price layout is fixed.
- Lighter images: a 6 KB favicon, a 6 KB sidebar logo, the WebP offer fallback (was a 22 MB GIF) and the WebP slogan.
- The sidebar has Profile and Contact entries, marks the active page with `aria-current`, and scrolls on short screens.

## 2026-11-14 — Student path cleanup

- Removed the lesson-feedback button and API. Progress is now saved only for lessons the student can access.
- Removed the broken wallet action button, the fake contact-form success, the offers confetti download, and the unused Code Pratique Web editor scripts.

## 2026-11-14 — Project-wide bug fixes

- Security: deposit receipts accept only verified raster images and the admin receipt viewer refuses scriptable content; refresh and magic-link tokens can no longer act as a session; the profile bootstrap script and placement quiz, wallet history and lesson descriptions are escaped.
- Stability: environment variables load before the database pool, Resend is created lazily, migration checksums ignore CRLF/LF differences, async admin handlers no longer crash the process, invalid debt amounts are rejected and client errors return 4xx.
- Enrollment: students whose permanent course enrollment expired can buy or enroll in the course again.
- Frontend: pages with top-level script state fully reload under Turbo, and broken links, missing helpers, the calendar course title, admin login denial and Skulpt load failures are fixed.

## 2026-11-14 — Project-wide bug audit fixes

- Security: deposit receipts accept only verified raster images, and the admin receipt viewer serves them with nosniff/sandbox headers. Refresh and magic-link JWTs are no longer accepted as sessions. The injected profile script is JSON-encoded. The placement quiz and wallet history escape text.
- Stability: environment variables load before the database config, email and migrate start without import-time crashes, admin question routes and transaction routes no longer crash the process on database errors, and malformed or oversized JSON returns 400 or 413.
- Correctness: debt payments reject non-numeric amounts, Turbo navigation no longer breaks page scripts, event targeting reads class and branch from the database, migration checksums ignore line endings, and several broken links, missing helpers and stuck buttons are fixed.

## 2026-11-12 — Restore original student offer styling

- Restored the original card appearance while retaining responsive widths and full feature lists.

## 2026-11-12 — Clearer subscription terms on student offer cards

- Added distinct monthly, academic-year and legacy badges, plus annual cutoff and installment information and manual monthly renewal copy.

## 2026-11-12 — Student offer cards

- Refined offer cards and removed nested feature scrolling. Added responsive browser coverage for card content, bilingual text and purchase states.

## 2026-11-11 — Manage course thumbnails in the admin editor

- Added offer image reuse, recent R2 images, uploads and removal. Refined the admin toolbar, Live Sessions heading and offer dialog.

## 2026-11-11 — Secure placement rendering and thumbnails

- Rendered placement values as text and restricted course thumbnail assignment to supported image URLs.

## 2026-11-11 — Admin offer activation and safe text rendering

- Added an activation switch in Offers, corrected the active-offer KPI, and secured student and payment display values.

## 2026-11-11 — Modernize the admin dashboard

- Added a shared admin visual style, responsive table and modal layouts, and keyboard controls for navigation and payment details.

## 2026-11-11 — Isolate deep learning analysis

- Added on-demand student learning analysis with a dedicated Gemini credential and independent quota backoff.

## 2026-11-11 — Prevent Bugi history from returning after a clear

- Added per-account history revisions so replies generated before a cross-device clear cannot restore the transcript or learning evidence.

## 2026-11-11 — Add Bugi learning profiles

- Bugi uses evidence of student work to adapt hints, track progress and preserve explicit preferences. Clearing history also removes its learning evidence.

## 2026-11-11 — Save Bugi conversations across devices

- Added account-scoped transcript history and deletion. Recurring topics help Bugi tailor hints without a separate Gemini request.

## 2026-11-11 — Redesign Bugi chat

- Bugi now opens in a responsive Messenger-style popup with message bubbles, minimize, and an unread indicator.

## 2026-11-11 — Reduce Bugi API usage

- Prefer Flash-Lite, limit answer tokens, reuse identical requests and pause when Gemini reports a quota limit.

## 2026-11-11 — Make Bugi more direct

- Bugi gives shorter Tunisian Darja hints, answers follow-up questions and adapts to available academic context. Python snippets render in separate code blocks.

## 2026-11-11 — Improve Python workspace readability

- Enlarged code and console text and matched the login code window's font and colors. On phones, completed Python runs open the console from the editor.

## 2026-11-11 — Restyle Code Pratique

- Brought the login page's navy code-window design to the student editor, console and variables panels, with clearer syntax highlighting, controls and empty-state text.

## 2026-11-11 — Give the navbar logo breathing room

- Centered the logo with responsive height limits and consistent vertical padding.

## 2026-11-11 — Unify the mobile homepage menu

- Navigation and account buttons now open and close inside one scrollable panel with coordinated motion, replacing the separate moving/fixed sections.

## 2026-11-11 — Correct homepage footer alignment

- Aligned the contact heading and social icons, tightened desktop column spacing and improved footer grouping on phones and tablets.

## 2026-11-11 — Refine homepage layout and mobile navigation

- Kept the existing copy, images and hero concept while improving card alignment, spacing, button contrast, responsive grids and focus states.
- Fixed mobile menu scroll restoration and added Escape handling, closed-menu focus exclusion and viewport reset behavior.

## 2026-11-11 — Optimize homepage assets and caching

- Switched homepage image references to existing WebP assets, preserving the animated course artwork and originals. Reduced the aggregate referenced image payload by 97.23% and added a correctly sized favicon.
- Prioritized the hero image and added content-versioned asset caching plus Brotli/gzip delivery for public homepage text files.
- Preserved the homepage stylesheet, text, elements and interaction scripts. Fifteen tests pass; live browser performance measurement is pending.

## 2026-11-11 — Match verification email to registration design

- Restyled the French confirmation email to match the signup screen using the official logo, centered layout, navy headings, envelope badge and orange confirmation action.
- Added a plain-text alternative and email-client-compatible layout. Payload checks and existing regressions pass.

## 2026-11-11 — Restore academy branding on auth pages

- Replaced the invented auth mark with official academy logo assets and restored the site's navy, orange, cyan and Tajawal styling across the shared French auth layouts.

## 2026-11-10 — Fix startup with legacy payments schema

- Added a compatibility migration for the documented payments.status column before the active-offer index. Production logs confirmed the missing column stopped deployment before the app could start.

## 2026-11-10 — French login and registration redesign

- Added a shared responsive auth layout, two-step signup, school and independent learner choices, inline validation and reduced-motion transitions.
- Translated Google onboarding, verification pages and emails. Removed unused third-party auth assets and replaced the unavailable password recovery form with support guidance.
- Fixed resend-button cooldown handling. Regression, template rendering and syntax checks pass; browser visual verification remains pending.

## 2026-11-10 — Critical placement, payment and Zoom remediation

- Required email confirmation before placement quiz access and single-use account activation. Removed existing-account password replacement, linked registrations, and added authentication rate limits.
- Closed unverified paid enrollment and prevented client-defined wallet transaction status/type. Wallet checkout records paid access and serializes offer retries.
- Added durable independent offer grants, a partial unique index, and shared live authorization for overlapping offers.
- Preserved recurring Zoom meetings when cancelling one date, added explicit series cancellation, retained cancelled records and surfaced provider failures.
- Added automated security regression coverage. Real PostgreSQL, email and Zoom validation remain staging tasks.

> **Format:** Reverse chronological. Each entry includes date, type, description, and agent/author.  
> **Types:** SECURITY | SCHEMA | FEATURE | BUGFIX | ARCHITECTURE | BUSINESS_RULE | BREAKING

---

## 2026-11-10 — Google sign-in and public admin route removal

- Replaced the custom Google overlay with Google's button and unified client configuration. Validated redirect CSRF and added a Coolify migration for the existing Google account schema.
- Removed public maintenance routes for database initialization and role promotion.

## 2026-11-10 — Individual and group live sessions

**Author:** Codex

**Type:** FEATURE / SCHEMA

- Admins can select one or more enrolled students when scheduling a session. Session lists, calendars, replays, and resources respect the audience.
- The production Docker migration runner adds the session audience column before startup.

## 2026-11-06 — Preserve Lesson Files During Code Pratique Startup

**Author:** Codex  
**Type:** BUGFIX

- Reproduced the live issue with a temporary sample Python file: the loaded-file banner appeared while CodeMirror stayed empty; applying the queued file after editor initialization populated it.
- Made CodeMirror boot idempotent so a repeated page initialization does not recreate the editor and erase the loaded source.
- Keep the pending `sessionStorage` file until the editor exists, and consume it on Turbo page load when the editor is already mounted.
- EJS and inline JavaScript compile checks pass. Fix is in source and requires deployment for live verification.

## 2026-11-06 — Improve Code Pratique Workspace UX

**Author:** Codex  
**Type:** UX / BUGFIX

- Reworked the Code Pratique workspace into responsive editor, console, variables, and preview panels, with mobile panel tabs and tablet layouts.
- Added keyboard focus styling, clearer French empty states and run feedback, and persisted Python/HTML/CSS/JavaScript drafts locally.
- Kept the Python/Web execution engines and existing course-file handoff; loaded lesson files now update the editor filename and saved Python draft.
- Browser verification at the requested viewport sizes remains pending; the source has not been deployed.

## 2026-11-06 — Compact Code Pratique Mobile Controls

**Author:** Codex  
**Type:** UX

- Kept the four workspace tabs on one row on phones, using icons with accessible names and tooltips; the narrowest phones hide the redundant visible tab words.
- Changed mobile Run and Export controls to compact icon buttons with accessible names and tooltips, giving the editor footer more room.
- Hid the redundant subtitle and Python-ready words on very narrow screens while retaining the status indicator.
- Existing lesson resource actions already use accessible icon-only controls for download, preview, and opening Python files in Code Pratique.

## 2026-11-06 — Compact Desktop Controls and Defer Web Mode

**Author:** Codex  
**Type:** UX / PRODUCT_DECISION

- Run and Export now use accessible icon-only buttons on desktop as well as mobile.
- Moved the green editor-ready dot beside the Code Pratique title and removed visible “Python prêt” status text.
- Hid the Python/Web mode selector and stopped automatically running a Web preview during startup. Python remains active; existing HTML/CSS/JavaScript implementation and drafts are retained.
- Recorded the user's decision to defer Web mode until the core student site is stable in `AGENTS.md` for future agent handoffs.

## 2026-11-06 — Give the Python Editor More Workspace

**Author:** Codex  
**Type:** UX

- Increased the Python editor's desktop share and minimum widths for the console and variables panels; raised code and console text sizing slightly.
- Kept tablet layout as a full-width editor above the output panels.
- Documented that “Aperçu” is the deferred Web iframe preview and is expected to be empty until Web mode is resumed and a Web snippet is run.

## 2026-11-06 — Harden Code Pratique Pyodide Fallback

**Author:** Auto  
**Type:** FEATURE

- Continued the Skulpt/Pyodide split: simple snippets stay on Skulpt; imports and `match/case` route to the sandboxed Pyodide runner.
- Hardened iframe startup (shared load promise), first-load messaging, variable cards, and Skulpt-aligned success/error/Bugi feedback.
- Pyodide still loads packages on demand via `loadPackagesFromImports()`; `input()` uses the browser prompt inside the sandbox.
- Browser verification of a live NumPy + `match/case` run remains pending.

## 2026-11-06 — Record School-Compatible Python Requirement

**Author:** Codex  
**Type:** PRODUCT_REQUIREMENT

- Added a lazy Pyodide sandbox fallback for code containing imports or `match/case`; basic snippets remain on Skulpt.
- Pyodide loads imported packages on demand, captures output/errors, and reports user variables. `input()` uses the browser's native prompt in this fallback.
- Preserved the existing Skulpt input modal and course-file flow. Static EJS/JavaScript checks pass; browser execution of the supplied example remains pending.
- Known limitation: advanced code currently executes on the iframe's main thread; long synchronous loops need a worker solution that preserves `input()`.

## 2026-11-06 — Fill the Mobile Code Editor and Hide Web Preview

**Author:** Codex  
**Type:** UX

- Removed the “Aperçu” mobile tab while the Web workspace is deferred.
- Changed the mobile Code Pratique layout to use the available viewport height; the active editor, console, or variables panel now expands below the header and three panel tabs instead of stopping at a fixed height.
- Recorded that the preview tab returns only when Web mode is resumed.

## 2026-11-06 — Align Course/Replay Player and Parallelize Course Loading

**Author:** Codex  
**Type:** UX / PERFORMANCE

- Replaced the replay overlay with the same in-page course player area and chapter sidebar used by lesson playback.
- During replay playback, the sidebar now lists available replays grouped by month, marks the selected session, and switches recordings directly in the player.
- Added a player-level switch from lessons to live sessions and from a replay back to chapters. Lesson switching saves the current playback position first.
- Fixed the player-position API mismatch by adding authenticated `POST /api/tracking/position`; it checks active enrollment or preview access and preserves completion state while updating `last_position`.
- Parallelized the independent course access, live-session, resource, and progress requests to remove the serial request waterfall.
- Added minimum-width constraints to the course grid and responsive player controls.
- JavaScript syntax checks passed. Production baseline was measured, but the local changes cannot be measured in the hosted browser until deployed; authenticated production clicks were not used to verify these local edits.

## 2026-11-05 — Show Course Live Sessions and Replays

**Author:** Codex
**Type:** FEATURE

- Removed the random live count from course details and derive the count from sessions the enrolled student can access.
- Added an authenticated course-session endpoint with course and offer enrollment checks. Completed sessions stay visible while the replay is pending.
- Added a course page section for upcoming sessions, active Zoom links, and replays. Host links remain excluded.
- Added an admin control to add, update, or clear a replay URL after teaching.
- No database changes or migrations. Source reviewed; UI/API was not manually exercised in this session.

## 2026-11-05 — Separate Course Chapters and Live Sessions

**Author:** Codex
**Type:** FEATURE

- Reorganized the student course page into separate **Chapitres** and **Séances en direct** tabs; chapters remain the initial view.
- Grouped upcoming live sessions and past recordings by calendar month with collapsible month sections.
- Kept existing enrollment and offer checks for session/replay visibility; no schema or API changes.
- Verified the course details JavaScript syntax. Browser rendering and live data were not manually tested.

## 2026-11-05 — Filter Student Courses by Offer Target

**Author:** Codex
**Type:** FEATURE

- The course catalog and course-detail API now filter offer-linked courses against the student's class and branch and the offer's active validity window.
- Students with an active enrollment retain visibility; expired enrollments are excluded from the student course list.
- Published courses with no offer association remain discoverable as open formations.
- Offer listing now requires profile values to match any configured class/branch targets and honors validity dates.
- No schema changes. API syntax was checked; database and representative-account behavior were not manually exercised.

## 2026-11-05 — Add Chapter Ordering and Interactive Quizzes

**Author:** Codex
**Type:** FEATURE / SCHEMA

- Added drag-and-drop ordering for course chapters and for lessons/quiz checkpoints within a chapter; numeric ordering remains available.
- Added an admin quiz builder for exactly three questions with five styles: QCM, true/false, drag a word into code, reorder steps, and matching pairs.
- Added the student mini-quiz experience with interactive controls, feedback, score, and lesson completion tracking.
- Added `lessons.content` JSONB in migration `202611050003_add_lesson_quiz_content.sql` and the base schema reference. Migration was not executed manually.
- Syntax/source checks only; database and browser workflows remain unverified.

## 2026-11-05 — Play Replays In-Page and Attach Practice Files

**Author:** Codex
**Type:** FEATURE / SCHEMA

- Session replays open in a course-page player modal; direct videos play natively and YouTube/Vimeo URLs use embedded players.
- Added a private R2 resource flow for multiple Python, HTML, CSS, JavaScript, JSON, TXT, and ZIP files on a lesson or live session (25 MB per file).
- Admins can upload/remove attachments from lesson and session management. Entitled students see lesson files below the video and session files inside the replay player.
- Signed downloads use attachment disposition to download source files instead of rendering executable HTML in the browser.
- Added `learning_resources` to the base schema and migration `202611050004_create_learning_resources.sql`; not executed manually.
- Syntax checks passed; database/R2/browser flows remain unverified.

## 2026-11-05 — Fix Quiz Launch and Distinguish Checkpoints

**Author:** Codex  
**Type:** BUGFIX / UX

- Chapter-list clicks now inspect the lesson type and open quiz checkpoints in the interactive quiz player instead of the video player.
- Reuse the loaded lesson content so opening a quiz does not make a duplicate content request.
- Styled quiz items as compact checkpoint rows with a distinct bolt icon and “Mini-défi · 3 questions” badge.
- No database or migration changes.

## 2026-11-05 — Explain R2 Practice-File Upload Failures

**Author:** Codex  
**Type:** BUGFIX / UX

- Lesson and session admin upload flows now catch browser network/CORS errors from the direct R2 `PUT` and show a French message naming the required bucket CORS settings.
- Deployment guidance now calls out exact origin matching, including protocol and `www`.
- This improves diagnosis; it cannot replace enabling CORS on the Cloudflare R2 bucket.

## 2026-11-05 — Keep Course Quiz Inside the Learning Area

**Author:** Codex  
**Type:** BUGFIX / UX

- Added a quiz-specific modal layout bounded to the live `#main-section` rectangle, so the card centers in the available learning area after the dashboard sidebar.
- The modal responds to window resizing, closes the mobile drawer before opening, and has Escape/backdrop/close-button behavior.
- Added responsive max dimensions and overflow wrapping for long questions, code, and answers; quiz interactions and content remain unchanged.

## 2026-11-05 — Keep Replay Player Inside the Learning Area

**Author:** Codex  
**Type:** BUGFIX / UX

- Replay overlays now use the measured course `#main-section` bounds, keeping the player centered within the area beside the dashboard sidebar.
- The player panel and video height adapt to the available viewport; the overlay updates on resize and closes on Escape, backdrop, or close button.
- Direct video playback pauses when the replay is closed. Attached resource links and YouTube/Vimeo playback remain unchanged.

## 2026-11-05 — Show Lesson Files and Support Multi-File Batches

**Author:** Codex  
**Type:** BUGFIX / FEATURE

- Connected the student course page's actual lesson player to the authenticated lesson-resource endpoint; every attached practice file now appears below the lesson content.
- Lessons with practice files or a document but no video render a file-only lesson view instead of a video-unavailable error.
- Lesson and live-session upload pickers accept multiple files in one selection; batch processing continues after an individual file fails and reports partial success while refreshing the admin list.

## 2026-11-05 — Make Course Offer Linking Easier

**Author:** Codex  
**Type:** UX / FEATURE

- Replaced the Ctrl-click native offer multi-select with a searchable checkbox list inside the course create/edit modal.
- Editing a course preselects all existing offers; saving submits all checked IDs through the existing `offers_ids` array and `offer_courses` relationship.
- Added a selected count and clear-all control. No database or API changes.

---

## 2026-11-05 — Add Automatic Deploy Migrations and Reusable Course Modules

**Author:** Codex
**Type:** SCHEMA / ARCHITECTURE

- Added a checksum-tracked, advisory-lock protected migration runner; Docker runs it before the application on container startup.
- Added migrations for the notifications table and the `course_modules` many-to-many mapping, with data backfill from legacy module course fields.
- Updated course listing/details, content access, progress calculations, and user stats to read course/module membership from `course_modules`.
- Added Coolify build context and Dockerfile instructions. Requires repository root as build context and existing base Postgres schema; no live database migration was run.
- Admin course/module assignment UI is still needed to operationally reuse chapters.

---

## 2026-11-05 — Complete Course Content and Replay Workflows

**Author:** Codex
**Type:** FEATURE / ARCHITECTURE

- Added admin chapter management to create chapters, reuse them across courses, reorder placements, edit chapter titles, and remove a chapter from one course without deleting shared content.
- Added lesson creation/deletion and direct R2 PDF/Word uploads; enrolled students now see real course documents instead of placeholder resource cards.
- Added direct R2 upload for Zoom session recordings and signed replay URLs for enrolled students. Expired or unrelated offer enrollments do not unlock replays.
- Student dashboard now shows every enrolled course and recent available replays, with class/branch context.
- Course lesson and quiz counters are based on real mapped content, and lesson completion progress excludes quiz items.
- Fixed a duplicate global enrollment function declaration that prevented the course details script from parsing.
- R2 bucket CORS must allow PUT from the deployed site origin; see `backend/QUICK_DEPLOY.md`.
- No new database columns or tables. Source syntax checks are being performed; no live DB, Zoom, or R2 upload was exercised here.

---

## 2026-11-05 — Secure Purchase and AI Debug Endpoints

**Author:** Codex  
**Type:** SECURITY

- Protected course and offer purchase endpoints with `authApiMiddleware`; the authenticated JWT identity is now used for balance, transaction, and enrollment operations.
- Removed `userId` from all browser purchase request bodies and ensured the course details caller sends the session cookie.
- Protected `POST /api/ai/debug` with `authApiMiddleware`.
- Updated architecture, business rules, implementation status, and handoff docs. Rate limiting remains in TASK-005.
- Verification: source and diff reviewed. Automated/manual endpoint tests were not run.

---

## 2026-11-05 — Engineering Documentation Audit

**Author:** AI Documentation Audit (Antigravity)  
**Type:** ARCHITECTURE

### Added
- `ARCHITECTURE.md` — Full system architecture documentation covering stack, routes, middleware, auth, integrations, and known issues
- `DATABASE_SCHEMA.md` — Complete database schema reference with all tables, columns, constraints, indexes, and migration file inventory
- `BUSINESS_RULES.md` — Business logic documentation with IMPLEMENTED/PARTIAL/NOT IMPLEMENTED/NEEDS CLARIFICATION status for all rules
- `IMPLEMENTATION_PLAN.md` — Prioritized development roadmap with 23 tasks across 8 phases
- `AGENTS.md` (overwritten) — Permanent AI agent instructions replacing the previous skeleton AGENTS.md with comprehensive rules, security guidelines, and project map
- `CURRENT_STATE.md` — Initial handoff document documenting working features, known bugs, and next recommended actions
- `CHANGELOG.md` — This file

### Findings Documented

**Critical Security Issues Discovered:**
- `POST /api/purchase/course` and `POST /api/purchase/offer` accept `userId` from request body with no JWT authentication — user impersonation possible (BUG-001)
- `POST /api/ai/debug` has no authentication — open to public abuse (BUG-002)
- Refresh tokens issued but never consumed — 1-hour login window (BUG-003)

**Architecture Issues Documented:**
- Runtime `ALTER TABLE` calls in route files causing unversioned schema drift (BUG-004)
- Two inconsistent authentication middleware systems
- No versioned migration system
- No automated test coverage
- `zoom_start_url` correctly protected but stored in plaintext in DB
- Temporary admin endpoints (`/api/admin/init-db`, `/api/admin/promote`) present in production without protection

**No code was modified. No database was changed. This entry documents the state found during audit.**

---

## Pre-2026-11-05 — Historical Changes (Reconstructed from Migration Files)

> [!NOTE]
> These are reconstructed from migration file dates and content. Exact dates are UNKNOWN.

### UNKNOWN DATE — Google OAuth Integration
**Type:** FEATURE | SCHEMA  
- Added `google_id` column to `users` table (`add_google_auth.sql`)
- Made `password_hash` nullable for Google-only accounts
- Added `GET /api/auth/google` endpoint (google-auth-library)
- Added complete-profile onboarding flow for Google users

### UNKNOWN DATE — Email Verification System
**Type:** FEATURE | SCHEMA  
- Added `email_verified`, `verification_token`, `token_expires_at` to `users` (`add_email_verification.sql`)
- Added `POST /api/auth/resend-verification` endpoint
- Added verification email via Resend
- Blocked login for unverified email/password accounts

### UNKNOWN DATE — Offer Targeting
**Type:** FEATURE | SCHEMA  
- Added `target_classes` and `target_branches` TEXT[] to `offers` (`add_offers_targeting.sql`)
- Offers now filter by student academic level and branch

### UNKNOWN DATE — Offer Features
**Type:** FEATURE | SCHEMA  
- Added `features` JSONB to `offers` (`add_offers_features.sql`)
- Features: `{live_access, exams, community}`

### UNKNOWN DATE — Lesson Feedback System
**Type:** FEATURE | SCHEMA  
- Created `lesson_feedback` table (`add_feedback_table.sql`)
- Added `POST /api/tracking/lesson-feedback` endpoint

### UNKNOWN DATE — Zoom Integration
**Type:** FEATURE | INTEGRATION  
- Added Zoom Server-to-Server OAuth client (`utils/zoomClient.js`)
- Integrated live session scheduling with automatic Zoom meeting creation
- Added `zoom_meeting_id`, `zoom_join_url`, `zoom_start_url`, `zoom_password` to `live_sessions`
- Configured auto-recording to Zoom cloud

### UNKNOWN DATE — Cloudflare R2 Migration (from Supabase Storage)
**Type:** ARCHITECTURE | BREAKING  
- Migrated file storage from Supabase Storage to Cloudflare R2
- Added `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner`
- Video/PDF access now uses 5-minute signed URLs
- Receipt upload to R2 implemented in wallet flow

### UNKNOWN DATE — Supabase → Self-Hosted Postgres Migration
**Type:** ARCHITECTURE | BREAKING  
- Migrated from Supabase (hosted Postgres + RLS) to self-hosted Postgres on Coolify
- Removed Supabase client SDK from backend
- Replaced Supabase Auth with custom JWT + bcrypt authentication
- Replaced Supabase RLS with application-level access control
- Created `schema_postgres.sql` for self-hosted schema (without RLS policies)
- Legacy Supabase files preserved in `/database/schema.sql`, `/database/schema-with-users.sql`

### UNKNOWN DATE — Partial Payment / Installment System
**Type:** FEATURE | SCHEMA  
- Added `users.debt` column (via runtime ALTER TABLE)
- Added admin endpoints for partial enrollment and debt collection
- Students can be enrolled with installment payments tracked as debt

### UNKNOWN DATE — AI Code Debugger (Bugi)
**Type:** FEATURE | INTEGRATION  
- Added `POST /api/ai/debug` endpoint (Gemini API)
- Bugi responds in Tunisian Darja
- 3-model fallback chain
- Tutoring format with structured error explanation

### UNKNOWN DATE — Placement Quiz Session System
**Type:** FEATURE | SCHEMA  
- Created `session_registrations`, `session_questions`, `session_submissions`, `session_config` tables
- Full placement quiz flow: register → take quiz → score → tier assignment → account creation
- Tier system: explorer (<50%), challenger (50-79%), elite (≥80%)
- Group assignment: beginner/advanced based on perfect score

### UNKNOWN DATE — Security Incident
**Type:** SECURITY  
- Sensitive keys were accidentally exposed in `.env` file
- Supabase service key, R2 access/secret keys, Cloudflare account ID removed from `.env`
- Keys required regeneration (see `SECURITY_INCIDENT.md`)
- Root `.gitignore` added to prevent future `.env` commits

---

## Template for Future Entries

```markdown
## YYYY-MM-DD — Short Description

**Author:** [Name / AI Agent Name]  
**Type:** SECURITY | SCHEMA | FEATURE | BUGFIX | ARCHITECTURE | BUSINESS_RULE | BREAKING  
**Related tasks:** TASK-XXX

### Changed
- Description of what changed

### Added
- New files, tables, or endpoints

### Fixed
- Bug fixes

### Breaking Changes
- What broke and how to migrate

### Database Changes
- Tables created/modified
- Migrations applied: `database/xxx.sql`
```

## 2026-11-05 — Open Lesson Python Exercises in Code Pratique

**Author:** Codex  
**Type:** UX / FEATURE

- Lesson resource lists keep a named download action and add “Ouvrir dans Code Pratique” for Python files.
- Selected Python code loads in the existing editor as starter code; running it remains an explicit student action.
- No database or API changes.

## 2026-11-06 — Unify Lesson Documents and Resources

**Author:** Codex  
**Type:** UX / FEATURE

- Combined legacy lesson PDFs and uploaded lesson resources into one compact student resource section, with PDF preview/download actions, and removed the oversized standalone document button.
- Replaced the single-file admin document control with multi-file resource upload, including while creating a lesson.
- Added common document, office, image, text, programming, and ZIP formats to the server allowlist and admin pickers. Existing 25 MB per-file limit and private signed R2 access remain.
- No database changes.

## 2026-11-06 — Fix Lesson Resource Actions

**Author:** Codex  
**Type:** UX / BUGFIX

- Aligned each lesson resource into a full-width row with compact download, PDF preview, and Python editor icons.
- Added authenticated lesson and live-session endpoints that check access before reading small Python files from private R2 into Code Pratique, avoiding browser-to-R2 CORS for editor loading.
- Files larger than 1 MB remain downloadable; no schema change.


## 2026-11-12

- Added opt-in monthly and academic-year offers, audited installments, checkout expiry quotes, timed purchase history and deduplicated expiry reminders.
- Added admin-reviewed academic calendar drafts using the dedicated Learning Gemini integration.

- Reorganized student course details for mobile and desktop, removed placeholder activity statistics, and added Google Drive replay preview support.

- Added inclusive short-month timed access, audited historical payments and reversals, and separate dashboard totals for wallet funding, collected sales and installment debt.

- Added optional annual offer upgrades with exact installment schedules, verified credit, protected wallet collection and audited corrections.
# 2026-11-21 — Session manager integration safeguards

- Protected recording deletion against active/shared replay references and concurrent manual attachment; failed storage deletion leaves the import available for retry.
- Added PostgreSQL race/republication checks, actual browser file-picker verification and multi-audience manager integration checks. Full suite: 85 passing, no skips; hosted Zoom/R2 checks still required.

## 2026-11-25 — Final installment production-readiness review (local only)

Added disposable audit tests and detailed NO-GO report. Confirmed free/multi-audience schema conflict and open-campaign class/branch loss; verified financial preservation and runner failure/concurrency safety. Original security assertions and application/migration files unchanged during review. See INSTALLMENT_PRODUCTION_READINESS_REVIEW.md.

## 2026-11-25 — Annual/monthly shared-course live access

Fixed older sessions rejecting active annual buyers because their primary offer was monthly. Reused server-side course entitlement predicates; kept audience, expiry/revocation, cancellation and unrelated-course restrictions. Added disposable PostgreSQL/API regression coverage and npm test entry. No schema or production changes.

### 2026-12-15 — Free session booking confirmation (local)
- Updated responsive campaign layout, official horizontal logo and free-event dialog. Account returns with reserver=1 now follow a confirmed reservation to /dashboard. The dashboard matches the exact ID against authenticated upcoming free sessions and consumes the confirmation once. Manual bookings without that flag stay on the campaign.
- Added booking-status retry, cleared withdrawn dates and removed the join action at session end. No schema or access changes.
- Chrome with mocked APIs checked 320–1440px, retry, selection among two sessions, reload and unknown ID. Next: run free-session-funnel.test.js with disposable PostgreSQL and Chrome, then verify a new account on staging before deployment.

- 2026-12-16 — Restored the desktop dashboard greeting and compact action while retaining the blue gradient and mobile layout.

- 2026-12-16 — Tunisian Darija greetings on the dashboard and welcome sheet with French actions.

- 2026-12-16 — Dashboard greeting adapts to card width, with separate space for Bugi and full-width actions on narrow cards.

- 2026-12-16 — Entraînement now shows a completion ring, clearer practice modes and responsive daily quiz controls.

- 2026-12-16 — Improved programme navigation and progress. Verified exact achievement grouping for variable daily quizzes.

- 2026-12-16 — Connected exercise path with optional topic filtering and per-programme ordering in Studio.

- 2026-12-16 — Local Learning Studio scheduling with immediate, dated and progressive release previews and server-enforced audience visibility.


### 2026-12-17 — Free session access before email confirmation

Eligible signed-in students with complete profiles can claim their own guest quiz and reserve and join a free session regardless of signup source. This does not verify email. Paid live joining and offer purchases, upgrades and installment payments still require verified email. No migration required.
