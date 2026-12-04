# Marking Minion v1.9.6 - Two-column print footnote experiment

**Incremental patch over v1.9.5.** Export the current session first. Replace `index.html`, `app.js`, and `style.css` from this archive, keeping the other project files and assets in place. Refresh Edge and confirm the **v1.9.6** badge. There are **no JSON schema or sample-session changes**.

## Changes

- **Smaller same-page annotations:** Footnote text is now 6pt (was 7pt), line spacing is 1.22, and the annotation heading is 7pt. This applies to notes and resolution history alike.
- **Two columns on landscape pages:** Same-page notes and resolution records flow through two balanced columns under a single `Notes and resolutions` heading. Individual reference records are kept together where possible.
- **Closer reference numbers:** A fixed 30px reference column and 7px gutter have been replaced by a content-width reference and 3px gutter. The space between note entries and paragraphs is also reduced.
- **Improved page packing:** Rather than adding independently measured row and note heights, pagination now measures the complete candidate table and all annotations in their real two-column layout, with a more conservative allowance for Edge's print layout differences. An unusually large page will use the existing endnotes fallback instead of being forcibly assigned to a printable sheet.
- **Retained styling:** The exact uploaded `style(20261204-033851).css` remains an unchanged prefix of `style.css`. All existing v1.9.5 styling also remains in place. The new rules are appended.

## Edge print-preview test

1. Load the hybrid sample with at least several assessment notes and resolution events, or use a backed-up session containing these.
2. In **Options**, check **Assessment notes** and **Resolution history**, then select **Same-page footnotes (experimental)**.
3. Print **Class summary** to A4 Landscape, 100% scale. Confirm that the table headings, student rows, note section, and page number all remain on their own page with no overlap.
4. Check that the page's N/H references appear in one of the two annotation columns at the bottom of that page. Verify that notes display in reading order (top to bottom in the first column, then the second).
5. Repeat with **Current assessment**, a long note and a longer class to check multiple pages. Test both notes-only and history-only selections as well.
6. If anything still overlaps, select **Endnotes (reliable fallback)** in Options. This changes the print layout only; no notes, history entries or rubric data are modified.

## Implementation notes

CSS provides the smaller text, tighter label gutter and two-column annotation flow; JS measures the complete rendered candidate table and the combined annotation block before assigning a row to a physical page. The printed sheet has an additional 12% height safety budget relative to its nominal 182mm A4 landscape content height, to reduce discrepancies between screen measurement and Edge's actual print engine.

These changes do not alter the underlying rubric, grade bands, hurdle logic, course outcome overrides, notes, resolution events, print scope or JSON import/export. The **endnotes** format remains available and uses a single column for legibility.

## Validation / limitation

Automated syntax and annotation tests passed for all four original v1.9 sample sessions, including numbered references, ordering, escaping and forced oversize fallback. The PDF/print renderer used by the user's Edge installation is not available in this environment, so **actual print-preview overlap is not yet verified**. Continue using the selectable endnotes mode if physical pagination remains unreliable.
