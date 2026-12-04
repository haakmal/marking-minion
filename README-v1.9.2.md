# Marking Minion v1.9.2 - Print and workspace refinements

Incremental update from **v1.9.1**. Replace `app.js`, `index.html` and `style.css` in the existing project. Existing `assets/`, session exports and saved student records are retained. Export the current session before installing, then hard-refresh Edge.

## Changes

1. **Print hurdle clipping:** Framework print registers now use a fixed-width table layout. Hurdle and timing cells, headers and small captions wrap within the printable page width instead of expanding the table beyond the page.
2. **Competency print charts:** A categorical SY/UF/In progress distribution appears beneath each printed competency assessment. Class-summary prints include one chart for every competency assessment; hybrid summaries retain the numerical course-grade graph as well. Withdrawn students are excluded. Charts do not present competency selections as WAM marks or use a normal curve.
3. **Visible disclosures:** The Change course outcome and Resolution history sections now have grey header surfaces, explicit chevrons, hover/focus feedback, and an “Expand to edit” hint. The Course outcome and Assessment analytics disclosure headers also have subtly different backgrounds.
4. **Group toolbar:** The individual-mark checkbox, Add to group label, search and Add button occupy one compact, wrapping control row above the table.
5. **Competency workspace:** The grade sub-line says “In progress” until the rubric is complete, then is empty. It no longer reports criterion counts.
6. **UF labels:** UI, grade-copy output, analytics and print records now use **UF** for an unsatisfactory competency selection/outcome, as requested. The persisted criterion selection key remains `US` for full compatibility with v1.9.0/v1.9.1 JSON sessions and resolution evidence. **Important UNSW distinction:** Official UF is a *course-level* Unsatisfactory Fail for an essential component in a hybrid numerical course, not a standard criterion grade. In the rubric, UF is a local display shorthand for unsatisfactory; it does not automatically assign an official UF course grade. Verify decisions in Moodle.

## Unchanged

- The grading engine, competency thresholds, hurdle calculations and waivers, course outcome overrides and audit history.
- Original rubric criterion selections and exported JSON schema version 3. Historical `US` selections remain intact in stored data and the four v1.9 sample JSONs continue to import.
- Traditional numerical grading, late penalties, group marking, withdrawals, analytics calculations and all saved user settings.

## Edge acceptance checklist

1. Export a backup, install the three files and hard-refresh Edge. Version should show **v1.9.2**.
2. Import a hybrid sample, select a competency assessment and confirm the two band choices display **UF / SY**. A missing criterion leaves “In progress”; a completed assessment has no criterion-count sub-line.
3. In Group marking, confirm checkbox, label and search are adjacent above the member table and wrap naturally at half-window width.
4. Expand Course outcome and confirm Change course outcome and Resolution history look expandable and show their controls.
5. Print the **class summary** and one **competency assessment**. Confirm the hurdle column wraps, all columns remain on the page, and competency distribution bars with counts appear after the register. Print the numerical assessment to confirm the existing numerical graph remains available.
6. Verify a saved v1.9.1 session retains marks, group membership, history and override actions; test restoring a waiver and undoing a course-outcome override.

Note: Automated structural and logic checks passed; graphical print-preview validation in Edge remains necessary.
