# Marking Minion v1.9.13 — Combined stacked analytics and student pins

Incremental update **from v1.9.12**. This is an interface and print-chart enhancement; it does not change marking calculations, Moodle-aligned late deductions, extensions, course-grade rounding, hurdle resolutions, or session JSON.

## Changes

1. **Combined course outcomes → Stacked:** The complete course-grade stack appears first. It is followed by a separate stack for **every assessment**, in the saved assessment order.
2. **Assessment summaries:** Each numerical assessment shows the number graded, mean, median, and standard deviation in small type above its stack. Each competency assessment shows SY, UF, and in-progress counts. Incomplete and withdrawn records are excluded from completed-grade proportions.
3. **Compact grade counts:** The FL / PS / CR / DN / HD legend now forms one left-aligned group below each numerical bar, rather than being distributed across its width.
4. **Selectable overall pins:** In combined numerical-course analytics, every student with a complete overall result receives a circular pin above the overall stacked bar, connected by a stem to their slot in the corresponding grade segment. Pins are staggered into rows for visibility. Hover for the student's name and mark; click, Enter, or Space to open the student in the marking workspace. The selected student remains highlighted.
5. **SY/FL courses:** The combined categorical course-outcome bar also appears above its individual competency assessments.
6. **Print:** When `Stacked grades` or `Both charts` is chosen for a **class summary**, print includes the combined distribution followed by individually captioned assessment stacks, in order. Competency stacks are included in hybrid reports without duplicating the older competency footer figures. Printed bars omit interactive pins. All charts retain the existing measured print-pagination system, so each title, metrics, graphic and caption moves together.

### What the pins mean

The stacked bar is a **categorical grade distribution**, not a linear numerical axis. Each completed student occupies a slot *within their FL/PS/CR/DN/HD segment*, ordered by their numerical mark (ties use a stable student-ID order). The stem identifies that student's slot. The grade segment's total width reflects **student count**, not the width of the numerical grade interval. This avoids implying that the horizontal position is a 0–100 score.

### Unchanged

- All numerical assessment marks, weighted course totals and `.5` rounding.
- Competency pass/fail thresholds, hybrid course credit and hurdle flags.
- Current-assessment Distribution and Curve charts, including their existing selectable student dots.
- Assessment-specific print scope; combined charts appear only in the class-summary scope.
- Local storage, import/export format, print notes/history and pagination options.
- All previous CSS, including user-authored colour adjustments (preserved verbatim; only a new block is appended).

## Install

1. Export a backup of the currently open marking session.
2. Back up the existing `app.js`, `index.html` and `style.css` from v1.9.12.
3. Copy the three replacement files from this patch over their v1.9.12 versions. Keep the other project assets and data files untouched.
4. Hard-refresh Edge and confirm the `v1.9.13` version badge.

## Verify in Microsoft Edge

1. Open a numerical course, select **Assessment analytics → Combined course outcomes → Stacked**. Check the overall chart, per-assessment stack order, and compact legends.
2. Click a student pin and then focus a second pin with Tab and press Enter/Space. The marking workspace should select the corresponding student; selection should be visible on the overall stack.
3. Check a hybrid class: competency tasks must show categorical SY/UF/in-progress counts, **not** invented numeric grades.
4. Check an SY/FL course: combined competency outcomes should precede each assessment.
5. Print a class summary with **Stacked grades**, then with **Both charts**. Check figure order, page breaks and caption grouping at your intended paper size and scaling.
6. Check a class with no fully complete course marks. Its individual assessment stacks must remain visible.

## Automated regression checks

From the extracted directory, with Node.js installed:

```sh
node --test tests/*.test.cjs
```

**37 passing tests** in the release build: grade-boundary rounding, late penalties and student extensions, print layout, new chart hierarchy, competency counts, pin collision staggering and selection, compact legends, print figure sequencing, and preservation of the previous CSS baseline.

Browser print-preview rendering, hover tooltips and very large class cohorts should still be checked in Edge; the automated tests do not substitute for that visual validation.
