# Entraînement by matière (existing « Matières & formations ») — 2026-12-08, local, no migration

## What changed

### Student page (`/app/entrainement`)
- The progression hero and the one global Quiz du jour are unchanged.
- **Matière filter:** with at least two matières, a compact pill row appears: « Toutes », then each matière with its solved/available count, or ✓ when everything is solved.
  - Each pill is a link (`?matiere=<id>`), so URLs are deep-linkable and the back button works.
  - The filter limits the modes, competencies and counts to that matière.
  - Sessions started under a filter use the key `matiere:<id>:<mode>`.
  - With one matière or none, no filter is shown.
- **Programme sections:**
  - « Mes matières » shows one heading per matière, with its school programmes under it.
  - « Autres programmes » holds school programmes without a matière.
  - « Programmes libres » holds joined and discoverable independent programmes, with or without a formation category.
  - When no programme has a matière, the page keeps the single « Mes programmes » list.
- **Completed state:**
  - A programme card shows « Tout est réussi : révision libre, sans nouveaux XP. ».
  - A completed matière or « Toutes » view shows a green note.
  - A newly published open activity reopens it automatically.

### Server (`GET /api/learning/hub`)
- Adds `subjects: [{ id, label, programmeIds, stats, recommendation, modes, competencies }]`, built with the existing `practicePlan()`.
- Only matières with at least one activity the student can open are listed. Activities are deduplicated, so an activity shared by two programmes counts once.

### Studio (`services/learning/studio.js`, `learning-studio.js`)
- **Server rule:** a school programme must use a matière (kind `subject`); a formation category is refused with a 400. An independent programme may use either. The dropdown follows the same rule.
- **Non-blocking warning:** when the matière's configured levels (« Matières » page) don't cover the programme's classes, the save succeeds and the warning is returned and shown.
- Programmes and matières are never renamed, merged or changed automatically. The importer and the activity form are unchanged.

## Grouping rule (predictable, nothing rewritten)

An activity belongs to the matière of **each followed school programme that contains it**. The activity's own « Matière » field is **not** used for grouping; it stays optional authoring metadata.

When a programme's matière and an activity's matière differ, the programme wins on the student page. The stored records are left as they are.

## Unchanged

- Access stays decided per activity: free, or premium through the course entitlement. A matière never grants access.
- Activity identity, attempts, the XP ledger and the `activity.solved` dedupe are unchanged. An activity solved through one programme, matière or mode is never rewarded again through another one (tested).
- Pilot isolation is unchanged.

## Tests (2026-12-08, local PostgreSQL 18, headless Chrome)

**`learning-practice-subjects` 6/6:**
- the Studio rule and warning;
- two programmes sharing one matière;
- two matières, a single matière, a programme without a matière, and an independent programme with a formation category;
- per-matière modes;
- the shared activity counted once;
- free vs premium;
- XP awarded once across programmes;
- the completed state and its reopening;
- one global quiz across matières;
- pilot isolation;
- in the browser: filters, URL and back, a per-matière session, a single matière, 375px (44px pills, no page overflow).

**Regressions:** `learning-practice-hub`, `learning-daily-quiz`, `learning-engine` and `learning-xp` passed 56/56. One earlier combined run had 2 failures in `learning-daily-quiz` when run in parallel with the other suites. The file passed alone, then the full combined rerun passed. The cause was not identified; it is noted as possibly flaky under parallel load.

## Screenshots (`docs/learning-pilot/subjects-screenshots/`)

| File | Shows |
|---|---|
| `10-subjects-all_1280.png` | « Toutes » |
| `11-subject-maths_1280.png` | Mathématiques filter |
| `12-subjects_375.png` | Mobile |
| `13-single-subject_1280.png` | A single matière, no filter |

## Limitations

- The hero and its quick-session CTA stay global, not per matière.
- Competencies are grouped by programme matière through their activities, not by the competency's own matière field.
- Phase 3C coding challenges are not built yet. Their entry point should reuse `subjects[].id` and the `?matiere` filter.
