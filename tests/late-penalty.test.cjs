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
vm.runInContext(extract('function hasExtension(', '// Shared group timing takes precedence'), ctx);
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

// The same timing description is used in the workspace and printed reports.
vm.runInContext(extract('function latenessText(', 'function renderLateness('), ctx);

test('timing status differentiates on-time, grace, and penalised submissions', () => {
  const samples = [
    ['2026-10-01T11:59', 'On time', 0],
    ['2026-10-01T12:00', 'On time', 0],
    ['2026-10-01T12:01', 'On time (within grace period)', 0],
    ['2026-10-01T12:15', 'On time (within grace period)', 0],
    ['2026-10-01T12:30', 'On time (within grace period)', 0],
    ['2026-10-01T12:31', 'Late 31m', 0.05],
    ['2026-10-01T13:01', 'Late 1h 1m', 0.05],
  ];
  assessment.gradingSystem = 'standard';
  for (const [submitted, expected, expectedRate] of samples) {
    assessment.submissions[st.id] = submitted;
    assert.equal(ctx.latenessText(st, assessment), expected, `Time ${submitted}`);
    assert.equal(ctx.latePenaltyInfo(st, assessment).rate, expectedRate, `Penalty ${submitted}`);
  }
});

test('a missing deadline or submission yields no timing status', () => {
  const deadline = assessment.deadline;
  const submitted = assessment.submissions[st.id];
  assessment.deadline = '';
  assert.equal(ctx.latenessText(st, assessment), '—');
  assessment.deadline = deadline;
  assessment.submissions[st.id] = '';
  assert.equal(ctx.latenessText(st, assessment), '—');
  assessment.submissions[st.id] = submitted;
});

test('submission timing displays grace status without duplicate grace text', () => {
  const elements = {
    lateDeadline: { value: '' },
    lateExtensionReceived: { checked: false, disabled: false },
    lateDeadlineDisplay: { hidden: false },
    lateExtensionDeadline: { value: '', disabled: false, hidden: true },
    lateSubmitted: { value: '', disabled: false },
    lateResult: { textContent: '', classList: { toggle() {} } },
    lateHint: { textContent: '' },
    latePenaltyDetail: { textContent: '', hidden: true },
  };
  ctx.document = { getElementById: (id) => {
    assert.ok(elements[id], `Unknown rendered element ${id}`);
    return elements[id];
  } };
  ctx.isWithdrawn = () => false;
  ctx.hasOverride = () => false;
  ctx.isComplete = () => true;
  ctx.bandByKey = (key) => Object.hasOwn(numericBands, key) ? { key } : null;
  ctx.formatMark = (value) => Number(value).toFixed(2);
  vm.runInContext(extract('function renderLateness(', 'for (const [field, shared] of ['), ctx);
  assessment.submissions[st.id] = '2026-10-01T12:15';
  ctx.renderLateness(st, assessment);
  assert.equal(elements.lateResult.textContent, 'On time (within grace period)');
  assert.equal(elements.latePenaltyDetail.hidden, true);
  assessment.submissions[st.id] = '2026-10-01T12:31';
  ctx.renderLateness(st, assessment);
  assert.ok(elements.lateResult.textContent.startsWith('Late 31m ·'));
  assert.equal(elements.latePenaltyDetail.hidden, false);
});


test('extension replaces the assessment due date for one student only', () => {
  const another = { id: 'student-2' };
  assessment.deadline = '2026-10-01T12:00';
  assessment.submissions[st.id] = '2026-10-02T13:00';
  assessment.submissions[another.id] = '2026-10-02T13:00';
  assessment.extensions = { [st.id]: '2026-10-02T12:00' };
  assert.equal(ctx.latePenaltyInfo(st, assessment).rate, 0.05);  // 1h after new deadline
  assert.equal(ctx.latePenaltyInfo(another, assessment).rate, 0.1); // 25h after original
  assert.equal(ctx.latenessText(st, assessment), 'Late 1h');
  assessment.extensions[st.id] = '2026-10-02T13:00';
  assert.equal(ctx.latenessText(st, assessment), 'On time');
  assert.equal(ctx.latePenaltyInfo(st, assessment).adjustedMark, 43.5);
  assert.equal(assessment.deadline, '2026-10-01T12:00');
  delete assessment.extensions[st.id];
  assert.equal(ctx.latePenaltyInfo(st, assessment).adjustedMark, 33.5);
});

test('extension grace period uses the new deadline boundary', () => {
  assessment.extensions = { [st.id]: '2026-10-03T12:00' };
  assessment.submissions[st.id] = '2026-10-03T12:30';
  assert.equal(ctx.latenessText(st, assessment), 'On time (within grace period)');
  assert.equal(ctx.latePenaltyInfo(st, assessment).rate, 0);
  assessment.submissions[st.id] = '2026-10-03T12:31';
  assert.equal(ctx.latePenaltyInfo(st, assessment).rate, 0.05);
  assert.equal(ctx.latePenaltyInfo(st, assessment).adjustedMark, 38.5);
});

