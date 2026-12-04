# Marking Minion v1.9.3 — Disclosure and group-toolbar refinements

Incremental update from **v1.9.2**. Replace **`index.html`**, **`style.css`**, and **`app.js`** with the files in this ZIP; retain your assets, project folders, and JSON sessions. Export your current marking session before updating, then hard-refresh Edge.

## Adjustments

1. **Group marking controls:** The checkbox now reads **Mark individually**, with the same checkbox dimensions, typography, spacing and right-hand divider as the existing ELP/Withdrawn controls. The **Add to group** label sits immediately to the left of its search field, followed by Add. All are kept in one row where there is room; at narrower widths the search group shifts onto its own row without placing the label above the field.
2. **Disclosure header surfaces:** Class, Assessment, nested Course grading framework, Assessment setup, Course outcome, Assessment analytics, and Resolution history now share light-grey header surfaces and a consistent hover/focus treatment. The nested framework settings have a proper bordered disclosure with an arrow and an inset body. The existing settings and workspace contents are unchanged.
3. **High-priority decision:** **Change course outcome** now uses a distinctive charcoal disclosure header with a clear chevron, **Manual decision · Expand to edit** hint, high-contrast hover and focus styling. It remains collapsed until explicitly opened, and its existing course-override controls, notes and history operate as before.
4. **Version:** Badge updated to **v1.9.3**.

## Unchanged

The entire `app.js` file is byte-for-byte identical to v1.9.2. All marking calculations, competency thresholds, hurdle evaluation, course-outcome overrides, audit history, print reports, local storage keys and JSON import/export remain unchanged. The four v1.9 sample JSONs remain compatible and do not need reimporting. Existing stylesheet rules are preserved; v1.9.3 adds narrowly targeted overrides at the end.

## Acceptance checks in Edge

1. Export the current session, then install the three replacement files and hard-refresh (`Ctrl+Shift+R`). Confirm the **v1.9.3** badge.
2. Open a group assessment and compare **Mark individually** to the ELP and Withdrawn controls. The divider should separate the checkbox from **Add to group · [Name or ID] · Add**, with no gratuitous gap.
3. Test the group toolbar in a full desktop window and at half-window width. The search label should remain horizontally beside the input.
4. Expand Assessment setup, Class, Course grading framework, Assessment, Course outcome, Change course outcome, Resolution history and Assessment analytics. Each header should have a visible resting fill, distinct hover fill, keyboard focus indicator and clear expand/collapse affordance. The Change course outcome header should be intentionally more prominent.
5. Import any of the four v1.9 sample sessions and verify that group membership, marks, hurdle waivers, course-outcome overrides and history are preserved. There is no new schema or calculation.

## Automated checks

- Node JS syntax check for unchanged app.js.
- Existing v1.9.2 regression suite on all four sample configurations: session validation, numerical mark parity with v1.8.2, competency redaction, print charts, hurdle waivers and course-outcome history.
- HTML parsed with 137 unique IDs, eight `details` elements with direct `summary` children.
- CSS parsed with PostCSS and checked for all seven disclosure types' hover and resting states.
- ZIP integrity and included-file equality verified.

**Limit:** The container does not provide Edge for visual inspection, so check the responsive layout and click/hover behaviour locally.
