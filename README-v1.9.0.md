# Marking Minion v1.9.0 — Competency grading and hurdles

Incremental release built on **v1.8.2**. Replace `app.js`, `index.html` and `style.css` in your existing Marking Minion installation. Keep your `assets/` directory and any other project files. The stylesheet incorporates the custom changes in the v1.8.2 baseline supplied for this series.

**Before testing:** export your current session JSON. Importing any sample replaces the current local workspace. Test in a separate browser profile or export first.

## What is new

- A **course grading framework**: Traditional numerical, Traditional numerical with competency hurdles (hybrid), or Successful (SY/FL) with competency hurdles.
- An **assessment rubric grading system**, independent of Individual/Group work: Standard (FL–HD) or Competency (US/SY).
- Competency criteria use **US = 0** and **SY = 100** internally. Assessment outcomes can require **all criteria SY** (default) or an adjustable **weighted competency threshold**. An unmarked criterion is *incomplete*, not US.
- Required **hurdles** can be competency tasks (SY required) or numerical assessments with a minimum mark.
- The **SY/FL course framework** requires all assessments to be competency hurdles, does not produce a numerical overall mark, and is not represented as WAM.
- The **hybrid framework** supports either an **unweighted competency hurdle** (weight 0) or an **explicit credit-bearing competency task**, which awards its full configured contribution when SY and zero when US. Contributing weights (standard plus eligible competency) must total 100%. This is an assessment-design choice and must reflect the approved course outline.
- The **course outcome panel** reports unmet hurdles and supports manual hurdle waivers and course outcome overrides. Notes are optional. Every action adds a timestamped local history entry and a snapshot of existing evidence. Original rubric selections are never replaced by a waiver or course outcome override. Changing subsequent marking data flags earlier resolutions for review.
- **UF** may be manually selected only in the hybrid framework with an unmet essential hurdle and a numerical course mark between 40 and 100. UF is never assigned automatically. The SY/FL framework permits only SY or FL for manually recorded course outcomes.
- Competency analytics report **SY, US/review and incomplete**, not a normal-distribution curve. Combined hybrid analytics use numerical marks and include hurdle-status summaries.
- Print registers and clipboard output distinguish numerical marks, internal competency points, reported outcomes and hurdle overrides.
- JSON session export now uses version **3**. Existing version-2 sessions remain importable, defaulting to traditional numerical grading.

### Late submissions and compliance

Numerical assessments retain the v1.8.2 indicative late deductions. **Competency assessments record submission lateness but do not automatically deduct numerical marks or change SY/US status**, consistent with UNSW's competency grading guidance. Check the approved assessment procedures, Moodle, extensions and course outline before finalising grades.

**Local-first caution:** The change log records date, time, nature of change and evidence snapshots, but this local app cannot authenticate the person who made a decision or make a tamper-proof audit trail. University systems remain authoritative.

## Four independent sample sessions (30 students each)

| JSON file | Framework | Demonstrates |
|---|---|---|
| `samples/sample-traditional-numerical.json` | Traditional | Standard group/individual assessments, late penalties, overrides, student notes, ELP, withdrawals and incomplete marks. |
| `samples/sample-hybrid-numerical-competency.json` | Hybrid, unweighted hurdles | Numerical assessments weighted 40/60; group competency *all SY* hurdle, individual *threshold* hurdle; hurdle waiver and outcome override history. |
| `samples/sample-hybrid-awarded-competency-credit.json` | Hybrid, awarded competency points | Numerical assessments weighted 30/20, group competency hurdle awarding 50 points when SY, plus a separate unweighted threshold hurdle. |
| `samples/sample-sy-fl-competency.json` | SY/FL | Three competency hurdles; group and individual work; all-SY and weighted-threshold rules; no numeric course grade, manual resolution history. |

The sample data is fictitious. Some entries intentionally include an incomplete record or an unmet hurdle; the application must **not** silently turn these into completed, satisfactory outcomes. Some historical entries demonstrate how an older decision can require review following changed evidence.

## Recommended verification in Edge

1. Back up your real session, replace the three project files, and hard refresh.
2. Import the traditional sample. Compare students' marks and print output to v1.8.2; no existing numerical grades should change.
3. Import the two hybrid samples separately. Verify a failed competency hurdle is flagged and that the credit-bearing task awards 50 points **only** when SY.
4. Inspect both competency calculation modes. Test an unfinished criterion, all-SY result, and a weighted score at the threshold.
5. In a hybrid student record with an unmet hurdle, select **Override hurdle**, add no note, and inspect the history. Reverse it, then record and reset a manual course grade. Verify original criterion selections are unchanged.
6. Change a relevant mark after recording a resolution and verify the interface indicates that the resolution needs review.
7. Compare the assessment and combined-course print views, especially late submissions, group membership, numerical weighting and recorded outcome indicators.
8. Import the SY/FL sample. Check that no course numerical mark or numerical late penalty is produced.

## Constraints

- Changing the rubric grading system of an assessment **already containing marks** is blocked to avoid silently reinterpreting the saved evidence. Create a new assessment instead.
- Changing course frameworks does not destroy existing marking records. If the existing assessments are incompatible with the new framework, the setup panel reports issues and suppresses indicative final results until corrected.
- The course outcome override does not overwrite the original numerical mark, and a hurdle waiver does not award marks that the original assessment did not earn.
- The current app does not manage official extension approvals, reassessment attempts, multi-user authorisation or certified institutional WAM calculations.

UNSW reference: https://www.teaching.unsw.edu.au/assessment-methods/grading-giving-feedback
