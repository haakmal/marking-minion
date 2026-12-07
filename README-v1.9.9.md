# Marking Minion v1.9.9 - Grace-period timing label

Incremental update for v1.9.8. This is a narrowly scoped presentation fix: the existing 30-minute grace window now reads **On time (within grace period)**, rather than describing the submission as late while also saying it is within grace.

## Display rules

| Submission time relative to deadline | Display | Standard numerical late deduction |
| --- | --- | --- |
| Before or exactly at deadline | On time | None |
| 1 through 30 minutes after deadline | On time (within grace period) | None |
| 31 minutes after deadline | Late 31m | 5 points (first penalty band) |
| Missing submission or deadline | — | None |

The shared timing formatter is used by the **Submission timing** workspace panel and printed registers; the new grace label is consistent in both. The late warning indicator is not shown for submissions within grace.

## Compatibility and preservation

- The automatic late deduction formula corrected in v1.9.8 is unchanged: the deduction is based on the available assessment mark, not the earned mark.
- The grace-period calculation, numerical marks, grading frameworks, manual overrides, saved JSON schema, hurdle logic, group submission timing, and print pagination are unchanged.
- `style.css` is byte-for-byte identical to the v1.9.8 stylesheet and retains the user's colour customisations.
- No stored records are rewritten; timing status is derived from the saved deadline and submission time.

## Install

1. Export your current session as a backup and retain the v1.9.8 files.
2. Replace `app.js`, `index.html`, and `style.css` with the files in this ZIP.
3. Hard-refresh Microsoft Edge and confirm **v1.9.9** in the header.
4. Enter a submission 15 minutes after the deadline. Confirm **On time (within grace period)** and no late deduction. Enter 31 minutes after the deadline and confirm the existing 5-point deduction.
5. Optional: run `node --test tests/late-penalty.test.cjs` after extracting the ZIP.

The institutional/Moodle late policy is authoritative; the 30-minute grace period remains a configuration assumption established for this tool, not a universal UNSW rule.
