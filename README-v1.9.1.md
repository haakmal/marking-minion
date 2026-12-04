# Marking Minion v1.9.1 - Interface simplification

This is a minimal incremental update to v1.9.0. Replace `index.html`, `app.js`, and `style.css` in your existing project. Leave `assets/` and any unrelated files in place. Export your current session JSON before updating.

## Changes

- Setup now has compact collapsible **01 / Class** and **02 / Assessment** stages, alongside **03 / Rubric**. Course grading framework settings sit in a nested disclosure under Class. Existing controls, selectors, data and validation remain available.
- The course-outcome panel is a closed-by-default disclosure. Its summary identifies the specific assessment(s) whose hurdle remains unmet or pending. The detailed view separates calculated result, recorded outcome, individual hurdle statuses, optional manual resolution and history. Original marks and the existing resolution history remain unchanged.
- Competency rubric choices use two evenly sized US/SY options, with selected/hover feedback and a readable criterion outcome. The heading reports the number of criteria marked, not internal points. Selecting an already-selected option still clears it.
- Competency-point readouts have been removed from the roster, group table, other-assessment preview, grade-copy output, and competency print records. Numerical values are still used **internally** for the configurable competency-threshold calculation and explicitly awarded hybrid course credit; they are not presented as competency marks.
- Numerical late-penalty indicators use red text rather than a coloured box. This is presentation-only; the v1.9.0 late calculation is unchanged.

## Behaviour that is deliberately unchanged

- Course frameworks, assessment grading rules, configured hurdle thresholds, competency credit and numerical course weighting.
- All rubric marks, linked group records, overrides, waiver records, timestamps, and evidence snapshots.
- JSON schema version 3, import/export, withdrawal handling, analytics, numerical late penalties and the authoritative Moodle advisory.
- Four v1.9.0 sample JSON sessions remain compatible; their data need not be regenerated or imported again.

## Test in Edge

1. Export a backup of the current class. Replace the three files and hard-refresh.
2. Open assessment setup. Expand Class, then Assessment, then inspect Criteria. Change the class framework through the Class sub-panel only if testing with a backup session.
3. Import or use an existing hybrid or SY/FL sample and choose a competency assessment. Select US and SY for different criteria, then click a selected choice again to clear it.
4. Inspect another student's rubric where one assessment is SY but a different required hurdle is not met. The closed course-outcome summary should name the unmet assessment.
5. Expand Course outcome, inspect original status, optionally waive an unmet hurdle, reverse it, and inspect history. Check both current and class-summary print previews.
6. In a numerical assessment, enter a late submission and confirm the numeric penalty is unchanged while the red treatment is plain text.
7. Confirm the numerical sample still shows the established marking and roster UX.

Automated checks cover all four sample imports, student renders, print scopes, resolution/reversal actions, competency point redaction and 30 numerical course-mark regression comparisons against v1.8.2. Visual Edge testing remains necessary.
