# Marking Minion v1.9.12 — Stacked grade analytics and whole-mark course results

This incremental patch upgrades **v1.9.11**. It does not overwrite the user's session, change the JSON export format, or modify the existing grading criteria, submission timings, extensions, or hurdle-resolution records.

## Installation

1. In Marking Minion v1.9.11, export a session JSON as a backup.
2. Retain a copy of your current application files (or commit them in Git).
3. Overlay `app.js`, `index.html`, and `style.css` from this archive onto the existing app.
4. Hard-refresh Edge and verify the header displays **v1.9.12**.
5. Reopen your saved session and verify a couple of course totals before printing.

## Analytics — Stacked view

The analytics panel has **Distribution**, **Curve**, and **Stacked** buttons. Stacked draws one horizontal bar segmented into FL, PS, CR, DN, and HD, using the existing grade colours and classification boundaries. The chart shows a legend with grade counts and interactive SVG tooltips containing the count and share.

- **Current assessment:** counts only completed numerical assessment results.
- **Combined course outcomes:** counts only completed numerical course results, after the whole-mark rounding described below.
- **Competency assessments / SY/FL course:** retain their existing SY/UF/In progress categorical stacked display, rather than forcing numerical grade bands.
- Withdrawn and incomplete records continue to be excluded from numerical grade distributions.

## Printing — Chart choice

Under **Print > Options > Numerical grade chart**, choose:

- **Distribution + curve** (existing output; default for compatibility)
- **Stacked grades**
- **Both charts**

This choice is independent of the analytics button and remembered with the existing **local print preferences**, not written into the marking-session JSON. All selected numerical chart figures, including their captions, pass through the existing measured page-placement system; a chart moves to the next sheet if necessary. Competency categorical charts remain available as before and are not replaced by numerical views.

## Whole-mark course result

The final **combined numerical course mark** is now rounded to the nearest whole mark, with an exact half rounding up:

| Unrounded course total | Reported course mark |
| ---: | ---: |
| 49.4 | 49 (FL) |
| 49.5 | 50 (PS) |
| 50.4 | 50 (PS) |
| 50.5 | 51 (PS) |
| 84.5 | 85 (HD) |

Round only *after* computing the complete weighted total (including configured competency credit and numerical late penalties). **Individual assessment marks remain precise** and are not rounded to whole marks. Printed weighted contributions retain their existing precision. The overall course grade band and course-result analytics are determined using the rounded course mark. Hurdle thresholds remain based on their underlying assessment outcomes, not a rounded course total.

No numerical mark is invented for a competency-only SY/FL course. No manual resolution is overwritten.

## Validation

Run `node --test tests/*.test.cjs` in the unzipped release directory. The included suite checks existing submission and extension behaviour, rounding and grade boundaries, stacked chart counts and labels, print chart choices and HTML controls.

**Printing limitation:** Edge/A4 landscape is the authoritative visual pagination test. If choosing **Both charts** causes a register with many footnotes to span an additional page, that is expected; the browser's physical print preview should still be checked for overflow or clipping. The print paginator and stored data have not otherwise changed.

## Rollback

Replace the three application files with your saved v1.9.11 copies. Your marking session JSON and original notes/resolution records are compatible with both versions. The additional saved print preference is ignored by v1.9.11.
