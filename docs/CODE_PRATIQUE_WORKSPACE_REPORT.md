# Code Pratique — workspace polish and Focus Mode (Phase 3C UX)

Date: 2026-12-08. Local commit, not pushed or deployed. No migration, dependency or service added.

## What changed

| Area | Before | After |
|------|--------|-------|
| Challenge | Statement and test results stacked above three short panels | Statement column on the left (default 32 %, resizable from 22 % to 55 %, collapsible), editor on the right over a tabbed results panel |
| Results | Console and Variables as narrow columns; tests inside the statement | One panel with tabs: Console, Tests (challenges only, with a passed/total badge) and Variables. Bugi and « Effacer » sit in its bar |
| Catalogue | Pushed the editor down | Drawer over the workspace (✕ or Escape closes it); the editor and its draft stay in place |
| Normal mode | Three columns | Editor across the full width, results panel below; no empty statement column, no Tests tab |
| Phone | Statement stacked above the editor and console; separate Console and Variables tabs | Énoncé / Code / Résultats views (Code / Résultats without a challenge). The Exécuter / Vérifier bar stays under every view |
| Focus Mode | — | « Mode focus » button in the toolbar (« Quitter le mode focus » to exit) |

**Layout controls** (editor header, results bar):
- show or hide the statement;
- maximize the editor (the results panel shrinks to its tab bar; a tab or Exécuter reopens it);
- expand the console (a shorter editor that keeps Exécuter);
- restore the default layout.

**Dividers** (`role=separator`):
- drag them, or use the arrow keys (Shift for bigger steps, Home and End for the limits);
- double-click a divider to reset it.

Preferences are kept in `localStorage synta:cp-workspace`. CodeMirror is refreshed after every size change.

**Automatic tab switching:**
- Exécuter (the button or Ctrl + Entrée) shows Console.
- Vérifier ma solution shows Tests.
- On a phone, both also open Résultats.
- A failed test opens with its input, expected and obtained output, and an explanation. The correction stays one link away.

## Focus Mode

**What it does:**
- Adds `html.cp-focus`, which hides the site header (wallet, notifications, profile) and the sidebar.
- Pins the page to the viewport. Its height comes from `visualViewport`, so the virtual keyboard is accounted for.
- Asks for native fullscreen on `<html>`.

**Exiting and fallback:**
- If the browser leaves fullscreen (Escape, a gesture or F11), the `fullscreenchange` event restores the layout.
- Without the Fullscreen API (older iOS Safari), or when the browser refuses the request, the same class gives an immersive mode. The button or Escape exits it.
- While an `input()` prompt is open, Escape answers the prompt and does not exit Focus Mode.
- Moving to another page (Turbo) exits Focus Mode.

**What it never does:** nothing is moved, rebuilt or reloaded. Code, cursor, scroll position, undo history, console output, variables, test results, drafts and a running program (including one waiting on `input()`) are kept.

**Where it works:** Solo, challenges and Ensemble. Not in lesson embeds.

## Not changed

- the run engines (Skulpt and Pyodide), `input()`, Bugi;
- the verification worker, its security limits, time and output caps;
- the `code_challenge` model;
- the pending migration (checksum unchanged);
- access and audience checks;
- draft isolation (`synta:code-pratique:challenge:<id>` and the normal draft);
- XP and achievements;
- Entraînement and the Quiz du jour;
- course `.py` handoff and lesson embeds.

**Ensemble** keeps its own three-panel layout and its phone tabs: the workspace does not mount when `#cp-room-editor` exists.

## Files

- New:
  - `backend/public/js/code-workspace.js`
  - `backend/public/css/code-workspace.css`
  - `backend/tests/code-workspace-browser.test.js`
- Changed:
  - `backend/public/js/code-challenges.js` (v2: workspace hooks only)
  - `backend/views/pages/code/index.ejs` (asset links)
- Docs and screenshots: this report and `docs/learning-pilot/phase3c-workspace-screenshots/` (`before-*` and `after-*`).

## Tests (run 2026-12-08, disposable PostgreSQL 18 and headless Chrome)

`code-workspace-browser` passes. Covered by assertions and screenshots:

**Normal mode**
- full-width editor and no Tests tab;
- a short program, then the 70-line program;
- a 10 × 10 matrix and a long output scrolling inside the console;
- Console and Variables tabs;
- the sidebar rail toggle resizes CodeMirror.

**Layout**
- expanded console;
- dragging and keyboard on the dividers;
- maximize the editor;
- reset.

**Focus Mode**
- entering and leaving from a trusted click;
- code, cursor, undo history, console and editor instance identical afterwards;
- undo still works;
- exit through `fullscreenchange` and by the button, with a Fullscreen API stand-in;
- immersive fallback and Escape;
- `input()` answered while in focus;
- in a challenge: the statement kept, Exécuter and Vérifier visible, verification inside focus, results kept after exit.

**Challenge**
- statement ≈ 32 % of the width, at full height, scrolling on its own;
- dragging and collapsing the statement;
- collapsed state and width kept after a reload;
- success (4/4 badge, correction shown) and failure (failed test opened with input, expected, obtained and an explanation).

**Drafts and catalogue**
- the catalogue drawer does not push the editor; Escape closes it;
- the normal draft is restored after leaving a challenge;
- drafts of two challenges are kept when switching between them.

**Desktop** at 1280 and 1440 px.

**Phones (320, 375, 390 px)**
- no horizontal overflow;
- view and tab touch targets ≥ 44 px;
- Exécuter and Vérifier visible and not under Bugi;
- Vérifier opens Résultats › Tests; Exécuter opens Résultats › Console;
- long code wraps and scrolls inside the editor;
- `input()` works in normal mode;
- Focus Mode with `--cp-focus-vh` set.

**Ensemble page shell (1280 and 375 px)**
- layout, DOM ids and phone tabs untouched;
- Focus Mode in and out.

**Regressions:**
- passing: `learning-code-challenges` 9/9, `content-security-policy` 7/7, `security` 41/41, `learning-types` 9/9, `learning-practice-hub` 7/7, `learning-daily-quiz` 7/7, `learning-player`;
- pre-existing failures, which also fail on 2870e60:
  - `sidebar-rail-browser`: the « tooltip on hover » check; and the CodeMirror width check, which runs while the failed tooltip test has left the rail collapsed;
  - `profile-menu-browser`: the « focus moves into the menu » check on `/dashboard`.

## Limitations

- Headless Chrome refuses real fullscreen, so native fullscreen was checked through its events with a stand-in. Check it once in a real browser.
- The virtual keyboard was not driven on a real phone. Layouts use `visualViewport` and no `dvh`-only rules, for iOS 15.
- Only the Ensemble page shell was checked. A live Ensemble session (WebSocket, the shared editor) was not run in this test.
- On a phone, Bugi still floats over the bottom-right corner of the editor and console. Both have extra bottom padding, so the last lines and the controls can be scrolled clear of it.
