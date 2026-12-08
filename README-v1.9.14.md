# Marking Minion v1.9.14 — Compact stacked-chart student markers

Incremental update for v1.9.13. Replace `app.js`, `index.html`, and `style.css` in the existing Marking Minion installation. Keep your other project files and assets; export your session before updating and hard-refresh Edge afterward.

## Change

- In **Analytics → Combined course outcomes → Stacked**, student markers are now circles resting just above the upper edge of the combined grade bar.
- Removed leader lines and the large vertical pin lanes. For normal-sized cohorts the marker heads form a single compact row; large cohorts use closely spaced rows to keep selections accessible.
- Preserved hover names/marks, keyboard focus, click-to-open and active-student highlighting.
- Reduced chart height. Assessment-level stacked distributions and all printed stacked charts remain unchanged and pin-free.
- Updated the header version to **v1.9.14**, including its accessible label.

## Verification

- Ran `node --check app.js` and `node --test tests/*.test.cjs` (39 tests passed).
- Rendered and inspected a representative 30-student SVG chart to verify circle placement and removal of stems.
- Compared the CSS against v1.9.13: the complete earlier stylesheet, including custom user colour changes, is unchanged; v1.9.14 adds only a small scoped styling rule.

Browser interaction and print preview in Microsoft Edge remain to be checked in the user's installation. There are no changes to calculations, JSON or stored session data.
