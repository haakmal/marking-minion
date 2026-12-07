// Run with: node --test test-late-penalty.js
// Exercises the actual v1.9.8 calculation bodies extracted from app.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const extract = (start, end) => {
  const first = source.indexOf(start);
  assert.ok(first >= 0, `Missing source marker: ${start}`);
  const last = source.indexOf(end, first);
  assert.ok(last > first, `Missing source end marker: ${end}`);
  return source.slice(first, last);
};
const numericBands = { NONE: 0, FL: 30, PS: 60, CR: 70, DN: 80, HD: 90, PERFECT: 100 };
const ctx = {
  isCompetency: assessment => assessment.gradingSystem === 'competency',
  manualMark: () => null,
  studentMarks: (student, assessment) => assessment.marks[student.id] || {},
  assessmentBand: (key, assessment) => {
    const map = assessment.gradingSystem === 'competency' ? { US: 0, SY: 100 } : numericBands;
    return Object.hasOwn(map, key) ? { midpoint: map[key] } : null;
  },
  effectiveSubmission: (student, assessment) => assessment.submissions[student.id] || '',
  validLocalDateTime: v => /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v),
  Math, Number, Date,
};
vm.createContext(ctx);
vm.runInContext(extract('function calculateStudent(', '// UNSW late-submission penalties'), ctx);
vm.runInContext(extract('const LATE_GRACE_MINUTES =', 'function finalAssessmentMark('), ctx);

const st = { id: 'student-1' };
const assessment = {
  gradingSystem: 'standard',
  criteria: [25, 20, 25, 15, 15].map((weight, i) => ({ id: `R${i+1}`, weight })),
  marks: { [st.id]: { R1: 'PS', R2: 'PS', R3: 'FL', R4: 'FL', R5: 'FL' } },
  deadline: '2026-10-01T12:00',
  submissions: { [st.id]: '2026-10-02T11:00' },
  weight: 60,
};

test('reported Moodle example uses 5 marks from assessment maximum, not 5% of earned score', () => {
  const raw = ctx.calculateStudent(st, assessment);
  const penalty = ctx.latePenaltyInfo(st, assessment, raw);
  assert.equal(raw, 43.5);
  assert.equal(penalty.rate, 0.05);
  assert.equal(penalty.deduction, 5);
  assert.equal(penalty.adjustedMark, 38.5);
  assert.equal(penalty.adjustedMark * assessment.weight / 100, 23.1);
});

test('a second 24-hour band deducts 10 points from maximum', () => {
  assessment.submissions[st.id] = '2026-10-02T13:00';
  assert.equal(ctx.latePenaltyInfo(st, assessment).adjustedMark, 33.5);
});

test('low earned marks are clamped at zero rather than becoming negative', () => {
  const penalty = ctx.latePenaltyInfo(st, assessment, 3);
  assert.equal(penalty.adjustedMark, 0);
  assert.equal(penalty.deduction, 3);
});

test('existing 30-minute grace remains unchanged', () => {
  assessment.submissions[st.id] = '2026-10-01T12:30';
  assert.equal(ctx.latePenaltyInfo(st, assessment).adjustedMark, 43.5);
  assessment.submissions[st.id] = '2026-10-01T12:31';
  assert.equal(ctx.latePenaltyInfo(st, assessment).adjustedMark, 38.5);
});

test('five days deducts 25 points; beyond five days deducts the entire assessment', () => {
  assessment.submissions[st.id] = '2026-10-06T12:00';
  assert.equal(ctx.latePenaltyInfo(st, assessment).adjustedMark, 18.5);
  assessment.submissions[st.id] = '2026-10-06T12:01';
  assert.equal(ctx.latePenaltyInfo(st, assessment).adjustedMark, 0);
});

test('competency rubric retains no automatic numeric late penalty', () => {
  assessment.gradingSystem = 'competency';
  assessment.submissions[st.id] = '2026-10-02T11:00';
  assert.equal(ctx.latePenaltyInfo(st, assessment, 100).adjustedMark, 100);
  assert.equal(ctx.latePenaltyInfo(st, assessment, 100).rate, 0);
});
