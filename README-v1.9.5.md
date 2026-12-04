# Marking Minion v1.9.5 — Print options and referenced annotations

**Incremental patch from v1.9.4.** Replace `index.html`, `app.js` and `style.css` with the versions in this ZIP; keep all other assets, your local session, and existing JSON samples. Export a session backup before installation, then hard-refresh Edge.

This release uses the user-supplied `style(20261204-033851).css` **verbatim as the beginning of `style.css`**. The v1.9.5 rules are appended. In particular, custom disclosure colours, hurdle borders and charcoal course-outcome controls are preserved.

## Print options

In the top-right print control, open **Options**. The two switches are independent:

- **Assessment notes** — include the note for each student on the assessment(s) being printed.
- **Resolution history** — include the recorded manual hurdle-resolution events, dates, and optional notes. For a class summary, all events appear; for a single-assessment register, only events specifically associated with that assessment appear. Course-level outcome changes are included in the class summary.

Both options default to **off**, so the normal print register has no inline note/history rows. The choices are kept in a separate browser-local print preference, not inside the marking session JSON. The marks, student notes, and original audit history are never removed from the application.

When at least one switch is on, choose **Annotation placement**:

- **Same-page footnotes (experimental)** — a numbered `N1`, `H1` reference sits next to the student's name; each A4-landscape register page is assembled in JavaScript with its matching annotations below the rows. Notes and histories are displayed at the *bottom of that page*, separated by a thin rule. The table headings repeat on continuation pages.
- **Endnotes (reliable fallback)** — references still appear beside names, but full annotations are gathered into a separate section after the register's charts/captions.

If a student's annotations are too large to safely place on the same page with their row, the renderer switches that print run to endnotes automatically and shows a short explanatory message in Options. This is a non-destructive print-only fallback; it does not change the selected preference or stored notes.

## What changed

1. The legacy inline `print-student-note-row` elements are removed from *both* the traditional numerical and hybrid/competency print paths, even when print annotations are off.
2. Notes and resolution history are referenced from the student name and rendered separately only when selected.
3. The same formatter handles the class summary and individual assessment reports, including group marking and withdrawn students.
4. Page-specific mode measures rendered row/annotation blocks in an off-screen stage and assigns them to fixed-height A4 landscape print sheets. A safety allowance reduces but does not eliminate browser-specific pagination differences.
5. No changes to rubric calculations, competency thresholds, hurdles, waivers, course-outcome overrides, analytics, data import/export or JSON schema.

## Edge validation checklist

1. Back up the session and install this v1.9.5 patch over v1.9.4. Confirm the version badge.
2. With both boxes unchecked, print a **Class summary** and verify there are no extra per-student note/history rows.
3. Turn on **Assessment notes** only; verify `N1`, `N2`, etc. appear next to the relevant names and matching notes appear at the bottom of the same physical page.
4. Turn on **Resolution history** as well using the hybrid sample. Verify `H1`, `H2`, etc. retain the original event order and timestamps. Confirm the full history is printed rather than only the latest event.
5. Print a **Current assessment** report; verify that notes from *other* assessments and course-level history do not appear.
6. Inspect a longer class and a record with a long multi-line note. Check that annotations neither overlap the register nor run off the paper. Use A4 landscape with scale **100%** for the first test, allowing the CSS page margins.
7. If a page has clipped text, annotations placed onto the next sheet, or an unexpected extra blank page, select **Endnotes (reliable fallback)** in Options and reprint. This keeps the report usable while pagination can be tuned for your version of Edge.
8. Export and reimport the marking JSON and confirm notes and manual resolution history are still present, irrespective of what you included in print.

## Validation completed in the build environment

- `node --check` passed.
- HTML structure/unique IDs and CSS syntax passed; the supplied CSS was verified byte-for-byte as the prefix of the final stylesheet.
- Unit checks covered all four v1.9 sample sessions (30 students each), correct note/event selection and numbering, HTML escaping, and preservation of row ordering through simulated page splitting.
- Grading and saved session schema are unchanged, aside from a separate local print-preference key.

**Limit:** Edge's actual print preview, physical-page layout and printer-margin behaviour could not be verified in this environment. Same-page footnotes remain explicitly experimental; use the selectable endnotes mode if any page fails to lay out correctly.
