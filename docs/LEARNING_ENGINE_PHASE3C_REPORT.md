# Phase 3C v1 — « Défis de code » in Code Pratique: implementation report

Date: 2026-12-08. Status: committed locally. Not pushed, not deployed. The migration is **held** in `database/pending-migrations/`. Plan: `docs/LEARNING_ENGINE_PHASE3C_FEASIBILITY.md`.

## What a student sees

- **« Défis de code »** button in the Code Pratique header (Solo only; hidden in Ensemble and in lesson embeds).
  - It opens a catalogue (`?defis=1`) with matière filters (`&matiere=<id>`) when the student has two or more.
  - Each challenge shows its difficulty, its duration and a status: « Nouveau », « En cours » or « Tous les tests passent ». Premium challenges without access show « Inclus dans une offre Premium », with no purchase link.
- **A challenge** (`?defi=<activity>&programme=<programme>`) is a panel above the usual editor, console and variables. It holds:
  - the title, difficulty, statement and examples (input and expected output);
  - hints and « Recommencer depuis le début », which asks for confirmation;
  - « Masquer l'énoncé ».
  - The editor file is named `defi.py` and starts with the starter code or the student's saved challenge draft.
- **« Exécuter »** behaves exactly as before: Skulpt or Pyodide, interactive `input()`.
- **« Vérifier ma solution »** (teal, next to Exécuter) runs every test:
  - one bar per test fills in as it runs;
  - then a list of results: input, expected and obtained output, and a plain explanation (wrong output, timeout, too much output, missing input, Python error with its line).
  - After a pass the correction appears. After a failure, « Voir la correction » is offered but not forced.
  - A note says: « Vérifié dans ton navigateur : ce résultat t'aide à progresser, il ne rapporte pas d'XP. »
- **Unsupported features are explained before anything runs:**
  - `match/case` → use if/elif/else, or try it with Exécuter;
  - imports other than `math` and `random`.
- **Drafts:** each challenge has its own key (`synta:code-pratique:challenge:<activityId>`). The normal Code Pratique draft is never written while a challenge is open and is restored exactly on leaving. A course `.py` handoff closes an open challenge, keeping its draft.
- **Entraînement:** a « Défis de code » link appears when the selected matière (or « Toutes ») has at least one challenge the student can open. The link keeps the matière.
  - A matière whose only content is challenges stays selectable.
  - Challenges never enter the modes, the Quiz du jour, programme lists or the progress counts.

## Execution safety (the approved browser-worker approach)

