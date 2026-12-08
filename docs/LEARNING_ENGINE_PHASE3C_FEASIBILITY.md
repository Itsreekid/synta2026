# Phase 3C — Code Pratique Challenges: feasibility assessment (2026-12-08, nothing implemented)

## 1. What Code Pratique supports today (evidence)

| Area | Today | Where |
|---|---|---|
| Editor | CodeMirror, Python mode (Web mode deferred) | `views/pages/code/index.ejs` (one 136 KB page) |
| Basic Python | Skulpt in the page; `execLimit: 30000` ms; `input()` through an in-page modal | `index.ejs` `runPython()` ~l.1980–2063 |
| Full Python (imports, `match/case`, NumPy) | Pyodide 0.29.2 from the jsDelivr CDN, in an iframe `sandbox="allow-scripts allow-modals"` (opaque origin), messages through `postMessage`; `input()` = `window.prompt` | `public/pyodide-runner.html`, `public/js/pyodide-runner.js`, `index.ejs` ~l.2115–2256 |
| Limits | Skulpt 30 s. Pyodide: the page gives up after 120 s, but the loop keeps running in the iframe's main thread (no Worker, no interrupt). No memory or output cap. | same |
| Output and errors | Console, Bugi explanation, variables panel | same |
| Persistence | **Browser only**: `localStorage` drafts (`CP_DRAFT_PREFIX`). Nothing is stored on the server. | `index.ejs` ~l.1495 |
| Course handoff | `sessionStorage['synta:practice-starter'] = { code, fileName }`, then the editor opens it | `index.ejs` `loadPracticeStarterFile()` |
| Collaboration | « Ensemble » rooms (max 4), behind `PRACTICE_ENSEMBLE_ENABLED` and the social flags, with a separate Node 22 stage | `services/practice-ensemble.js`, `routes/practice-ensemble-api.js` |
| Server-side execution | **None.** No `child_process`, no Python in any image (all stages are `node:*-alpine`), no judge service. | `Dockerfile`, a grep across the backend |

## 2. Can its results be trusted?

There are three distinct levels:

1. **The code ran:** the browser knows. The server cannot.
2. **The output matched the expected output:** the browser can check this for the student's own feedback.
3. **Server-verified completion:** **not possible today.** The student controls the page.
   - A forged `postMessage`, a DevTools call or an edited request can report any output.
   - Any test case sent to the browser is visible, so hidden tests are impossible without server execution.

Browser results are therefore good for **learning feedback** only. They are not evidence for XP or achievements. This matches the existing flag comment: `LEARNING_PRACTICE_XP_ENABLED` is « browser-reported coding XP, keep off ».

## 3. Reusable parts

- **Activity bank:** audience, access (free/premium), difficulty, `estimated_seconds`, competencies, programmes, versions, publish, the JSON importer, and attempts.
  - `learning_attempts.verification` already allows `'browser'`.
  - `context_type` already allows `'challenge'`.
  - `learning_events.event_type` already allows `'challenge.completed'`.
- **Code Pratique:** the editor, both runners and the console, reused as they are. The starter handoff pattern can carry a challenge.
- **Entraînement hub:** one mode tile pointing to Code Pratique.

## 4. Smallest content model: one new activity type, `code_challenge`

- **`content` (public):** `statement`, `starterCode?`, `examples: [{ input, output }]` (1–5), and `hints?`.
- **`evaluation`:** `tests: [{ input, output }]` (≤ 10), `compare: "lines-trimmed"` and `timeLimitMs`. The existing CHECK caps it at 4 KB.
- **`solution` (shown after validating or giving up):** `explanation` and `referenceCode?`.

Inputs are given line by line to `input()`; the expected output is stdout. This fits the Tunisian exercise style (« Saisir… Afficher… »).

**In version 1 every test is visible to the browser, so there are no hidden tests.** Hidden tests need the server runner described in §8.

## 5. Simplest teacher workflow

- Write the challenge **once** in the existing JSON import file, using the same file and dry-run as the pilot.
- The Studio shows it, previews it and publishes it like any activity. A small Studio form (statement, starter, examples, tests, correction) can follow later; it is not needed for the pilot.
- Audience, programmes, free/premium and difficulty work as they do now, and one challenge can be reused across programmes.
- The pilot sample has 4 challenges for 3ème Sciences / 4ème Sciences de l'informatique: Pair ou impair, Maximum de trois entiers, Somme des chiffres, and Table de multiplication (a loop with several lines of output).

