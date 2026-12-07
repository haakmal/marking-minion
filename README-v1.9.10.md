# Marking Minion v1.9.10 — Per-student submission extensions

Incremental overlay patch on v1.9.9. Replace **app.js**, **index.html**, and **style.css** in your existing installation. Retain your own assets and project files. Export your current marking session first and hard-refresh Edge after installing.

## What changed

- **Submission timing** now has a **Received extension** checkbox. When selected, a **New deadline** date-time field appears.
- Extensions are **per student, per assessment**. The assessment's original deadline remains unchanged and continues to apply to other students.
- Late timing, the 30-minute grace period, and numeric late penalties use the student's new deadline. The penalty formula remains **five percentage points of the maximum possible assessment mark per 24-hour band**, up to the existing five-day rules.
- If an extension is checked but the new deadline is empty, Submission timing shows **Extension deadline required**. No late deduction is calculated until a date is supplied; the original deadline is not silently substituted.
- In **group assessments**, the group submission timestamp remains shared, but each student's extension and resulting penalty can differ.
- The printed assessment and class registers identify extension deadlines. PDF page-footnotes/endnotes remain independent and unchanged.
- Session export/import and local autosave preserve extension dates. Old JSON sessions without an extension field remain supported. For each assessment, the optional `extensions` object maps student IDs to `YYYY-MM-DDTHH:MM` strings (or an empty string while awaiting the new deadline).
- Existing course-outcome resolution snapshots now include whether a student had an extension and the effective deadline at decision time; a subsequent deadline change can flag a manual resolution for review.
- Removed outdated explanatory copy in legacy print views that described penalties as a percentage *of the earned mark*. The mathematical correction from v1.9.8 is unchanged.

## How to use

1. Select the relevant assessment and student.
2. In **Submission timing**, check **Received extension**.
3. Enter the approved **New deadline**.
4. Enter or check the student's submission time. The status and penalty immediately recalculate against the new deadline.
5. To stop applying the extension, uncheck **Received extension**. This removes that student's extension record for that assessment and restores calculations against the original deadline. Export your session first if you need to retain an earlier extension record.

The interface deliberately does not attempt to verify whether an extension was approved. Confirm the date in authorised university/Moodle records.

## Validation

Run from the patch directory:

```bash
node --test tests/late-penalty.test.cjs
```

The automated tests cover the Moodle-aligned numeric calculation, grace boundaries, late penalty thresholds, competency no-deduction behaviour, individual vs group deadlines, checkbox updates, import validation, legacy JSON compatibility, and print annotations. Final visual verification in Edge is still recommended.