| Requirement | How | Shown by |
|---|---|---|
| Infinite loops stop reliably | Each test runs in its **own dedicated Worker**, and the page calls `worker.terminate()` at the time limit. That stops a busy synchronous loop, which an iframe timeout cannot. | Chrome test: an infinite loop on 5 tests gives 5 × « Temps dépassé », finishes in under 18 s, and the page stays responsive. A manual check timed one stop at 2 044 ms for a 2 000 ms limit. |
| Scripted stdin, no pop-ups | `Sk.inputfun` reads the test's lines. When they run out it raises `RuntimeError('EOF when reading a line')` (Skulpt 1.2 has no `EOFError`). `input("…")` prompts are not printed. | Tests: missing input explained; multi-line input (Maximum) passes. |
| State isolated between tests | A new interpreter per test; nothing carries over. | Manual check: a variable from one run is undefined in the next; repeated verification gives the same result. |
| Output limit | 10 000 characters. The worker reports it and the page terminates it. | Test: `while True: print('x')` gives « Trop de texte affiché ». |
| Per-test and total limits | Per test: `timeLimitMs` (default 2 000, allowed 500–5 000), counted after the engine loads. Total: 30 s, after which remaining tests are « Non exécuté ». Engine load: 15 s. | Tests above. |
| Syntax and runtime errors | Python error name, message and line. | Test: SyntaxError explained. |
| Message sources and ids | The page accepts only messages from the worker it created (`event.target`) carrying its random run id. The worker runs a single program and ignores further messages. | Code review (`code-challenges.js`, `code-challenge-worker.js`). |
| Sandbox not weakened | The worker removes `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `indexedDB`, `caches`, `importScripts`, `Worker`, `SharedWorker` and `BroadcastChannel`, and Skulpt's `jseval`. Module reads are restricted to Skulpt builtins plus `math` and `random`. The Pyodide iframe and the Exécuter path are untouched. CSP: only the worker URL is added to the existing eval paths (policy still report-only). | Manual check: `jseval` gives NameError; `import os` gives an explanation. |
| No server-side Python | None. The server only stores what the browser reports. | — |

## Rewards

- `submitAttempt` stores `code_challenge` submissions with `verification = 'browser'`.
- It never inserts a learning event, so no XP, achievement or verified mastery is possible.
- XP economy untouched; `LEARNING_PRACTICE_XP_ENABLED` stays false.
- Test: a **forged** all-pass submission with `LEARNING_PRACTICE_XP_ENABLED=true` → `isCorrect: true`, `verification: 'browser'`, `firstSolve: false`, no `xp`, 0 learning events, 0 XP ledger rows, hub `solved` unchanged.

## Migration (held, not promoted)

- File: `database/pending-migrations/202612080001_learning_code_challenge.sql`.
- SHA-256 (the hash `scripts/migrate.js` stores): `ec87f17c0777b5ba33e13f998a341210d1fc150fde3a472933c99739f6abd149`. Size 1 765 bytes, UTF-8 without BOM, LF line endings.
- It finds the inline type CHECK of `202612060003` by its definition, drops it, and adds `learning_activities_type_check` with `code_challenge` added. Nothing else changes.
- It is idempotent: tested twice, other constraints compared unchanged. `202612060003` is not edited.
- Before promotion, the Studio and the importer answer: « Les défis de code seront disponibles après la migration 202612080001… ». Production is unaffected.
- Rollback: archive the code_challenge activities, then restore the previous list.

## Skulpt (vendored, pinned)

- Skulpt **1.2.0** from the npm registry tarball. Its `dist.integrity` (sha512) and `shasum` were verified on download.
- Stored in `backend/public/js/vendor/skulpt/`: `skulpt.min.js` (559 460 B), `skulpt-stdlib.js` (407 300 B), and the MIT `LICENSE` copied unmodified.
- SHA-256 of each file, provenance and the upgrade procedure: `backend/public/js/vendor/skulpt/README.md`. Nothing downloads at build or start.

## Teacher side

- **Authoring:** the existing Banque d'activités (JSON body per type, prefilled from the type example) and the JSON importer (dry run, then import, then publish). Audiences, programmes, competencies, access and versioning are all reused.
- **Studio preview** is read-only for this type: statement, starter code, examples, tests and limits. « Tester » cannot run code there. The reference solutions are checked by the automated suite instead.
- **Subject schema needs:** none for v1. Grouping uses the programme's matière, as for every activity.
- **Future visual form:** fields for statement, starter code, a test table (input / expected output / label) and time limit, plus a « Vérifier la correction » button that reuses this worker on the admin page. Not built; no Studio redesign.

## Pilot content (not published anywhere)

`docs/learning-pilot/code-challenges-pilote.json`: four **free** challenges in `3eme-sciences-info-pilote` (3ème Sciences). All four reference solutions pass every test in Chrome through the worker.

| Challenge | Tests | Edge cases |
|---|---|---|
| Pair ou impair | 5 | 0, negative, large |
| Maximum de trois entiers | 6 | max at each position, negatives, ties, all equal; `max()` not allowed (statement) |
| Somme des chiffres | 5 | 0, single digit, zeros, 99999 |
| Table de multiplication | 4 × 10 lines | 0, 1, 12 |

## Tests (run 2026-12-08, local PostgreSQL 18 + headless Chrome)

- `tests/learning-code-challenges.test.js`: **8/8**. It covers:
  - migration before and after, and idempotency;
  - validation paths and limits;
  - import (dry run, import, publish) and preview;
  - eligibility by class/branch, free vs premium, matières;
  - exclusion from modes, the Quiz du jour and programme lists, and the hub counts;
  - the forged result with no event or XP;
  - pilot list and flag-off isolation, embed;
  - Chrome: catalogue, filter and back, editor, wrong solution, infinite loop, excessive output, missing input, syntax error, `import os`, `match/case`, correct solution twice, draft isolation and reset confirmation, the four reference solutions, the Entraînement link with matière, and mobile at 375 px (no overflow, 44 px targets).
- **Regression:**
  - `learning-types` 9/9 (type count updated, plus a code_challenge case);
  - `learning-player`, `learning-engine`, `learning-xp`, `learning-practice-hub`, `learning-daily-quiz` and `content-security-policy` all pass.
  - `sidebar-rail-browser`: 2 failures (tooltip on hover; CodeMirror height 652 → 440). They fail identically on the unchanged previous commit `30136f0`, checked in a temporary detached checkout. Not caused by this work.
- **Not run:** the full `npm test`.

Screenshots (`docs/learning-pilot/phase3c-screenshots/`):

- `01-catalogue_1280.png`: catalogue
- `02-editor_1280.png`: editor
- `03-failed_1280.png`: failed results
- `04-success_1280.png`: successful results with correction
- `05-entrainement-entry_1280.png`: Entraînement link, Maths filter
- `06-challenge_375.png`, `07-failed_375.png`, `08-catalogue_375.png`: mobile

## Limitations

- **Basic Python only in « Vérifier »:** Skulpt 1.2.0 with `math` and `random`; no `match/case`, NumPy or other imports. Exécuter still supports them through Pyodide.
  - Exécuter's Skulpt comes from skulpt.org (unversioned), so rare differences between Exécuter and Vérifier are possible.
- **Tests are visible to the browser in v1,** so a result is the student's own claim. That is exactly why it earns nothing.
- **Exact comparison:** only trailing spaces and blank first or last lines are ignored. Case and inner spaces count, and the statements say so.
- **Engine download:** the first verification downloads about 1 MB (cached afterwards). Each test then starts a worker in about 50 ms.
- **Mobile layout:** the statement panel sits above the editor and the student scrolls between them. « Masquer l'énoncé » helps. Results scroll into view after a verification.
- **Stale CSS:** `practice.css` is loaded without a version parameter (existing pattern), so a stale cached copy could hide the new link's styling until refresh.
- **Studio « Tester »** does not run challenges (read-only preview).

## Next

Owner review. Then, each with separate approval:

1. Promote the migration (move the file to `database/migrations/` unchanged; check the checksum).
2. Push and deploy.
3. Import and publish the pilot JSON for the staff pilot.