## 6. Proposed student flow (version 1, browser-checked)

1. Entraînement shows a « Défis de code » tile, listing the open challenges with solved/tried status.
2. A challenge opens `/app/code-pratique?defi=<id>&programme=<id>` in the **existing** editor, with a statement panel and the starter code. A draft is kept per challenge in `localStorage`.
3. « Exécuter » behaves as it does now (free debugging, `input()` prompts).
4. « Vérifier » runs each test in the same runner with scripted stdin and shows ✔/✘ per test, with expected versus actual output. Retrying is unlimited and has no penalty.
5. Once every test passes, the client sends `{ code, results }` to the existing attempt endpoints. The server then:
   - re-checks access;
   - compares the reported outputs to the stored expectations;
   - stores the attempt with **`verification='browser'`**;
   - reveals the correction;
   - records **no** `activity.solved` event and **no** XP.

   Phase 3D can later decide what browser evidence is worth, if anything.
6. Normal Code Pratique use is unchanged without `?defi`. Challenges are not loaded into Ensemble rooms.

## 7. Security risks and costs

**Version 1, browser-checked:**
- **Code execution:** student code only runs in the student's own browser, inside the already sandboxed iframe or Skulpt.
- **Privacy:** no other student sees the code. Attempts are filtered by `user_id`, as now.
- **Cost:** zero infrastructure. The only accepted risk is that a student can fake their own « réussi », which is harmless while nothing valuable is attached.
- **Runtime changes needed:**
  - scripted stdin per test (a small change to the runner message and the Skulpt `inputfun`);
  - an output cap;
  - on a Pyodide timeout, recreate the iframe so a `while True:` cannot leave it stuck.

**Trusted verification (needed only for XP or achievements):**

This requires running untrusted code on our server. The cheapest **safe** option is one small separate container. The runner does the following:
- **Container:** `python:3.12-alpine`, non-root, a read-only filesystem, **no network**, no secrets in its environment, and about 256 MB with a CPU quota.
- **Per test:** runs each test in a subprocess with `setrlimit` (CPU 2 s, memory 128 MB, output 64 KB) and a wall-clock timeout.
- **Interface:** an internal-only HTTP endpoint. Node sends the code and the tests, and the runner returns stdout per test, so hidden tests never leave the server.
- **Cost:** about 50–300 ms of CPU per check on the existing host; no paid API. It is a new service to deploy and watch, though.

**Rejected:** Pyodide inside the Node app process. Python's `js` module reaches Node globals (`process.env`), which exposes secrets. A third-party judge (Judge0 cloud) is also rejected: it adds cost, sends student code to an outside service, and needs a data-sharing review.

## 8. Is a migration or a new service needed?

- **A migration is needed for version 1:** the CHECK on `learning_activities.type` (`202612060003_learning_core.sql:109`, the only type CHECK) must allow `'code_challenge'`. It would be changed in a **new** migration file; the committed one stays untouched. That is one small additive file and **needs your approval**. The schema has room everywhere else (`verification`, `context_type`, `challenge.completed`).
  - The only migration-free alternative is to keep challenges outside the activity bank, in repository JSON files. That would lose audience, access, import and attempts, so it is not recommended.
- **No new service for version 1.** The runner container from §7 is needed only for trusted, rewardable completion, and should be a separate decision, at the earliest with Phase 3D.

## 9. Recommendation

**Phase 3C version 1, browser-checked:**
- the `code_challenge` type, which needs the one-line CHECK migration;
- the importer and Studio preview;
- the « Défis de code » tile, which is excluded from the quick session and the daily quiz;
- the `?defi` panel and « Vérifier » in the existing Code Pratique;
- scripted stdin and an output cap in the runners;
- attempts stored as `verification='browser'`, with no XP and no achievement;
- the 4 pilot challenges;
- focused tests.

**Later, before any coding reward:** the isolated Python runner container, with server-only hidden tests. Rewards then depend only on `verification='server'`.
