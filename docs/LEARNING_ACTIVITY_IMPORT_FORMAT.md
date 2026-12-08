# Learning Studio — activity import / export format (`synta-activities` v1)

Status: Phase 1, 2026-12-06. Implementation: `backend/services/learning/import-export.js`. The type contracts live in
`backend/services/learning/types/` (one module per type: `validate`, `publicView`, `grade`, `reveal`, `example`).
A downloadable template with one example per type is served by `GET /api/admin/learning/import-template`
(admin, « Banque d'activités » → « Importer » → « Télécharger le modèle »).

## 1. Workflow and guarantees

1. Download the template, or export existing activities (same format).
2. « Vérifier » (`POST /api/admin/learning/import?dryRun=1`) validates the whole file and returns, per activity, the
   planned action (`create`, `update_draft`, `skip`, `error`) with precise paths such as
   `activities[12].content.options[2].text`. **Nothing is written.**
3. « Importer » (`?dryRun=0`) re-validates. **If any error remains, the whole file is refused** (`saved: false`).
   Otherwise competencies are written first, then each activity in its own transaction (a failure is reported per
   item and the import can be run again safely).

Guarantees:

| Rule | Behavior |
|---|---|
| Drafts by default | Imported activities are drafts. Publication is a separate action (one by one or bulk « Publier »). |
| Published content is never overwritten | `update_draft` writes the draft only; the published version (and every student attempt pinned to it) is unchanged until someone publishes. |
| Idempotent re-import | Activities are matched by `externalId` (or by `id` from an export without `externalId`). Re-importing the same file gives `skip` for every activity with `onExisting: "skip"`. |
| Duplicate content | Same type + content + solution as an existing activity (SHA-256 `content_hash`, title excluded) → `skip`, unless `onDuplicateContent: "create"`. Duplicate `externalId`s inside one file are errors. |
| Bounded batches | ≤ 200 activities, ≤ 200 competencies, ≤ 2 MB per file. Export ≤ 1000 activities per file. |
| Audit | One `learning.activity.import` entry per written activity, one `learning.competency.import` per competency and a `learning.import` summary in `admin_audit_log`. |
| Access | `requireAdmin` + `LEARNING_STUDIO_ENABLED`. |

## 2. File structure

```json
{
  "format": "synta-activities",
  "version": 1,
  "options": { "onExisting": "skip", "onDuplicateContent": "skip" },
  "competencies": [
    { "slug": "boucles-for", "label": "Boucles for", "subject": "Algorithmique", "programmes": ["bac-informatique"] }
  ],
  "activities": [ { "...": "see §3" } ]
}
```

- `options.onExisting`: `skip` (default) or `update_draft`.
- `options.onDuplicateContent`: `skip` (default) or `create`.
- `competencies` (optional): created or updated **by slug** before the activities, so activities in the same file can
  use them. Fields: `slug`, `label`, optional `description`, `subject`, `programmes` (programme slugs, added — never
  removed). Grouping under a parent competency is done in the Studio (not imported in v1).

## 3. Activity fields

| Field | Required | Notes |
|---|---|---|
| `externalId` | recommended | Stable id `[A-Za-z0-9][A-Za-z0-9._:-]{0,99}`, e.g. `bac-info-boucles-001`. Key of idempotent re-imports. |
| `type` | yes | `single_choice`, `multi_choice`, `true_false`, `ordering`, `reorder_instructions`, `matching`, `fill_code`, `predict_output`, `find_error`, `code_challenge` (§4.1). |
| `title` | yes | ≤ 150 characters, one line. |
| `subject` | no | Label of a « Matières & formations » entry (or its id when the label is ambiguous). |
| `contentLocale` | no | Language of the text: `fr` (default), `ar`, `en`… Independent from the programming language. |
| `programmingLanguage` | no | `python`, `sql`, `javascript`… or absent. |
| `difficulty` | no | 1–5 (default 2). |
| `estimatedSeconds` | no | 10–7200 (default 60). |
| `audience` | no | `{ "type": "general" }` (default, everyone) or `{ "type": "academic", "levels": [{ "class": "bac", "branch": "informatique" }, { "class": "1ere" }] }`. Several classes allowed. `branch` omitted = all sections of that year. |
| `access` | no | `free` (default) or `premium`. Premium needs `courses`. |
| `courses` | premium | Course ids; an active, unexpired enrollment in **any** of them opens the activity. |
| `competencies` | no | Competency slugs (existing or declared in the file). |
| `programmes` | to publish | `[{ "slug": "bac-informatique", "level": "bac", "order": 10 }]` or `["anglais-b1"]`. An activity is visible to students only through a published programme. |
| `content`, `solution`, `evaluation` | yes / yes / no | Per type, §4. `solution` is never sent to a student before the server has graded the answer. |

Publishing additionally requires: at least one programme, at least one class for an academic activity, at least one
course for a premium activity.

## 4. Per-type `content` / `solution` / `evaluation`

Items given as plain strings get ids `a`, `b`, `c`… (options, ordering items) automatically.
Every type accepts `content.hints` (≤ 3 strings) and `solution.explanation` (shown after grading).

| Type | content | solution | evaluation |
|---|---|---|---|
| `single_choice` | `prompt`, optional `code`, `options` (2–8) | `answer` (option id) | `shuffle` (bool) |
| `multi_choice` | same | `answers` (ids; at least one option must stay wrong) | `shuffle`, `partialCredit` |
| `true_false` | `prompt`, optional `code` | `answer` (true/false) | — |
| `ordering` | `prompt`, `items` (in the correct order) | optional `order` (ids; default = authored order) | — |
| `reorder_instructions` | same, items are code lines (indentation kept) | same | — |
| `matching` | `prompt`, `pairs: [{left, right}]` (+ optional `distractors`) — or `left`/`right` lists | (pairs form: nothing) or `pairs: { leftId: rightId }` | — |
| `fill_code` | `prompt`, `code` with `[[1]]`, `[[2]]`… markers in order | `blanks: [["range"], ["print", "print "]]` (accepted variants per blank) | `ignoreCase`, `collapseSpaces` |
| `predict_output` | `prompt`, `code` | `output`, optional `accepted` (other exact outputs) | `ignoreCase`, `collapseSpaces` |
| `find_error` | `prompt`, `code` (≤ 60 lines) | `lines` (1-based line numbers, 1–5) | — |

Normalization (text types): CRLF → LF, trailing spaces and trailing blank lines removed; `collapseSpaces` turns runs of
spaces into one; `ignoreCase` lowercases. Nothing else is guessed: two answers are equal only under these rules.

### 4.1 `code_challenge` (« Défis de code », Code Pratique)

The student writes a Python program. The **browser** runs it against every test: each test gets its own interpreter, the input is scripted, and there are time and output limits. The server never runs student code, and a pass is history only: no XP, no learning event, no verified mastery. Example file: `docs/learning-pilot/code-challenges-pilote.json`.

| Part | Fields |
|---|---|
| `content` | `statement` (text, line breaks kept), optional `starterCode`, `examples` (1–5 `{ "label"?, "input", "output" }`), optional `hints` (≤ 3). |
| `evaluation` | `tests` (1–10 `{ "label"?, "input", "output" }`), optional `compare` (below), optional `timeLimitMs` (500–5000, default 2000, per test). |
| `solution` | `explanation`, `referenceCode` (never sent before a submission). |

Writing tests:
- `input` holds the lines that `input()` reads, separated by `\n`.
- `output` is what the program prints. The text inside `input("…")` is never part of the output.
- Each `input`/`output` is at most 500 characters, and the whole `evaluation` must stay under 4000 bytes.
- Verification supports basic Python plus the `math` and `random` modules, but not `match`/`case` or other imports.

`evaluation.compare` decides how printed output is compared with `output`:

| Value | Accepts | Refuses |
|---|---|---|
| `"lines-trimmed"` (**default** when absent) | The same lines exactly. Trailing spaces on each line and blank lines at the start and end are ignored. | Any other difference: extra text, inner spaces, upper/lower case. |
| `"whitespace"` | The same words (tokens) in the same order and case. Spaces, tabs and line breaks between them are free. | Words that are joined or split, a different order or case, extra words. |
| `"numeric"` | Optional text around **exactly one** number equal to the expected one, e.g. `Le plus grand est : 5`. | No number; several numbers (`Le max de 3, 5, 2 est 5`, `10-3=7`, `3,5`); a malformed number or one glued to letters (`5e`, `1.2.3`, `5DT`, `1_000`); `inf`/`nan`; a wrong value. |

Numeric details:
- `5`, `5.0`, `5.00`, `+5` and `5e0` are equal, and `-0` equals `0`.
- Values are compared as exact decimals: large integers digit by digit, decimals without any tolerance. `0.30000000000000004` is not `0.3`, so give the value Python actually prints, or ask for `round()` in the statement.
- A decimal comma is not a number separator (Python prints a dot), so `3,5` counts as two numbers.
- A full stop right after the number (« … est 5. ») is accepted.
- **Every** test and example `output` must be one number and nothing else (`13`, `-1`, `2.5`). Otherwise the file is refused at `evaluation.tests[i].output` or `content.examples[i].output`.
- The student sees one note under the statement: « Tu peux accompagner ton résultat d’un message. Affiche un seul nombre. »

Use `"numeric"` when the exercise asks for a single computed value and the exact wording does not matter. Keep the default when the format is part of the exercise, such as a table `n x i = produit` or the words `pair`/`impair`.

Any other `compare` value is refused at import or in the Studio with « mode de comparaison inconnu… ». If an unexpected value were somehow stored, the browser falls back to `"lines-trimmed"`, which is never looser. The comparison code lives in one place, `backend/public/js/code-output-compare.js`, shared by the browser verifier and this validation.

**Changing `compare` on an already published challenge.** Re-importing with `onExisting: "skip"` (the pilot file's default) leaves it untouched (`skip`). Instead, do one of the following:
1. Re-import the file choosing « Mettre à jour le brouillon » (`onExisting: "update_draft"`). This creates a draft for **every** existing activity in the file, so import a file that contains only the activities to change, then « Publier » them.
2. In the Studio, open the activity, add `"compare": "numeric"` to its `evaluation` JSON, save, and « Publier ».

Ready-made example: `docs/learning-pilot/code-challenges-pilote-maj-numeric.json` switches the two pilot challenges this way. Publishing creates a new version. Earlier attempts stay pinned to the version they were made on (verified by `tests/learning-code-challenges.test.js`). Changing only `compare` does not change `content_hash`, which covers content and solution only.

## 5. Example

```json
{
  "format": "synta-activities", "version": 1,
  "activities": [{
    "externalId": "bac-info-boucles-001", "type": "fill_code", "title": "Boucle de 0 à 4",
    "subject": "Algorithmique", "contentLocale": "fr", "programmingLanguage": "python", "difficulty": 1,
    "audience": { "type": "academic", "levels": [{ "class": "bac", "branch": "informatique" }, { "class": "3eme", "branch": "informatique" }] },
    "access": "free", "competencies": ["boucles-for"], "programmes": [{ "slug": "bac-informatique", "level": "bac" }],
    "content": { "prompt": "Complète la boucle pour afficher 0 à 4.", "code": "for i in [[1]](5):\n    [[2]](i)" },
    "solution": { "blanks": [["range"], ["print"]], "explanation": "range(5) produit 0…4 ; print affiche." }
  }]
}
```

## 6. Export

`GET /api/admin/learning/export` (filters: `ids=a,b`, `programmeId`, `status`, `source=published|draft`) returns the
same format. Each activity carries `externalId` (or `id` when it has none), its subject label, competency and programme
slugs, and its published version (or its draft when never published, or with `source=draft`). Read-only fields
`_status` and `_publishedVersion` are informative and ignored on import. Re-importing an export with `onExisting: "skip"`
gives `skip` for every activity (verified by `tests/learning-engine.test.js`).

## 7. Media (planned, not in Phase 1)

Images and audio will be referenced by R2 object key (`media: [{ "key": "learning/…", "alt": "…" }]`), uploaded
separately through the existing admin upload path; JSON files never embed base64. See Part II §II.5 of
`docs/LEARNING_ENGINE_PHASE0.md`.
