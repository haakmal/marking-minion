# Marking Minion v1.9.11 — Submission timing and print placement

Incremental overlay patch on **v1.9.10**. Replace `app.js`, `index.html`, and `style.css` in your installation, keeping other project files and marking-session data. Export a session backup first and hard-refresh Microsoft Edge after installing.

## Updated workspace

- **Submission timing** retains its two-column layout, now with consistent label treatment for **Assessment deadline** and **Student submission**.
- The **Received extension** checkbox stays beneath those fields. When checked, the read-only assessment deadline display in the **same position** is replaced by an editable date-time input for that student's extended deadline. The separate *New deadline* row has been removed.
- Unchecking **Received extension** restores the original assessment deadline display and original penalty calculation.
- This is a presentation change only: the student's extension is still recorded per student and per assessment, without altering the assessment-wide due date. An enabled extension with no date still shows **Extension deadline required**.

## Assessment-specific printing

- Submission timestamps, derived lateness status, and approved extension deadlines are grouped **beneath the student's name** in the assessment-specific register.
- These details are no longer appended to narrow Grade or Hurdle cells, removing a common source of clipped extension dates.
- Hybrid and competency assessment printouts now label the narrow final column **Hurdle**, rather than *Hurdle / timing*. The name column is wider and the Hurdle column narrower. Both the Edge print styles and the off-screen pagination measurement stage use the same widths.
- **Overall class summaries are unchanged**: timing and extensions remain beneath their respective assessment cells because that presentation was already working.
- The two-column footnotes, numbered superscript references, endnotes fallback, graphs, and page-fit logic are retained.

## Validation

Run the bundled regression tests:

```sh
node --test tests/*.test.cjs
```

Tests cover grading and extension behaviour, the two report types in both print scopes, correct placement of extension detail, and a missing extension date. JavaScript syntax and CSS syntax are also checked. Physical Edge print preview remains the final check for page layout and break placement.
