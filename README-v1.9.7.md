# Marking Minion v1.9.7 — Print pacing and graph placement

Incremental update from **v1.9.6**. Replaces `app.js`, `index.html`, and `style.css`. The user-supplied stylesheet `style(20261204-033851).css` is retained exactly as the beginning of `style.css`; no existing style rules or grading algorithms were removed.

## Updates

1. **True superscript annotations beside the student's name.** `N1`, `H1`, or `N1, H1` is inserted as a small typographic superscript inside the name span, ahead of ELP and group indicators. The printed notes/endnotes retain their full reference identifiers.
2. **Closing advisory stays with the register if space permits.** It is measured as an independent block rather than unconditionally falling into the next physical page.
3. **Endnotes use available space.** The explicit `page-break-before: always` rule is removed. Endnotes can start immediately after the table when that page has room; the print engine continues them on later pages naturally when needed.
4. **Measured graph placement.** Each chart `figure`—including heading, graph, legend, and concluding note—is a single placement unit. The renderer tries the space left on the final register page, then a continuation sheet. Multiple graphs are considered in their original order, never split between sheets.
5. **Safer print fallback.** A segment too large for a dedicated page falls back to native print flow (with endnotes when applicable), rather than being forced into an overflowing fixed-height sheet.
6. **No changes to grading or session storage.** All four v1.9 sample configurations remain compatible; the notes/history options stay independent and off by default.

## Install

1. Export the current session to JSON as a backup and keep your working v1.9.6 files.
2. Copy the three application files from this ZIP over your existing files. Do not overwrite other user assets.
3. Hard-refresh Edge. Check the **v1.9.7** badge.
4. Print the **Class summary**, using A4 landscape, 100% scale and the project's 12 mm margins. Do a second check with the **Current assessment** scope.

## Print-preview checks in Edge

- With notes and history enabled and **Same-page footnotes** selected, confirm superscript references immediately follow each student's name; combined references appear as e.g. `N1, H1`.
- Confirm the last page of the register contains the advisory whenever sufficient height remains.
- Confirm each graph is placed immediately after the previous content if it fits, or begins whole on the next page. The explanatory graph note should stay with its graph.
- Check a hybrid course summary containing several competency graphs; verify no graph legend or caption is separated or clipped.
- Switch to **Endnotes** and verify they start on the same page if room remains below the register, instead of always starting on a fresh sheet.
- Check the first and last pages for header/table overlap and unintended blank pages. If Edge changes paper size, scaling, margins or headers/footers, rerun the preview: physical pagination can vary.

## Technical scope and limits

- The same off-screen page measurement process is used for register rows, two-column annotations, the closing advisory and each full chart `figure`. It runs only when preparing a print document, not during normal marking.
- Register page allocation retains a conservative safety allowance; chart-only pages have a separate allowance so a fitting graph is not discarded needlessly.
- Explicit endnotes and exceptionally oversized content retain native browser pagination. Edge's print output is the final authority, and page-size/scale differences can change fit decisions.
- Print-option preferences live separately in local storage and are not included in exported grading sessions.

## Reversal

Restore the v1.9.6 `app.js`, `index.html` and `style.css`, then hard-refresh. The session data is unchanged.
