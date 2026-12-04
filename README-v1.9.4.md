# Marking Minion v1.9.4 — Disclosure contrast and course-outcome hierarchy

Incremental update from **v1.9.3**. The ZIP includes full replacement copies of `index.html`, `style.css`, and `app.js`, each based on the distributed v1.9.3 patch. Keep all assets and your JSON sessions. Export your session before installing, then hard-refresh Microsoft Edge.

## Changes

1. **Disclosure contrast:** All ordinary collapsible headers in setup and the marking workspace now use a defined neutral-grey background (`#dedede`) with a distinct hover background (`#cdcdcd`). The surrounding panels stay white and the page stays light grey.
2. **Unmet hurdle header:** The *Course outcome* header gains a pale red background, red text and a solid red inner accent **only when a required hurdle remains unmet**. An unmet hurdle continues to be shown even if a separate indicative course-outcome override was recorded. Pending and waived hurdles do not trigger this red header.
3. **Identify the missed task:** On expansion, the specific unmet assessment row receives a pale-red background and dark-red assessment name/status, keeping met, pending and waived tasks visually neutral. The explanatory line is red for these cases as well.
4. **Manual course-outcome editor:** The **Change course outcome** header and its entire edit form now form a coherent charcoal panel, with readable light labels and white entry fields. The hint **Manual decision · Expand to edit** is grouped immediately to the left of the disclosure chevron rather than floating in the centre. The hint disappears when the editor is open.
5. **Version:** v1.9.4.

## Unchanged

All grading, hurdle thresholds, manual waiver and override operations, audit history, export/import structure, group marking, analytics and print styles remain unchanged. `app.js` adds only visual state classes for unresolved hurdle states. The earlier sample JSONs work without reimporting.

## Install and verify

1. Export a backup of your current marking session.
2. Replace the project's `index.html`, `style.css`, and `app.js` using the ZIP files. Do not delete your `assets/` directory.
3. Hard-refresh Edge (`Ctrl+Shift+R` or `Cmd+Shift+R` on Mac) and confirm v1.9.4.
4. In an assessment with a failed compulsory hurdle, confirm that the **Course outcome** header is pale red, and that the particular task is also red after expanding it. A manual course-outcome override must **not** erase that warning.
5. Check a student with all hurdles met, a pending hurdle, and a waived hurdle: those states should not use the unmet-hurdle red styling.
6. Expand **Change course outcome**: the explanatory hint should sit next to the right-hand arrow when closed; the entire editor should be charcoal when open. Confirm record/reset and optional note still work.
7. Open the settings panel and Assessment analytics. Their disclosure headers should have stronger neutral-grey resting and hover fills, without losing keyboard-focus visibility.

## Automated checks

- JavaScript parses and the v1.9.2 regression test passes on all four sample session configurations.
- All 30 legacy numerical course marks remain identical to v1.8.2.
- New targeted state tests verify unmet, met/pending and waived hurdle warning transitions.
- HTML IDs remain unique, CSS parses, and the ZIP is checked for integrity.

**Visual limitation:** Browser screenshots and Edge print preview were not available in this environment; inspect colours and the narrow-screen layout in your local browser.
