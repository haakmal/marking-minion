# Marking Minion v1.9.8 - Late-penalty calculation correction

Incremental update for v1.9.7. This is a narrowly scoped arithmetic fix; it retains all existing interface styling, including the user's colour adjustments, print pagination, competency marking and hurdle logic.

## Why the correction is necessary

Previously, for standard numerical assessments, Marking Minion multiplied the student's *earned* mark by `(1 - latePenaltyRate)`. UNSW Assessment and Feedback Procedure clause 11.6 requires a deduction of 5% of the *maximum possible assessment mark* per applicable 24-hour band. For a rubric marked out of 100, a 5% penalty is **5 marks**, not 5% of the mark the student earned.

Official UNSW reference: https://www.unsw.edu.au/governance/policy/policy-hub/assessmentandprogressionpolicy (Assessment and Feedback Procedure, clause 11.6).

## Reproducing the reported problem

- Assessment course weighting: 60%.
- Rubric criterion weightings: 25%, 20%, 25%, 15%, 15%.
- Criterion grades: PS, PS, FL, FL, FL.
- Standard midpoint bands: PS=60, FL=30.
- Rubric score before penalty: `25*.60 + 20*.60 + 25*.30 + 15*.30 + 15*.30 = 43.50 / 100`.
- Late deduction: 5% of 100 = **5.00 marks**.
- Corrected assessment result: **38.50 / 100**.
- Course contribution: `38.50 * .60 = 23.10` marks towards the overall course result.

## Behaviour retained

- The existing local 30-minute late grace period, previously configured for this tool, remains unchanged. Check institutional/Moodle configurations separately if a particular task applies a different grace rule.
- Each 24-hour band remains 5, 10, 15, 20, or 25 available marks; more than 120 hours late continues to give zero.
- Applied deductions cannot reduce the final mark below zero.
- The late penalty still applies to a manually overridden numerical assessment mark, but it does not overwrite that original mark.
- No numerical late penalty is applied to a competency-only SY/UF assessment.
- Course weighting is applied **after** the penalty, not to the raw mark or deduction beforehand.
- Existing saved marking sessions are automatically recalculated by the updated application; no JSON migration is required.
- No changes to CSS or grading-band midpoints.

## Install

1. Export your current marking session as a backup and retain your v1.9.7 application files.
2. Replace `app.js`, `index.html`, and `style.css` from the ZIP (the stylesheet is identical to v1.9.7).
3. Hard-refresh Edge and verify the **v1.9.8** version badge.
4. Reopen a numerically graded late submission. Confirm the raw mark is unchanged and the penalty deducts the expected whole number of points.
5. If desired, run `node --test tests/late-penalty.test.cjs` from the extracted directory.

## Checkpoints

The included test exercises the actual calculation functions in `app.js` for the reported Moodle example, two days late, floor at zero, grace boundary, five-day boundary, and competency late-exemption. Inspect the results in Edge for your actual session. This update does not change prior manual grade overrides or course-outcome resolution history.