test('new extension with missing date flags the status and never falls back to original deadline', () => {
  assessment.extensions = { [st.id]: '' };
  assert.equal(ctx.effectiveDeadline(st, assessment), '');
  assert.equal(ctx.latenessText(st, assessment), 'Extension deadline required');
  assert.equal(ctx.latePenaltyInfo(st, assessment).rate, 0);
});

test('individual extensions can produce different outcomes for the same group timestamp', () => {
  const st2 = { id: 'student-2' };
  assessment.extensions = { [st.id]: '2026-10-03T12:00' };
  assessment.submissions[st.id] = '2026-10-02T12:00';
  assessment.submissions[st2.id] = '2026-10-02T12:00';
  assert.equal(ctx.latenessText(st, assessment), 'On time');
  assert.equal(ctx.latePenaltyInfo(st2, assessment).rate, 0.05);
  // Underlying shared rubric selections and original assessment deadline remain intact.
  assert.equal(assessment.deadline, '2026-10-01T12:00');
});

test('validator accepts extension map and rejects unknown students or malformed dates', () => {
  ctx.structuredClone = structuredClone;
  ctx.COURSE_FRAMEWORKS = ['numeric','hybrid','sy'];
  ctx.hydrateGradingState = (data) => data;
  vm.runInContext(extract('function validateImportedState(', 'function downloadJSON('), ctx);
  const data = {
    className: 'Sample', classYear: 2026, classPeriod: '', courseFramework: 'numeric',
    students: [{ ...st, name: 'Student Example', studentId: 'z000001' }], assignments: [{
      id: 'a1', name: 'Assessment', weight: 100, type: 'individual', deadline: '2026-10-01T12:00',
      gradingSystem: 'standard', marks: { [st.id]: { R1: 'PS' } },
      extensions: { [st.id]: '2026-10-02T12:00' },
      criteria: [{ id: 'R1', title: 'Criterion 1', weight: 100 }],
    }],
    selectedAssignmentId: 'a1', selectedStudentId: st.id,
  };
  // Validator uses native VM arrays; it returns a full copy of the import.
  const valid = ctx.validateImportedState(data);
  assert.equal(valid.assignments[0].extensions[st.id], '2026-10-02T12:00');
  const legacy = structuredClone(data); delete legacy.assignments[0].extensions;
  assert.equal(ctx.validateImportedState(legacy).assignments[0].marks[st.id].R1, 'PS');
  const badStudent = structuredClone(data); badStudent.assignments[0].extensions = { unknown: '2026-10-02T12:00' };
  assert.throws(() => ctx.validateImportedState(badStudent), /Invalid student extension deadline/);
  const badDate = structuredClone(data); badDate.assignments[0].extensions[st.id] = 'not a date';
  assert.throws(() => ctx.validateImportedState(badDate), /Invalid student extension deadline/);
});

test('extension checkbox and date input update only the current student record', () => {
  const handlers = {};
  let saved = 0, redrawn = 0, focused = 0;
  ctx.currentStudent = () => st;
  ctx.currentAssignment = () => assessment;
  ctx.isWithdrawn = () => false;
  ctx.saveState = () => { saved++; };
  ctx.render = () => { redrawn++; };
  ctx.document = { getElementById: (id) => ({
    addEventListener: (type, callback) => { handlers[`${id}:${type}`] = callback; },
    focus: () => { focused++; },
  }) };
  assessment.extensions = {};
  vm.runInContext(extract('// Changing this checkbox never edits', '// Append the requested scope'), ctx);
  handlers['lateExtensionReceived:change']({ target: { checked: true } });
  assert.equal(assessment.extensions[st.id], '');
  assert.equal(focused, 1);
  handlers['lateExtensionDeadline:change']({ target: { value: '2026-10-03T12:00' } });
  assert.equal(assessment.extensions[st.id], '2026-10-03T12:00');
  assert.equal(assessment.deadline, '2026-10-01T12:00');
  handlers['lateExtensionReceived:change']({ target: { checked: false } });
  assert.equal(Object.hasOwn(assessment.extensions, st.id), false);
  assert.equal(saved, 3);
  assert.equal(redrawn, 3);
});

test('print extension detail identifies the effective date without modifying the record', () => {
  ctx.escapeHtml = s => String(s).replace(/</g, '&lt;');
  assessment.extensions = { [st.id]: '2026-10-03T12:00' };
  assert.match(ctx.extensionPrintDetail(st, assessment), /Extension/);
  assert.match(ctx.extensionPrintDetail(st, assessment), /2026/);
  assert.equal(ctx.extensionPrintDetail({ id: 'student-2' }, assessment), '');
  assessment.extensions[st.id] = '';
  assert.match(ctx.extensionPrintDetail(st, assessment), /deadline pending/);
});
