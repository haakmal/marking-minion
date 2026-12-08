const STORAGE_KEY = "moodleRubricMarker.v1";

const BANDS = [
  { key: "NONE", label: "Failed to meet criterion", short: "Fail", midpoint: 0 },
  { key: "FL", label: "FL", short: "FL", midpoint: 30 },
  { key: "PS", label: "PS", short: "PS", midpoint: 60 },
  { key: "CR", label: "CR", short: "CR", midpoint: 70 },
  { key: "DN", label: "DN", short: "DN", midpoint: 80 },
  { key: "HD", label: "HD", short: "HD", midpoint: 90 },
  { key: "PERFECT", label: "Perfect application of criterion", short: "Perfect", midpoint: 100 },
];

const DEFAULT_CRITERIA = [
  { id: uid(), title: "Criterion 1", weight: 50 },
  { id: uid(), title: "Criterion 2", weight: 50 },
];

function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-5);
}

function createAssignment(name = "Assessment 1") {
  return {
    id: uid(),
    name,
    weight: 100,
    criteria: structuredClone(DEFAULT_CRITERIA).map((c) => ({ ...c, id: uid() })),
    marks: {},
    gradingSystem: "standard",
    competencyCredit: false,
    competencyRule: "all",
    competencyThreshold: 100,
    hurdle: false,
    hurdleMinimum: 50,
  };
}

function defaultState() {
  const assignment = createAssignment();
  return {
    className: "",
    courseFramework: "numeric",
    courseResolutions: {},
    classPeriod: "",
    classYear: new Date().getFullYear(),
    students: [],
    selectedStudentId: null,
    assignments: [assignment],
    selectedAssignmentId: assignment.id,
  };
}

let state = loadState();

// Initialize note panel state before the first render() call.
let noteViewKey = "";
let noteViewMode = "closed"; // closed, read, edit
const copyRubricGradesButton = document.getElementById("copyRubricGrades");
const copyRubricGradesStatus = document.getElementById("copyRubricGradesStatus");
let copyFeedbackTimer = null;
let copyFeedbackToken = 0;

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    if (!parsed.assignments?.length) return defaultState();
    const migrated = migrateState(parsed);
    hydrateGradingState(migrated);
    if (!Number.isInteger(migrated.classYear)) migrated.classYear = new Date().getFullYear();
    if (typeof migrated.classPeriod !== "string") migrated.classPeriod = "";
    return migrated;
  } catch {
    return defaultState();
  }
}

// Convert legacy assignment-owned rosters to a shared class roster.
function migrateState(data) {
  if (Array.isArray(data.students) && data.assignments.every((a) => a.marks && !Array.isArray(a.students))) return data;
  const students = [];
  const identity = new Map();
  const ids = new Set();
  let selectedStudentId = null;
  for (const a of data.assignments) {
    const marks = {};
    for (const st of a.students || []) {
      const key = st.studentId?.trim() ? `id:${st.studentId.trim().toLowerCase()}` : `name:${(st.name || "").trim().toLowerCase()}`;
      let id = identity.get(key);
      if (!id) {
        id = ids.has(st.id) ? uid() : st.id || uid();
        identity.set(key, id);
        ids.add(id);
        students.push({ id, name: st.name || "", studentId: st.studentId || "", elp: st.elp === true });
      }
      marks[id] = { ...(st.marks || {}) };
      if (a.id === data.selectedAssignmentId && a.selectedStudentId === st.id) selectedStudentId = id;
    }
    a.marks = marks;
    delete a.students;
    delete a.selectedStudentId;
    if (!Number.isFinite(a.weight))
      a.weight = data.assignments.length === 1 ? 100 : Math.round((100 / data.assignments.length) * 100) / 100;
  }
  data.students = students;
  data.selectedStudentId = selectedStudentId || students[0]?.id || null;
  return data;
}

// Course framework is separate from assessment collaboration and rubric grading.
// "numeric" preserves all pre-v1.9 data without reinterpretation.
const COURSE_FRAMEWORKS = Object.freeze(["numeric", "hybrid", "sy"]);
const COMPETENCY_KEYS = Object.freeze(["US", "SY"]);
const COURSE_GRADES = Object.freeze({
  numeric: ["FL", "PS", "CR", "DN", "HD"],
  hybrid: ["FL", "PS", "CR", "DN", "HD", "UF"],
  sy: ["SY", "FL"],
});
function framework() { return state.courseFramework || "numeric"; }
function isCompetency(assessment) { return assessment?.gradingSystem === "competency"; }
function assessmentBands(assessment) {
  return isCompetency(assessment) ? [
    { key: "US", label: "Unsatisfactory", short: "UF", midpoint: 0 },
    { key: "SY", label: "Satisfactory", short: "SY", midpoint: 100 },
  ] : BANDS;
}
function assessmentBand(key, assessment) {
  return assessmentBands(assessment).find((band) => band.key === key) || null;
}
function hydrateGradingState(data) {
  if (!["numeric", "hybrid", "sy"].includes(data.courseFramework)) data.courseFramework = "numeric";
  if (!data.courseResolutions || typeof data.courseResolutions !== "object" || Array.isArray(data.courseResolutions)) data.courseResolutions = {};
  for (const a of data.assignments || []) {
    if (!["standard", "competency"].includes(a.gradingSystem)) a.gradingSystem = "standard";
    if (typeof a.competencyCredit !== "boolean") a.competencyCredit = false;
    if (!["all", "threshold"].includes(a.competencyRule)) a.competencyRule = "all";
    if (!Number.isFinite(a.competencyThreshold)) a.competencyThreshold = 100;
    if (typeof a.hurdle !== "boolean") a.hurdle = false;
    if (!Number.isFinite(a.hurdleMinimum)) a.hurdleMinimum = 50;
    // A separate optional deadline for each student. Presence of an empty
    // value means an extension was recorded but its deadline is still pending.
    if (!a.extensions || typeof a.extensions !== "object" || Array.isArray(a.extensions)) a.extensions = {};
  }
}
function frameworkIssues() {
  const f = framework();
  const a = state.assignments;
  const numeric = a.filter((v) => !isCompetency(v));
  const competency = a.filter(isCompetency);
  const issues = [];
  if (f === "numeric" && competency.length) issues.push("Traditional courses cannot include competency rubrics. Select Hybrid or SY/FL instead.");
  if (f === "sy") {
    if (numeric.length) issues.push("SY/FL courses require all assessments to use competency rubrics.");
    if (a.some((v) => !v.hurdle)) issues.push("Every SY/FL course assessment must be a required hurdle.");
    if (a.some((v) => v.competencyCredit || Number(v.weight) !== 0)) issues.push("SY/FL competency courses cannot award numerical course marks or weights.");
  } else {
    if (f === "hybrid" && !numeric.length) issues.push("Hybrid courses require at least one numerically graded assessment.");
    const total = a.filter((v) => !isCompetency(v) || (f === "hybrid" && v.competencyCredit)).reduce((sum, v) => sum + (Number(v.weight) || 0), 0);
    if (Math.abs(total - 100) > 0.000001) issues.push(`Numeric assessment weights must total 100% (currently ${formatMark(total)}%).`);
    if (competency.some((v) => Number(v.weight) !== 0 && !(f === "hybrid" && v.competencyCredit))) issues.push("An unweighted competency hurdle must have 0% course weight. Enable awarded course points in Hybrid to assign a weighting.");
  }
  return issues;
}
function competencyResult(student, assessment) {
  if (!isComplete(student, assessment)) return { ready: false, grade: null, score: null };
  const values = assessment.criteria.map((c) => assessmentBand(studentMarks(student, assessment)[c.id], assessment));
  const score = calculateStudent(student, assessment); // internal 0–100 only; never a WAM mark
  const threshold = Number(assessment.competencyThreshold ?? 100);
  const met = assessment.competencyRule === "threshold" ? score >= threshold : values.every((v) => v.key === "SY");
  return { ready: true, score, grade: met ? "SY" : "UF", met };
}
// Hurdle waivers and grade overrides never modify assessment evidence.
function resolutionRecord(student) {
  return state.courseResolutions?.[student.id] || { waived: {}, outcome: null, history: [] };
}
function basisSignature(student) {
  // Compact non-cryptographic fingerprint for change detection, not proof of authorship.
  const payload = JSON.stringify(state.assignments.map((a) => ({
    id: a.id, gradingSystem: a.gradingSystem, competencyCredit: a.competencyCredit, weight: a.weight, hurdle: a.hurdle,
    hurdleMinimum: a.hurdleMinimum, competencyRule: a.competencyRule,
    competencyThreshold: a.competencyThreshold, criteria: a.criteria,
    marks: studentMarks(student, a), override: manualMark(student, a),
    submission: effectiveSubmission(student, a), deadline: effectiveDeadline(student, a),
    assessmentDeadline: a.deadline, extensionReceived: hasExtension(student, a),
  })).concat([{ framework: framework(), withdrawnFrom: student.withdrawnFromAssessmentId || null,
    waivedHurdles: Object.keys(state.courseResolutions?.[student.id]?.waived || {}).sort() }]));
  let hash = 2166136261;
  for (let i = 0; i < payload.length; i++) hash = Math.imul(hash ^ payload.charCodeAt(i), 16777619);
  return `v1:${payload.length}:${(hash >>> 0).toString(16).padStart(8, "0")}`;
}
// Each resolution event retains a concise evidence snapshot; later marking changes
// do not rewrite what was present when the decision was recorded.
function assessmentEvidenceSnapshot(student, assessment) {
  const ready = isComplete(student, assessment);
  return {
    assessmentId: assessment.id, assessmentName: assessment.name,
    gradingSystem: assessment.gradingSystem, criteria: assessment.criteria.map((c) => ({ ...c })),
    selections: { ...studentMarks(student, assessment) },
    prePenaltyMark: ready ? calculateStudent(student, assessment) : null,
    finalMark: ready ? finalAssessmentMark(student, assessment) : null,
    outcome: ready ? (isCompetency(assessment) ? competencyResult(student, assessment).grade : gradeForMark(finalAssessmentMark(student, assessment))) : "In progress",
    submittedAt: effectiveSubmission(student, assessment),
    deadline: effectiveDeadline(student, assessment),
    assessmentDeadline: assessment.deadline || "",
    extensionReceived: hasExtension(student, assessment),
  };
}
function hurdleResults(student) {
  const record = resolutionRecord(student);
  return state.assignments.filter((a) => a.hurdle).map((a) => {
    const withdrawn = isWithdrawn(student, a);
    const ready = !withdrawn && isComplete(student, a);
    const actual = ready ? (isCompetency(a) ? competencyResult(student, a).met : finalAssessmentMark(student, a) >= Number(a.hurdleMinimum ?? 50)) : false;
    const waiver = record.waived?.[a.id] || null;
    return { assessment: a, ready, actual, waiver, effective: actual || !!waiver,
      needsReview: !!waiver && waiver.basis !== basisSignature(student) };
  });
}
function courseOutcome(student) {
  const record = resolutionRecord(student);
  if (hasWithdrawn(student)) return { ready: false, mark: null, grade: "Withdrawn", hurdles: [], withdrawn: true };
  const issues = frameworkIssues();
  const hurdles = hurdleResults(student);
  const pending = hurdles.some((h) => !h.ready && !h.waiver);
  const unmet = hurdles.filter((h) => h.ready && !h.effective);
  const calculated = framework() === "sy"
    ? (state.assignments.every((a) => isComplete(student, a)) && !issues.length ? (!unmet.length ? "SY" : "Hurdle not met") : "—")
    : (overallStudent(student).ready && !issues.length ? gradeForMark(overallStudent(student).mark) : "—");
  const mark = framework() === "sy" ? null : (overallStudent(student).ready ? overallStudent(student).mark : null);
  const incompatibleOverride = !!record.outcome && !COURSE_GRADES[framework()].includes(record.outcome.grade);
  const activeOverride = incompatibleOverride ? null : (record.outcome || null);
  const overrideReview = incompatibleOverride || (!!activeOverride && activeOverride.basis !== basisSignature(student));
  const grade = activeOverride ? activeOverride.grade : (unmet.length ? "Hurdle not met" : pending ? "In progress" : calculated);
  return { ready: calculated !== "—" && !pending, mark, grade, calculated, hurdles,
    pending, unmet, issues, override: activeOverride, overrideReview, incompatibleOverride, withdrawn: false };
}
function appendResolutionEvent(student, action, details) {
  state.courseResolutions ||= {};
  const record = state.courseResolutions[student.id] ||= { waived: {}, outcome: null, history: [] };
  record.waived ||= {};
  record.history ||= [];
  const entry = { id: uid(), at: new Date().toISOString(), action, ...details };
  record.history.push(entry);
  return { record, entry };
}

// Group records belong to an assessment; group submission timing is shared even for individual marks.
function assessmentGroups(assessment) {
  assessment.groups ||= [];
  return assessment.groups;
}
function studentGroup(student, assessment = currentAssignment()) {
  return (assessment.groups || []).find((g) => Array.isArray(g.memberIds) && g.memberIds.includes(student.id)) || null;
}
function individuallyMarked(student, assessment = currentAssignment()) {
  const group = studentGroup(student, assessment);
  return !!group && (group.individualIds || []).includes(student.id);
}
function sharedGroup(student, assessment = currentAssignment()) {
  const group = studentGroup(student, assessment);
  return group && !individuallyMarked(student, assessment) ? group : null;
}
function effectiveMarks(student, assessment = currentAssignment()) {
  const group = sharedGroup(student, assessment);
  return group ? (group.marks ||= {}) : assessment.marks?.[student.id] || {};
}
function setEffectiveBand(student, assessment, criterionId, key) {
  const group = sharedGroup(student, assessment);
  const marks = group ? (group.marks ||= {}) : (assessment.marks[student.id] ||= {});
  if (key) marks[criterionId] = key;
  else delete marks[criterionId];
}
function setEffectiveOverride(student, assessment, value) {
  const group = sharedGroup(student, assessment);
  if (group) {
    if (value === null) delete group.override;
    else group.override = value;
  } else {
    assessment.overrides ||= {};
    if (value === null) delete assessment.overrides[student.id];
    else assessment.overrides[student.id] = value;
  }
}
function groupInfo(student, assessment = currentAssignment()) {
  const group = studentGroup(student, assessment);
  if (!group) return "";
  const others = group.memberIds
    .filter((id) => id !== student.id)
    .map((id) => state.students.find((s) => s.id === id))
    .filter(Boolean)
    .map((s) => s.name || s.studentId);
  return `Grouped${others.length ? " with " + others.join(", ") : ""}`;
}
function manualMark(student, assignment = currentAssignment()) {
  const group = sharedGroup(student, assignment);
  const value = group ? group.override : assignment.overrides?.[student.id];
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
}
function hasOverride(student, assignment = currentAssignment()) {
  return manualMark(student, assignment) !== null;
}
// One legend for the roster, marking workspace and printed records.
// These codes describe existing data; they do not affect any calculation.
const INDICATOR_KEY = [
  { kind: "individual", code: "IM", meaning: "Individual Mark" },
  { kind: "override", code: "OV", meaning: "Overridden" },
  { kind: "late", code: "LT", meaning: "Late Submission" },
  { kind: "elp", code: "EP", meaning: "Equitable Learning Plan" },
];
function statusLabel(kind, text, description) {
  return `<span class="status-label status-label--${kind}" title="${escapeHtml(description)}" aria-label="${escapeHtml(description)}">${escapeHtml(text)}</span>`;
}
function indicator(kind, description) {
  const item = INDICATOR_KEY.find((entry) => entry.kind === kind);
  return item ? statusLabel(kind, item.code, description || item.meaning) : "";
}
function indicatorKeyHtml(print = false) {
  return `<div class="indicator-key ${print ? "print-indicator-key" : "roster-indicator-key"}" aria-label="Indicator key"><strong class="indicator-key-heading">Key</strong>${INDICATOR_KEY.map((item) => `<span class="indicator-key-item"><span class="status-label status-label--${item.kind}" aria-hidden="true">${item.code}</span><span>${escapeHtml(item.meaning)}</span></span>`).join("")}</div>`;
}
function individualIndicator() {
  return indicator("individual", "Individually marked within a group");
}
function elpIndicator() {
  return indicator("elp", "Equitable Learning Plan recorded");
}
function overrideIndicator() {
  return indicator("override", "Manually overridden assessment mark");
}
// Render the static roster legend once, independently of student or assessment state.
document.getElementById("rosterIndicatorKey").innerHTML = indicatorKeyHtml();

// Keep the roster legend and controls outside the scrolling table. The table's
// height is based on its real viewport position, not a fixed header offset.
// On stacked/narrow layouts, use a bounded table height and normal page scroll.
const rosterScrollArea = document.querySelector(".roster-column .student-table-wrap");
const rosterPanel = rosterScrollArea.closest(".panel");
const rosterWorkspace = document.querySelector(".workspace-column");
let rosterResizeFrame = 0;

// On wide layouts, the roster grows to the bottom of the marking workspace
// (including expanded analytics), or to the viewport bottom if that is lower.
// Use document coordinates so scrolling the page cannot distort the height.
function rosterTargetHeight({ viewportHeight, tableTop, workspaceBottom, panelPaddingBottom, stacked }) {
  if (stacked) return Math.max(160, Math.min(340, Math.floor(viewportHeight * 0.42)));
  return Math.max(120, Math.floor(Math.max(viewportHeight, workspaceBottom) - tableTop - panelPaddingBottom - 12));
}
function resizeRosterScrollArea() {
  const viewportHeight = window.visualViewport?.height || window.innerHeight;
  const scrollTop = window.scrollY || 0;
  const available = rosterTargetHeight({
    viewportHeight,
    tableTop: rosterScrollArea.getBoundingClientRect().top + scrollTop,
    workspaceBottom: rosterWorkspace.getBoundingClientRect().bottom + scrollTop,
    panelPaddingBottom: parseFloat(getComputedStyle(rosterPanel).paddingBottom) || 0,
    stacked: window.matchMedia("(max-width: 1120px)").matches,
  });
  rosterScrollArea.style.setProperty("--roster-scroll-height", `${available}px`);
}
function scheduleRosterResize() {
  if (rosterResizeFrame) return;
  rosterResizeFrame = requestAnimationFrame(() => {
    rosterResizeFrame = 0;
    resizeRosterScrollArea();
  });
}
window.addEventListener("resize", scheduleRosterResize, { passive: true });
window.visualViewport?.addEventListener("resize", scheduleRosterResize, { passive: true });
window.addEventListener("load", scheduleRosterResize);
document.getElementById("analyticsDetails").addEventListener("toggle", scheduleRosterResize);
document.querySelector(".configuration-drawer").addEventListener("toggle", scheduleRosterResize);
if (typeof ResizeObserver !== "undefined") {
  const rosterResizeObserver = new ResizeObserver(scheduleRosterResize);
  [
    rosterWorkspace,
    document.querySelector(".app-header"),
    document.querySelector(".setup-region"),
    document.querySelector(".roster-column .section-heading"),
    document.querySelector(".roster-column .student-entry-grid"),
    document.querySelector(".roster-column .roster-import"),
    document.getElementById("rosterIndicatorKey"),
  ].forEach((element) => element && rosterResizeObserver.observe(element));
}
scheduleRosterResize();
function markedValueHtml(mark, overridden, penalty = null) {
  const adjusted = penalty?.applied;
  const description = adjusted ? ` title="${escapeHtml(penaltyDescription(penalty))}"` : "";
  return `<span class="mark-with-status${adjusted ? " is-penalised" : ""}"${description}><span>${formatMark(mark)}</span>${overridden ? overrideIndicator() : ""}</span>`;
}
function studentMarks(student, assignment = currentAssignment()) {
  return effectiveMarks(student, assignment);
}
// Withdrawal is a student-level status effective from an assessment onward.
// Earlier results remain intact; excluded records are preserved for restoration.
function withdrawalIndex(student) {
  if (!student?.withdrawnFromAssessmentId) return -1;
  return state.assignments.findIndex((a) => a.id === student.withdrawnFromAssessmentId);
}
function hasWithdrawn(student) {
  return withdrawalIndex(student) >= 0;
}
function isWithdrawn(student, assignment = currentAssignment()) {
  const from = withdrawalIndex(student);
  return from >= 0 && state.assignments.findIndex((a) => a.id === assignment.id) >= from;
}
function withdrawalAssessmentName(student) {
  const from = withdrawalIndex(student);
  return from < 0 ? "" : state.assignments[from].name || `Assessment ${from + 1}`;
}
function isComplete(student, assignment = currentAssignment()) {
  if (isWithdrawn(student, assignment)) return false;
  if (!isCompetency(assignment) && hasOverride(student, assignment)) return true;
  return (
    assignment.criteria.length > 0 &&
    Math.abs(totalWeight(assignment) - 100) < 0.000001 &&
    assignment.criteria.every((c) => assessmentBand(studentMarks(student, assignment)[c.id], assignment))
  );
}
function overallStudent(student) {
  if (hasWithdrawn(student)) return { ready: false, mark: null, withdrawn: true };
  const numericAssessments = state.assignments.filter((a) => !isCompetency(a));
  const contributing = state.assignments.filter((a) => !isCompetency(a) || (framework() === "hybrid" && a.competencyCredit));
  const ready = numericAssessments.length && contributing.every((a) => isComplete(student, a));
  const total = contributing.reduce((n, a) => n + ((Number(a.weight) || 0) * (isCompetency(a) ? (competencyResult(student, a).met ? 100 : 0) : finalAssessmentMark(student, a))) / 100, 0);
  // Overall *course* results are reported as whole marks: .5 rounds up.
  // Assessment-level marks, their penalties and weighted contributions retain
  // their existing precision; this rounding occurs only after the full sum.
  const roundedTotal = Math.round(Math.round(total * 1e8) / 1e8);
  return { ready: !!ready && Math.abs(totalAssessmentWeight() - 100) < 0.000001, mark: roundedTotal };
}
function totalAssessmentWeight() {
  return state.assignments.filter((a) => !isCompetency(a) || (framework() === "hybrid" && a.competencyCredit)).reduce((n, a) => n + (Number(a.weight) || 0), 0);
}
function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    const status = document.querySelector("#saveStatus");
    if (status) status.textContent = "Saved locally in this browser";
  } catch (error) {
    const status = document.querySelector("#saveStatus");
    if (status) status.textContent = "Unable to save — export your data";
    console.error("Local storage save failed:", error);
  }
}

function currentAssignment() {
  return state.assignments.find((a) => a.id === state.selectedAssignmentId) || state.assignments[0];
}

function currentStudent() {
  const assignment = currentAssignment();
  return state.students.find((s) => s.id === state.selectedStudentId) || null;
}

function totalWeight(assignment = currentAssignment()) {
  return assignment.criteria.reduce((sum, c) => sum + (Number(c.weight) || 0), 0);
}

function bandByKey(key) {
  return BANDS.find((b) => b.key === key) || null;
}

function calculateStudent(student, assignment = currentAssignment()) {
  const manual = isCompetency(assignment) ? null : manualMark(student, assignment);
  if (manual !== null) return manual;
  const total = assignment.criteria.reduce((sum, criterion) => {
    const key = studentMarks(student, assignment)[criterion.id];
    const band = assessmentBand(key, assignment);
    if (!band) return sum;
    return sum + (band.midpoint * (Number(criterion.weight) || 0)) / 100;
  }, 0);

  return Math.round((total + Number.EPSILON) * 100) / 100;
}

// UNSW late-submission penalties deduct 5 percentage points of the maximum
// possible assessment mark (100 here) per 24-hour band, NOT 5% of the earned
// mark. Preserve the previously configured 30-minute grace period. Submissions
// over 120 hours late receive zero. These deductions are derived, never stored
// or applied to original rubric selections or manually overridden marks.
const LATE_GRACE_MINUTES = 30;
const LATE_DAY_MINUTES = 24 * 60;
function latePenaltyRate(minutes) {
  if (!Number.isFinite(minutes) || minutes <= LATE_GRACE_MINUTES) return 0;
  if (minutes > 5 * LATE_DAY_MINUTES) return 1;
  return (Math.ceil(minutes / LATE_DAY_MINUTES) * 5) / 100;
}
function latePenaltyInfo(student, assessment, originalMark = calculateStudent(student, assessment)) {
  // Approved individual extensions replace the original deadline for this
  // student only, including in group assessments with shared submissions.
  const deadline = effectiveDeadline(student, assessment);
  const submitted = student && assessment ? effectiveSubmission(student, assessment) : "";
  const valid = !!deadline && !!submitted && validLocalDateTime(deadline) && validLocalDateTime(submitted);
  const minutes = valid ? Math.max(0, Math.ceil((new Date(submitted) - new Date(deadline)) / 60000)) : null;
  const rate = valid && !isCompetency(assessment) ? latePenaltyRate(minutes) : 0;
  // rate expresses the percentage of the *available* 100 marks, not the
  // percentage of the mark earned. Do not allow a negative assessment result.
  const possibleDeduction = rate * 100;
  const adjustedMark = Math.round((Math.max(0, originalMark - possibleDeduction) + Number.EPSILON) * 100) / 100;
  return {
    minutes,
    rate,
    originalMark,
    adjustedMark,
    deduction: Math.round((originalMark - adjustedMark + Number.EPSILON) * 100) / 100,
    applied: rate > 0,
  };
}
function finalAssessmentMark(student, assessment = currentAssignment()) {
  return latePenaltyInfo(student, assessment).adjustedMark;
}
function penaltyDescription(info) {
  const percentage = info.rate === null ? "" : ` (${Math.round(info.rate * 100)}%)`;
  return `${formatMark(info.originalMark)} − ${info.deduction.toFixed(2)}${percentage}`;
}
function overallPenaltyInfo(student) {
  const originalMark = state.assignments.filter((assessment) => !isCompetency(assessment) || (framework() === "hybrid" && assessment.competencyCredit)).reduce(
    (sum, assessment) => sum + ((isCompetency(assessment) ? (competencyResult(student, assessment).met ? 100 : 0) : calculateStudent(student, assessment)) * (Number(assessment.weight) || 0)) / 100,
    0,
  );
  const adjustedMark = state.assignments.filter((assessment) => !isCompetency(assessment) || (framework() === "hybrid" && assessment.competencyCredit)).reduce(
    (sum, assessment) => sum + ((isCompetency(assessment) ? (competencyResult(student, assessment).met ? 100 : 0) : finalAssessmentMark(student, assessment)) * (Number(assessment.weight) || 0)) / 100,
    0,
  );
  const original = Math.round((originalMark + Number.EPSILON) * 100) / 100;
  const adjusted = Math.round((adjustedMark + Number.EPSILON) * 100) / 100;
  return {
    originalMark: original,
    adjustedMark: adjusted,
    deduction: Math.max(0, Math.round((original - adjusted + Number.EPSILON) * 100) / 100),
    rate: null,
    applied: state.assignments.some((assessment) => latePenaltyInfo(student, assessment).applied),
  };
}

function gradeForMark(mark) {
  if (mark >= 85) return "HD";
  if (mark >= 75) return "DN";
  if (mark >= 65) return "CR";
  if (mark >= 50) return "PS";
  return "FL";
}

function formatMark(mark) {
  if (Number.isInteger(mark)) return String(mark);
  return mark.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

const els = {
  className: document.querySelector("#className"),
  assignmentName: document.querySelector("#assignmentName"),
  assignmentSelect: document.querySelector("#assignmentSelect"),
  newAssignmentBtn: document.querySelector("#newAssignmentBtn"),
  deleteAssignmentBtn: document.querySelector("#deleteAssignmentBtn"),
  criteriaList: document.querySelector("#criteriaList"),
  criterionTemplate: document.querySelector("#criterionTemplate"),
  addCriterionBtn: document.querySelector("#addCriterionBtn"),
  weightTotal: document.querySelector("#weightTotal"),
  criteriaWarning: document.querySelector("#criteriaWarning"),
  studentName: document.querySelector("#studentName"),
  studentId: document.querySelector("#studentId"),
  addStudentBtn: document.querySelector("#addStudentBtn"),
  studentTableBody: document.querySelector("#studentTableBody"),
  markingTitle: document.querySelector("#markingTitle"),
  markingEmpty: document.querySelector("#markingEmpty"),
  markingContent: document.querySelector("#markingContent"),
  markingCriteria: document.querySelector("#markingCriteria"),
  overallMark: document.querySelector("#overallMark"),
  overallGrade: document.querySelector("#overallGrade"),
  printClass: document.querySelector("#printClass"),
  printAssignment: document.querySelector("#printAssignment"),
  printStudent: document.querySelector("#printStudent"),
  printStudentId: document.querySelector("#printStudentId"),
  bandReference: document.querySelector("#bandReference"),
  printBtn: document.querySelector("#printBtn"),
  resetBtn: document.querySelector("#resetBtn"),
};

function render() {
  const assignment = currentAssignment();

  renderGradingSetup();
  els.className.value = state.className || "";
  document.querySelector("#classPeriod").value = state.classPeriod || "";
  document.querySelector("#classYear").value = state.classYear || new Date().getFullYear();
  document.querySelector("#classYear").readOnly = !document.querySelector("#editClassYear").checked;
  els.assignmentName.value = assignment.name || "";
  updateWorkspaceHeading();
  document.querySelector("#assessmentType").value = assignment.type === "group" ? "group" : "individual";
  document.getElementById("lateDeadlineDisplay").textContent =
    assignment.deadline && validLocalDateTime(assignment.deadline)
      ? new Date(assignment.deadline).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" })
      : "Not set";
  // The deadline belongs to the assessment, even when no student is selected.
  document.getElementById("lateDeadline").value = validLocalDateTime(assignment.deadline || "") ? assignment.deadline || "" : "";

  els.assignmentSelect.innerHTML = state.assignments
    .map(
      (a) => `<option value="${a.id}" ${a.id === assignment.id ? "selected" : ""}>${escapeHtml(a.name || "Untitled assessment")}</option>`,
    )
    .join("");

  els.deleteAssignmentBtn.disabled = state.assignments.length <= 1;
  const printSelect = document.querySelector("#printScope");
  const priorScope = printSelect.value;
  printSelect.innerHTML =
    state.assignments.map((a) => `<option value="${a.id}">${escapeHtml(a.name)}</option>`).join("") +
    '<option value="all">Class summary (all assessments)</option>';
  if ([...printSelect.options].some((option) => option.value === priorScope)) printSelect.value = priorScope;
  else printSelect.value = assignment.id;

  renderCriteria();
  renderStudents();
  renderMarking();
  renderBandReference();
  renderAssessmentWeightStatus();
}

function renderCriteria() {
  const assignment = currentAssignment();
  els.criteriaList.innerHTML = "";

  assignment.criteria.forEach((criterion) => {
    const node = els.criterionTemplate.content.firstElementChild.cloneNode(true);
    const title = node.querySelector(".criterion-title");
    const weight = node.querySelector(".criterion-weight");
    const remove = node.querySelector(".remove-criterion");

    title.value = criterion.title;
    weight.value = criterion.weight;

    title.addEventListener("input", () => {
      criterion.title = title.value;
      saveState();
      renderMarking();
    });

    weight.addEventListener("input", () => {
      criterion.weight = Math.max(0, Math.min(100, Number(weight.value) || 0));
      saveState();
      renderWeightStatus();
      renderStudents();
      renderMarking();
    });

    remove.addEventListener("click", () => {
      assignment.criteria = assignment.criteria.filter((c) => c.id !== criterion.id);
      Object.values(assignment.marks).forEach((marks) => {
        delete marks[criterion.id];
      });
      saveState();
      render();
    });

    els.criteriaList.appendChild(node);
  });

  renderWeightStatus();
}

function renderWeightStatus() {
  const total = totalWeight();
  els.weightTotal.textContent = `${formatMark(total)} / 100%`;
  els.weightTotal.classList.toggle("invalid", total !== 100);
  els.criteriaWarning.hidden = total === 100;
}


function renderGradingSetup() {
  const a = currentAssignment();
  document.getElementById("courseFramework").value = framework();
  document.getElementById("assessmentGradingSystem").value = isCompetency(a) ? "competency" : "standard";
  document.getElementById("assessmentHurdle").checked = !!a.hurdle;
  document.getElementById("assessmentHurdle").disabled = framework() === "sy";
  document.getElementById("competencyRule").value = a.competencyRule || "all";
  document.getElementById("competencyThreshold").value = a.competencyThreshold ?? 100;
  document.getElementById("hurdleMinimum").value = a.hurdleMinimum ?? 50;
  document.getElementById("competencyOptions").hidden = !isCompetency(a);
  document.getElementById("competencyCreditWrap").hidden = !isCompetency(a) || framework() !== "hybrid";
  document.getElementById("competencyCredit").checked = !!a.competencyCredit;
  document.getElementById("competencyThresholdWrap").hidden = !isCompetency(a) || a.competencyRule !== "threshold";
  document.getElementById("hurdleMinimumWrap").hidden = isCompetency(a) || !a.hurdle;
  document.querySelector(".assessment-weight-row").hidden = framework() === "sy" || (isCompetency(a) && !a.competencyCredit);
  document.getElementById("gradingSystemHelp").textContent = isCompetency(a)
    ? (a.competencyCredit && framework() === "hybrid" ? "A satisfactory result awards the full configured assessment weight to the numerical course total; an unsatisfactory result awards zero. No numeric late penalty applies." : "Choose UF (unsatisfactory) or SY for each criterion. The configured competency rule determines the assessment outcome. No numerical late deduction applies.")
    : "Numerical rubric marks contribute to the course total according to assessment weight.";
  document.getElementById("frameworkHelp").textContent = framework() === "sy"
    ? "SY/FL course: every assessment must be a competency hurdle; no numerical course result or WAM mark."
    : framework() === "hybrid"
      ? "Hybrid: numerical assessments and any explicitly credit-bearing competency tasks total 100%. Other competency hurdles are unweighted."
      : "Traditional: numerical assessments total 100%. Existing v1.8 sessions retain this setting.";
  const issues = frameworkIssues();
  const warning = document.getElementById("frameworkWarning");
  warning.hidden = !issues.length;
  warning.textContent = issues.join(" ");
  const names = {numeric: "Numerical", hybrid: "Hybrid", sy: "SY / FL"};
  document.getElementById("setupFrameworkPreview").textContent = issues.length ? `${names[framework()]} - check settings` : names[framework()];
  document.getElementById("setupClassPreview").textContent = state.className || "Class settings";
  document.getElementById("setupAssessmentPreview").textContent = a.name || "Assessment settings";
  document.getElementById("setupFrameworkDetails").classList.toggle("has-issues", !!issues.length);
}
function assessmentHasMarking(a) {
  return Object.values(a.marks || {}).some((v) => Object.keys(v).length)
    || Object.keys(a.overrides || {}).length
    || (a.groups || []).some((g) => Object.keys(g.marks || {}).length || g.override !== undefined);
}
document.getElementById("courseFramework").addEventListener("change", (event) => {
  state.courseFramework = event.target.value;
  if (framework() === "sy") {
    // Do not delete or convert existing scores; the UI reports incompatible setups.
    state.assignments.filter(isCompetency).forEach((a) => { a.hurdle = true; a.weight = 0; });
  }
  saveState(); render();
});
document.getElementById("assessmentGradingSystem").addEventListener("change", (event) => {
  const a = currentAssignment();
  if (assessmentHasMarking(a)) {
    alert("This assessment already contains rubric marks or overrides. To preserve the original evidence, create a new assessment for a different grading system.");
    event.target.value = isCompetency(a) ? "competency" : "standard";
    return;
  }
  a.gradingSystem = event.target.value;
  if (isCompetency(a)) {
    a.weight = 0;
    a.competencyCredit = false;
    if (framework() === "sy") a.hurdle = true;
  }
  saveState(); render();
});
document.getElementById("assessmentHurdle").addEventListener("change", (event) => {
  if (framework() === "sy") { event.target.checked = true; return; }
  currentAssignment().hurdle = event.target.checked;
  saveState(); render();
});
document.getElementById("competencyCredit").addEventListener("change", (event) => {
  const a = currentAssignment();
  if (!isCompetency(a) || framework() !== "hybrid") { event.target.checked = false; return; }
  a.competencyCredit = event.target.checked;
  if (!a.competencyCredit) a.weight = 0;
  saveState(); render();
});
document.getElementById("competencyRule").addEventListener("change", (event) => {
  currentAssignment().competencyRule = event.target.value;
  saveState(); render();
});
for (const [id, prop, low] of [["competencyThreshold", "competencyThreshold", 1], ["hurdleMinimum", "hurdleMinimum", 0]]) {
  document.getElementById(id).addEventListener("change", (event) => {
    const value = Number(event.target.value);
    if (!Number.isFinite(value) || value < low || value > 100) { event.target.value = currentAssignment()[prop]; return; }
    currentAssignment()[prop] = value;
    saveState(); render();
  });
}

// View preference is UI-only; it does not affect session exports or marking data.
let rosterMode = "assessment";
let rosterSort = { column: null, direction: "asc" }; // UI preference only; never reorders session records.
const rosterCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const GRADE_ORDER = { US: 0, FL: 0, UF: 0, PS: 1, CR: 2, DN: 3, HD: 4, SY: 5 };
function rosterResult(student) {
  if (rosterMode === "overall") {
    const result = courseOutcome(student);
    return { withdrawn: hasWithdrawn(student), mark: result.ready ? result.mark : null, grade: result.grade };
  }
  const assessment = currentAssignment();
  return {
    withdrawn: isWithdrawn(student, assessment),
    mark: !isCompetency(assessment) && isComplete(student, assessment) ? finalAssessmentMark(student, assessment) : null,
    grade: isComplete(student, assessment) && isCompetency(assessment) ? competencyResult(student, assessment).grade : null,
  };
}
function visibleRosterStudents() {
  const query = document.getElementById("rosterSearch")?.value.trim() || "";
  const students = state.students.filter((student) => !query || studentMatchesQuery(student, query));
  if (!rosterSort.column) return students;
  const { column, direction } = rosterSort;
  const factor = direction === "asc" ? 1 : -1;
  const results = new Map(students.map((student) => [student.id, rosterResult(student)]));
  return students.sort((a, b) => {
    const ra = results.get(a.id),
      rb = results.get(b.id);
    // Keep withdrawn and incomplete records at the bottom in either direction.
    if (column === "mark" || column === "grade") {
      const rank = (r) => (r.withdrawn ? 2 : column === "grade" ? (!r.grade || r.grade === "—" || r.grade === "In progress" ? 1 : 0) : r.mark === null ? 1 : 0);
      if (rank(ra) !== rank(rb)) return rank(ra) - rank(rb);
      if ((column === "grade" && ra.grade && rb.grade) || (ra.mark !== null && rb.mark !== null)) {
        const va = column === "grade" ? (GRADE_ORDER[ra.grade || gradeForMark(ra.mark)] ?? -1) : ra.mark;
        const vb = column === "grade" ? (GRADE_ORDER[rb.grade || gradeForMark(rb.mark)] ?? -1) : rb.mark;
        if (va !== vb) return (va - vb) * factor;
      }
    } else {
      const va = column === "id" ? a.studentId : a.name;
      const vb = column === "id" ? b.studentId : b.name;
      const result = rosterCollator.compare(va || "", vb || "");
      if (result) return result * factor;
    }
    return rosterCollator.compare(a.name || a.studentId, b.name || b.studentId);
  });
}
function updateRosterSortHeaders() {
  document.querySelectorAll(".student-table th[data-sort]").forEach((th) => {
    const active = rosterSort.column === th.dataset.sort;
    th.setAttribute("aria-sort", active ? (rosterSort.direction === "asc" ? "ascending" : "descending") : "none");
    const button = th.querySelector("button");
    const unavailable = th.dataset.sort === "mark" && rosterMode === "assessment" && isCompetency(currentAssignment());
    button.disabled = unavailable;
    button.querySelector(".roster-sort-icon").textContent = unavailable ? "" : active ? (rosterSort.direction === "asc" ? "↑" : "↓") : "↕";
    button.title = unavailable ? "Numerical marks do not apply to competency assessments" : `Sort ${th.dataset.sort} ${active && rosterSort.direction === "asc" ? "descending" : "ascending"}`;
  });
}
document.querySelectorAll(".student-table .roster-sort-button").forEach((button) => {
  button.addEventListener("click", () => {
    const column = button.dataset.sort;
    rosterSort = {
      column,
      direction: rosterSort.column === column && rosterSort.direction === "asc" ? "desc" : "asc",
    };
    renderStudents();
  });
});
function rosterAssessmentBreakdown(student) {
  return state.assignments
    .map((assessment, index) => {
      const label = `AT${index + 1}`;
      const result = isWithdrawn(student, assessment) ? "Withdrawn"
        : isComplete(student, assessment) ? (isCompetency(assessment) ? competencyResult(student, assessment).grade : formatMark(finalAssessmentMark(student, assessment))) : "—";
      return `${label} ${result}`;
    })
    .join(" · ");
}
function renderStudents() {
  const assignment = currentAssignment();
  if (rosterMode === "assessment" && isCompetency(assignment) && rosterSort.column === "mark") rosterSort = {column: null, direction: "asc"};
  document.querySelector("#rosterAssessmentView").classList.toggle("is-current", rosterMode === "assessment");
  document.querySelector("#rosterOverallView").classList.toggle("is-current", rosterMode === "overall");
  document.querySelector("#rosterAssessmentView").setAttribute("aria-pressed", String(rosterMode === "assessment"));
  document.querySelector("#rosterOverallView").setAttribute("aria-pressed", String(rosterMode === "overall"));
  els.studentTableBody.innerHTML = "";
  updateRosterSortHeaders();

  if (!state.students.length) {
    els.studentTableBody.innerHTML = `<tr><td colspan="5" class="section-note">No students added yet.</td></tr>`;
    return;
  }

  let visibleStudents = 0;
  visibleRosterStudents().forEach((student) => {
    visibleStudents++;
    const overall = rosterMode === "overall" ? courseOutcome(student) : null;
    const withdrawn = rosterMode === "overall" ? hasWithdrawn(student) : isWithdrawn(student, assignment);
    const completed = overall ? overall.ready : isComplete(student, assignment);
    const mark = completed ? (overall ? overall.mark : finalAssessmentMark(student, assignment)) : null;
    const penalty = !withdrawn && completed && (rosterMode === "overall" ? framework() !== "sy" : !isCompetency(assignment))
      ? (rosterMode === "overall" ? overallPenaltyInfo(student) : latePenaltyInfo(student, assignment)) : null;
    const overridden = rosterMode === "overall" ? state.assignments.some((a) => !isCompetency(a) && hasOverride(student, a)) : !isCompetency(assignment) && hasOverride(student, assignment);
    const breakdown = rosterMode === "overall" ? rosterAssessmentBreakdown(student) : "";
    const row = document.createElement("tr");
    const grade = overall ? (overall.grade === "—" ? null : overall.grade)
      : completed ? (isCompetency(assignment) ? competencyResult(student, assignment).grade : gradeForMark(mark)) : null;
    const timing = latenessText(student, assignment);
    const isIndividual =
      rosterMode === "overall"
        ? state.assignments.some((a) => !isWithdrawn(student, a) && individuallyMarked(student, a))
        : !withdrawn && individuallyMarked(student, assignment);
    const individualBadge = isIndividual ? individualIndicator() : "";
    const elpBadge = student.elp === true ? elpIndicator() : "";
    // Withdrawal remains explicit text, not a fifth abbreviated badge.
    const withdrawalNote = hasWithdrawn(student)
      ? `<span class="roster-withdrawal-note" title="Student withdrew from ${escapeHtml(withdrawalAssessmentName(student))} onward">Withdrawn from ${escapeHtml(withdrawalAssessmentName(student))}</span>`
      : "";
    const noteBadge = (assignment.notes?.[student.id] || "").trim()
      ? '<span class="roster-note" title="Assessment note available" aria-label="Assessment note available"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M13 3v5h5"/><path d="m11 15 7-7 2 2-7 7-3 1z"/></svg></span>'
      : "";
    const lateBadge = !withdrawn && timing.startsWith("Late ") ? indicator("late", `${timing} after assessment deadline`) : "";
    if (withdrawn) row.classList.add("is-withdrawn");
    if (student.id === state.selectedStudentId) {
      row.classList.add("active");
      row.setAttribute("aria-selected", "true");
    }
    row.innerHTML = `
      <td><span class="roster-student-line"><span class="roster-student-name">${escapeHtml(student.name || "Unnamed student")}</span>${individualBadge}${elpBadge}${noteBadge}${lateBadge}</span>${withdrawalNote}${breakdown ? `<span class="roster-assessment-breakdown" title="${escapeHtml(state.assignments.map((a, i) => `${a.name}: ${isWithdrawn(student, a) ? "Withdrawn" : isComplete(student, a) ? (isCompetency(a) ? competencyResult(student, a).grade : formatMark(finalAssessmentMark(student, a))) : "In progress"}`).join(" | "))}">${escapeHtml(breakdown)}</span>` : ""}</td>
      <td>${escapeHtml(student.studentId || "—")}</td>
      <td class="numeric">${isCompetency(assignment) && !overall ? "—" : mark === null ? "—" : markedValueHtml(mark, overridden, penalty)}</td>
      <td>${withdrawn ? "—" : grade === null ? "—" : grade === "Hurdle not met" ? '<span class="hurdle-roster-flag">Hurdle not met</span>' : grade === "In progress" ? '<span class="roster-outcome-pending">In progress</span>' : `<span class="status-label status-label--grade grade-${grade.toLowerCase()}">${escapeHtml(grade)}</span>`}${overall?.override ? ' <span class="status-label status-label--override" title="Course outcome overridden">OV</span>' : ""}</td>
      <td><div class="row-actions"><button type="button" class="remove-student danger" aria-label="Remove student" title="Remove student">×</button></div></td>
    `;

    row.addEventListener("click", (e) => {
      if (e.target.closest(".remove-student")) return;
      state.selectedStudentId = student.id;
      saveState();
      renderStudents();
      renderMarking();
    });

    row.querySelector(".remove-student").addEventListener("click", (e) => {
      e.stopPropagation();
      const studentLabel = student.name || student.studentId || "this student";
      if (
        !confirm(
          `Remove “${studentLabel}” from the class roster? This will permanently delete their marks and manual overrides across all assessments. Export your session first if you need a backup.`,
        )
      )
        return;
      state.students = state.students.filter((s) => s.id !== student.id);
      if (state.courseResolutions) delete state.courseResolutions[student.id];
      state.assignments.forEach((a) => {
        delete a.marks[student.id];
        if (a.overrides) delete a.overrides[student.id];
        if (a.submissions) delete a.submissions[student.id];
        if (a.extensions) delete a.extensions[student.id];
        if (a.notes) delete a.notes[student.id];
        if (a.groups) {
          a.groups.forEach((g) => {
            g.memberIds = g.memberIds.filter((id) => id !== student.id);
            g.individualIds = (g.individualIds || []).filter((id) => id !== student.id);
          });
          a.groups = a.groups.filter((g) => g.memberIds.length);
        }
      });
      if (state.selectedStudentId === student.id) state.selectedStudentId = state.students[0]?.id || null;
      saveState();
      renderStudents();
      renderMarking();
    });

    els.studentTableBody.appendChild(row);
  });
  if (state.students.length && !visibleStudents) {
    els.studentTableBody.innerHTML = '<tr><td colspan="5" class="section-note">No matching students.</td></tr>';
  }
}

// Search only filters the roster presentation; it never removes student records.
function searchNormalise(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
function withinOneEdit(a, b) {
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 4) return false;
  let i = 0,
    k = 0,
    edits = 0;
  while (i < a.length && k < b.length) {
    if (a[i] === b[k]) {
      i++;
      k++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) k++;
    else {
      i++;
      k++;
    }
  }
  return edits + Number(i < a.length || k < b.length) <= 1;
}
function studentMatchesQuery(student, rawQuery) {
  const query = searchNormalise(rawQuery);
  if (!query) return true;
  const name = searchNormalise(student.name);
  const id = searchNormalise(student.studentId);
  const words = (name + " " + id).trim().split(/\s+/);
  return query
    .split(/\s+/)
    .every(
      (token) => name.includes(token) || id.includes(token) || words.some((word) => word.startsWith(token) || withinOneEdit(word, token)),
    );
}
document.querySelector("#rosterSearch").addEventListener("input", () => renderStudents());
for (const [id, mode] of [
  ["rosterAssessmentView", "assessment"],
  ["rosterOverallView", "overall"],
]) {
  document.getElementById(id).addEventListener("click", () => {
    if (rosterMode === mode) return;
    rosterMode = mode;
    renderStudents();
  });
}

function renderMarking() {
  const assignment = currentAssignment();
  const student = currentStudent();
  updateCopyGradesAvailability(student, assignment);
  const withdrawnControl = document.getElementById("studentWithdrawalControl");
  withdrawnControl.hidden = !student;
  document.getElementById("studentWithdrawal").checked = !!student && isWithdrawn(student, assignment);
  const withdrawn = !!student && isWithdrawn(student, assignment);
  document.querySelector(".marking-panel").classList.toggle("is-withdrawn", withdrawn);
  const withdrawnNotice = document.getElementById("studentWithdrawalMessage");
  withdrawnNotice.hidden = !withdrawn;
  if (withdrawn)
    withdrawnNotice.textContent = `Student withdrew from course from ${withdrawalAssessmentName(student)} onward. This assessment is read-only; earlier results are retained.`;
  const elpControl = document.getElementById("studentElpControl");
  elpControl.hidden = !student;
  document.getElementById("studentElp").checked = student?.elp === true;
  document.getElementById("workspaceOverrideBadge").hidden = !student || withdrawn || isCompetency(assignment) || !hasOverride(student, assignment);

  if (!student) {
    els.markingTitle.textContent = "Select a student";
    els.markingEmpty.hidden = false;
    els.markingContent.hidden = true;
    els.overallMark.textContent = "—";
    document.getElementById("overallResult").classList.remove("has-late-penalty");
    document.getElementById("latePenaltyDetail").hidden = true;
    els.overallGrade.textContent = "—";
    document.getElementById("overrideControls").hidden = true;
    closeInlineMarkEditor();
    // Prevent stale submission timing from remaining visible after a full reset.
    document.getElementById("lateSubmitted").value = "";
    document.getElementById("lateExtensionReceived").checked = false;
    document.getElementById("lateExtensionReceived").disabled = true;
    document.getElementById("lateExtensionDeadline").value = "";
    document.getElementById("lateDeadlineDisplay").hidden = false;
    document.getElementById("lateExtensionDeadline").hidden = true;
    document.getElementById("lateResult").textContent = "—";
    renderStudentNote(null, assignment);
    document.getElementById("courseOutcomePanel").hidden = true;
    return;
  }

  const completed = isComplete(student, assignment);
  const penalty = latePenaltyInfo(student, assignment);
  const mark = penalty.adjustedMark;
  els.markingTitle.textContent = student.name || student.studentId || "Selected student";
  els.markingEmpty.hidden = true;
  els.markingContent.hidden = false;
  // The marking workspace previews the accumulated rubric mark as bands are selected.
  // A preview does not make an incomplete rubric a final grade in the roster,
  // analytics, print record or combined assessment result.
  const selectedCount = assignment.criteria.filter((c) => assessmentBand(studentMarks(student, assignment)[c.id], assignment)).length;
  const hasCalculatedResult = (!isCompetency(assignment) && hasOverride(student, assignment)) || selectedCount > 0;
  document.getElementById("overallResult").classList.toggle("has-late-penalty", penalty.applied && hasCalculatedResult && !withdrawn);
  const competency = isCompetency(assignment);
  const competencyGrade = competency && completed ? competencyResult(student, assignment).grade : null;
  els.overallMark.textContent = withdrawn ? "—" : competency
    ? (competencyGrade || (hasCalculatedResult ? "…" : "—"))
    : hasCalculatedResult ? formatMark(mark) : "—";
  els.overallGrade.textContent = withdrawn ? "Withdrawn" : competency
    ? (completed ? "" : "In progress")
    : completed ? gradeForMark(mark) : hasCalculatedResult ? `${gradeForMark(mark)} · In progress` : "In progress";
  document.getElementById("overallResult").classList.toggle("is-competency-result", competency);
  updateOverrideControls(student, assignment);
  els.printClass.textContent = state.className || "—";
  els.printAssignment.textContent = assignment.name || "—";
  els.printStudent.textContent = student.name || "—";
  els.printStudentId.textContent = student.studentId || "—";

  renderPriorMarks(student);
  renderCourseOutcome(student);
  renderLateness(student, assignment);
  renderGroupPanel(student, assignment);
  renderStudentNote(student, assignment);
  els.markingCriteria.innerHTML = "";
  assignment.criteria.forEach((criterion) => {
    const selected = studentMarks(student, assignment)[criterion.id] || "";
    const selectedBand = assessmentBand(selected, assignment);
    const contribution = selectedBand ? (selectedBand.midpoint * (Number(criterion.weight) || 0)) / 100 : 0;

    const item = document.createElement("section");
    item.className = "marking-item" + ((!isCompetency(assignment) && hasOverride(student, assignment)) || withdrawn ? " rubric-suspended" : "");
    item.innerHTML = `
      <div class="marking-item-head">
        <div class="marking-item-title">${escapeHtml(criterion.title || "Untitled criterion")}</div>
        <div class="marking-item-weight">${formatMark(Number(criterion.weight) || 0)}%</div>
        <div class="marking-item-score${isCompetency(assignment) && selectedBand ? ` competency-score-${selectedBand.key.toLowerCase()}` : ""}">${isCompetency(assignment) ? (selectedBand ? selectedBand.label : "Not marked") : selectedBand ? `${selectedBand.midpoint} × ${formatMark(Number(criterion.weight) || 0)}% = ${formatMark(contribution)}` : "Not marked"}</div>
      </div>
      <div class="band-options${isCompetency(assignment) ? " is-competency" : ""}" role="radiogroup" aria-label="${escapeHtml(criterion.title || "Criterion")} band"></div>
    `;

    const options = item.querySelector(".band-options");
    assessmentBands(assignment).forEach((band) => {
      const option = document.createElement("label");
      option.className = `band-option band-${band.key.toLowerCase()}`;
      option.innerHTML = `
        <input type="radio" name="band-${criterion.id}" value="${band.key}" ${selected === band.key ? "checked" : ""}>
        <span>
          <strong class="band-code">${escapeHtml(band.short)}</strong>
          ${isCompetency(assignment) ? `<span class="band-midpoint">${escapeHtml(band.label)}</span>` : `<span class="band-midpoint">${band.midpoint}</span>`}
        </span>
      `;
      option.querySelector("input").disabled = withdrawn || (!isCompetency(assignment) && hasOverride(student, assignment));
      // Clicking the currently selected band clears it (radio inputs do not
      // normally fire change when clicked again). Preserve the other bands.
      if (selected === band.key && !withdrawn && (isCompetency(assignment) || !hasOverride(student, assignment))) {
        option.addEventListener("click", (event) => {
          event.preventDefault();
          setEffectiveBand(student, assignment, criterion.id, null);
          saveState();
          renderStudents();
          renderMarking();
        });
      }
      option.querySelector("input").addEventListener("change", () => {
        if (isWithdrawn(student, assignment)) return;
        setEffectiveBand(student, assignment, criterion.id, band.key);
        saveState();
        renderStudents();
        renderMarking();
      });
      options.appendChild(option);
    });

    els.markingCriteria.appendChild(item);
  });
}

function renderBandReference() {
  if (!els.bandReference) return;
  els.bandReference.innerHTML = assessmentBands(currentAssignment()).map(
    (b) => `
    <div class="reference-band">
      <strong>${escapeHtml(b.label)}</strong>
      <span>${b.midpoint}</span>
    </div>
  `,
  ).join("");
}

function escapeHtml(value) {
  return String(value ?? "").replace(
    /[&<>'"]/g,
    (ch) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "'": "&#039;",
        '"': "&quot;",
      })[ch],
  );
}

els.className.addEventListener("input", () => {
  state.className = els.className.value;
  document.getElementById("setupClassPreview").textContent = state.className || "Class settings";
  saveState();
  updateWorkspaceHeading();
  if (currentStudent()) els.printClass.textContent = state.className || "—";
});
document.querySelector("#classPeriod").addEventListener("change", (event) => {
  state.classPeriod = event.target.value;
  saveState();
});

// The checkbox only unlocks the year; it never resets an already chosen year.
// A new session starts with the current calendar year, but saved years remain fixed.
const classYearField = document.querySelector("#classYear");
const editClassYearCheckbox = document.querySelector("#editClassYear");
editClassYearCheckbox.addEventListener("change", () => {
  classYearField.readOnly = !editClassYearCheckbox.checked;
  classYearField.title = editClassYearCheckbox.checked ? "Enter the class year (2000–2200)" : "Enable Edit year to change";
  if (editClassYearCheckbox.checked) classYearField.focus();
});
classYearField.addEventListener("change", () => {
  if (classYearField.readOnly) return;
  const value = Number(classYearField.value);
  if (Number.isInteger(value) && value >= 2000 && value <= 2200) {
    state.classYear = value;
    saveState();
  } else {
    classYearField.value = String(state.classYear);
  }
});

els.assignmentName.addEventListener("input", () => {
  currentAssignment().name = els.assignmentName.value;
  document.getElementById("setupAssessmentPreview").textContent = currentAssignment().name || "Assessment settings";
  saveState();
  renderStudents();
  renderMarking();
  const selectedOption = els.assignmentSelect.querySelector(`option[value="${currentAssignment().id}"]`);
  if (selectedOption) selectedOption.textContent = currentAssignment().name || "Untitled assessment";
});

els.assignmentSelect.addEventListener("change", () => {
  state.selectedAssignmentId = els.assignmentSelect.value;
  saveState();
  render();
});

els.newAssignmentBtn.addEventListener("click", () => {
  const assignment = createAssignment(`Assessment ${state.assignments.length + 1}`);
  if (framework() === "sy") { assignment.gradingSystem = "competency"; assignment.hurdle = true; assignment.weight = 0; }
  else assignment.weight = Math.max(0, Math.round((100 - totalAssessmentWeight()) * 100) / 100);
  state.assignments.push(assignment);
  state.selectedAssignmentId = assignment.id;
  saveState();
  render();
  els.assignmentName.focus();
  els.assignmentName.select();
});

els.deleteAssignmentBtn.addEventListener("click", () => {
  if (state.assignments.length <= 1) return;
  const assignment = currentAssignment();
  if (!confirm(`Delete “${assignment.name || "Untitled assessment"}” and its marks? Class students will be retained.`)) return;
  const index = state.assignments.findIndex((a) => a.id === assignment.id);
  const successor = state.assignments[index + 1]?.id || null;
  for (const student of state.students) {
    if (student.withdrawnFromAssessmentId === assignment.id) {
      if (successor) student.withdrawnFromAssessmentId = successor;
      else delete student.withdrawnFromAssessmentId;
    }
  }
  state.assignments = state.assignments.filter((a) => a.id !== assignment.id);
  state.selectedAssignmentId = state.assignments[0].id;
  saveState();
  render();
});

els.addCriterionBtn.addEventListener("click", () => {
  const assignment = currentAssignment();
  assignment.criteria.push({ id: uid(), title: `Criterion ${assignment.criteria.length + 1}`, weight: 0 });
  saveState();
  renderCriteria();
});

// Withdrawal takes effect from the selected assessment onward, never retroactively.
// Stored rubric, notes, group links and overrides are not deleted.
document.getElementById("studentWithdrawal").addEventListener("change", (event) => {
  const student = currentStudent();
  const assessment = currentAssignment();
  if (!student || !assessment) return;
  if (event.target.checked) {
    const message = `Mark this student as withdrawn from ${assessment.name || "this assessment"} onward? Their earlier marks remain visible. Affected records will be excluded from calculations and locked, but retained if withdrawal is reversed.`;
    if (!confirm(message)) {
      event.target.checked = isWithdrawn(student, assessment);
      return;
    }
    student.withdrawnFromAssessmentId = assessment.id;
  } else {
    if (!hasWithdrawn(student)) return;
    if (
      !confirm(
        `Restore this student's marking access from ${withdrawalAssessmentName(student)} onward? Saved assessment records will become available again.`,
      )
    ) {
      event.target.checked = true;
      return;
    }
    delete student.withdrawnFromAssessmentId;
  }
  noteViewMode = "closed";
  saveState();
  render();
});

// ELP is a class-level student reference only, not an assessment or marking rule.
document.getElementById("studentElp").addEventListener("change", (event) => {
  const student = currentStudent();
  if (!student) return;
  student.elp = event.target.checked;
  saveState();
  renderStudents();
});

els.addStudentBtn.addEventListener("click", addStudent);
els.studentName.addEventListener("keydown", (e) => {
  if (e.key === "Enter") addStudent();
});
els.studentId.addEventListener("keydown", (e) => {
  if (e.key === "Enter") addStudent();
});

function addStudent() {
  const name = els.studentName.value.trim();
  const studentId = els.studentId.value.trim();
  if (!name && !studentId) {
    els.studentName.focus();
    return;
  }

  const assignment = currentAssignment();
  if (studentId && state.students.some((s) => s.studentId.toLowerCase() === studentId.toLowerCase())) {
    alert("This student ID is already in the class roster.");
    return;
  }
  const student = { id: uid(), name, studentId, elp: false };
  state.students.push(student);
  state.selectedStudentId = student.id;
  els.studentName.value = "";
  els.studentId.value = "";
  saveState();
  renderStudents();
  renderMarking();
  els.studentName.focus();
}

document.querySelector("#printBtn").addEventListener("click", () => {
  renderCohortPrint();
  window.print();
});

els.resetBtn.addEventListener("click", () => {
  if (!confirm("Start fresh? This will clear all locally saved classes, assessments, students and marks in this browser.")) return;
  localStorage.removeItem(STORAGE_KEY);
  state = defaultState();
  editClassYearCheckbox.checked = false;
  classYearField.readOnly = true;
  // Reset transient inputs and filters, not just the persisted data model.
  els.studentName.value = "";
  els.studentId.value = "";
  document.getElementById("rosterSearch").value = "";
  document.getElementById("lateDeadline").value = "";
  document.getElementById("lateSubmitted").value = "";
  document.getElementById("lateExtensionReceived").checked = false;
  document.getElementById("lateExtensionReceived").disabled = true;
  document.getElementById("lateExtensionDeadline").value = "";
  document.getElementById("lateDeadlineDisplay").hidden = false;
  document.getElementById("lateExtensionDeadline").hidden = true;
  document.getElementById("lateResult").textContent = "—";
  document.getElementById("rosterImportStatus").textContent = "";
  document.getElementById("analyticsScope").value = "current";
  document.getElementById("courseOutcomeNote").value = "";
  render();
  saveState();
});

render();

// Cohort analytics deliberately exclude incomplete rubrics.
let analyticsView = "distribution";
const statsGrid = document.querySelector("#statsGrid");
const analyticsChart = document.querySelector("#analyticsChart");
const analyticsNote = document.querySelector("#analyticsNote");
const gradeCounts = document.querySelector("#gradeCounts");
const distributionBtn = document.querySelector("#distributionBtn");
const curveBtn = document.querySelector("#curveBtn");
const stackedBtn = document.querySelector("#stackedBtn");
const baseRender = render;
render = function () {
  baseRender();
  updateWorkspaceHeading();
  renderAnalytics();
};
function updateWorkspaceHeading() {
  document.querySelector("#workspaceAssessment").textContent = currentAssignment().name || "Untitled assessment";
  document.querySelector("#rosterClassName").textContent = state.className || "Class not named";
}
function completedStudents() {
  const assignment = currentAssignment();
  return state.students.filter((s) => isComplete(s, assignment));
}
function statsOf(values) {
  const n = values.length;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const sorted = [...values].sort((a, b) => a - b);
  const median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const sd = Math.sqrt(values.reduce((sum, x) => sum + (x - mean) ** 2, 0) / n);
  return { mean, median, sd };
}
function gradeColor(g) {
  return { FL: "#f2c9c9", PS: "#f6e8b9", CR: "#cdebdc", DN: "#cddff6", HD: "#e1d3f4" }[g] || "#dddddd";
}
// The same SVG renderer powers the live analytics and printed reports.
// Print deliberately omits interactive student markers while retaining the
// observed 10-point distribution and the fitted normal reference curve.
function distributionChartSVG(marks, { showCurve = false, students = [], assessment = null, selectedStudentId = null } = {}) {
  if (!marks.length) return "";
  const { mean, sd } = statsOf(marks);
  const bins = Array(10).fill(0);
  for (const mark of marks) bins[Math.min(9, Math.floor(mark / 10))]++;
  const W = 800,
    H = 265,
    L = 40,
    R = 16,
    T = 14,
    B = 36;
  const chartW = W - L - R,
    chartH = H - T - B;
  const normal = (x) => (sd > 0 ? (Math.exp(-0.5 * ((x - mean) / sd) ** 2) / (sd * Math.sqrt(2 * Math.PI))) * marks.length * 10 : 0);
  const curveValues = showCurve && sd > 0 ? Array.from({ length: 101 }, (_, i) => normal(i)) : [];
  const maxY = Math.max(1, ...bins, ...curveValues);
  const y = (value) => T + chartH - (value / maxY) * chartH;
  const grid = Array.from({ length: 5 }, (_, i) => {
    const value = (maxY * i) / 4;
    const ordinate = y(value);
    return `<line x1="${L}" x2="${W - R}" y1="${ordinate}" y2="${ordinate}" stroke="#ddd"/><text x="${L - 8}" y="${ordinate + 4}" text-anchor="end" font-size="11" fill="#666">${formatMark(value)}</text>`;
  }).join("");
  const bars = bins
    .map((count, i) => {
      const x = L + (i * chartW) / 10 + 3;
      const height = Math.max(0, T + chartH - y(count));
      return `<rect x="${x}" y="${y(count)}" width="${chartW / 10 - 6}" height="${height}" fill="${gradeColor(gradeForMark(i * 10 + 5))}"><title>${i * 10}–${i === 9 ? 100 : i * 10 + 9}: ${count} students</title></rect>`;
    })
    .join("");
  const curve =
    showCurve && sd > 0
      ? `<polyline points="${Array.from({ length: 201 }, (_, i) => {
          const mark = i / 2;
          return `${L + (mark * chartW) / 100},${y(normal(mark))}`;
        }).join(" ")}" fill="none" stroke="#242424" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>`
      : "";
  const labels = Array.from(
    { length: 11 },
    (_, i) => `<text x="${L + (i * chartW) / 10}" y="${H - 12}" text-anchor="middle" font-size="12" fill="#555">${i * 10}</text>`,
  ).join("");
  const seenAtMark = new Map();
  const markers = assessment
    ? students
        .map((student) => {
          const mark = finalAssessmentMark(student, assessment);
          const rounded = Math.round(mark);
          const offset = seenAtMark.get(rounded) || 0;
          seenAtMark.set(rounded, offset + 1);
          const bin = Math.min(9, Math.floor(mark / 10));
          const plotY = showCurve && sd > 0 ? y(normal(mark)) : y(bins[bin]);
          const cx = L + (mark * chartW) / 100;
          const cy = Math.max(T + 8, Math.min(T + chartH - 8, plotY - 9 - (offset % 3) * 9));
          const selected = student.id === selectedStudentId;
          const label = escapeHtml(`${student.name || student.studentId || "Student"}, ${formatMark(mark)} marks. Open student.`);
          return `<circle class="student-chart-point${selected ? " is-selected" : ""}" cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${selected ? 6 : 4.5}" data-student-id="${escapeHtml(student.id)}" role="button" tabindex="0" aria-label="${label}"><title>${label}</title></circle>`;
        })
        .join("")
    : "";
  return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Student mark distribution from 0 to 100${showCurve && sd > 0 ? ", with a fitted normal reference curve" : ""}">${grid}${bars}${curve}${labels}<line x1="${L}" x2="${W - R}" y1="${T + chartH}" y2="${T + chartH}" stroke="#111"/>${markers}</svg>`;
}

// An alternative categorical view of the same completed numerical marks.
// A single source of counts is shared by screen and printed stacked graphs.
const NUMERIC_GRADE_BANDS = ["FL", "PS", "CR", "DN", "HD"];
function gradeDistribution(marks) {
  return NUMERIC_GRADE_BANDS.map((grade) => ({
    grade,
    count: marks.filter((mark) => gradeForMark(mark) === grade).length,
    color: gradeColor(grade),
  }));
}
// Each category contains one slot per student, ordered by mark within that
// grade band. Pins are attached to those slots, not to a false 0–100 x-axis.
// Print uses the same compact bars without interactive markers.
function stackedGradeChartSVG(marks, { points = [], selectedStudentId = null } = {}) {
  if (!marks.length) return "";
  const showPins = points.length > 0;
  // A compact marker strip sits directly on the top edge of the bar.
  // Add one extra near-bar row only for denser cohorts so adjacent circles
  // remain individually selectable without the long leader lines.
  const markerRows = showPins ? Math.min(4, Math.max(1, Math.ceil(points.length / 55))) : 0;
  const W = 800, left = 16, right = 16;
  const barY = showPins ? 15 + (markerRows - 1) * 11 : 10, barH = 37;
  const H = barY + barH + 37;
  const width = W - left - right;
  const counts = gradeDistribution(marks);
  const slots = new Map();
  let x = left;
  const segments = counts.map(({ grade, count, color }) => {
    const start = x;
    const w = width * count / marks.length;
    x += w;
    slots.set(grade, { start, width: w, count });
    if (!count) return "";
    const label = `${grade}: ${count} of ${marks.length} (${(count / marks.length * 100).toFixed(1)}%)`;
    return `<rect x="${start.toFixed(3)}" y="${barY}" width="${w.toFixed(3)}" height="${barH}" fill="${color}"><title>${label}</title></rect>` +
      (w >= 45 ? `<text x="${(start + w / 2).toFixed(3)}" y="${barY + barH / 2 + 5}" text-anchor="middle" font-size="15" fill="#111" font-weight="700">${grade}</text>` : "");
  }).join("");
  // Keep the counts as one compact, left-aligned line, rather than spacing five
  // items across the entire chart width as though each labelled a segment.
  let legendX = left;
  const legend = counts.map(({ grade, count, color }) => {
    const position = legendX;
    legendX += 13 + 6 + (grade.length + String(count).length + 2) * 7.5 + 13;
    return `<rect x="${position.toFixed(2)}" y="${barY + barH + 14}" width="11" height="11" fill="${color}" stroke="#999" stroke-width="0.6"/>` +
      `<text x="${(position + 17).toFixed(2)}" y="${barY + barH + 24}" font-size="13" fill="#333">${grade} ${count}</text>`;
  }).join("");
  let pins = "";
  if (showPins) {
    const positions = new Map();
    for (const { grade } of counts) {
      const bandPoints = points.filter(({ mark }) => gradeForMark(mark) === grade)
        .sort((a, b) => a.mark - b.mark || String(a.student.id).localeCompare(String(b.student.id)));
      const slot = slots.get(grade);
      bandPoints.forEach(({ student, mark }, i) => {
        // Distribute individual markers over categorical slots. With a
        // typical class they rest directly on the top edge of the stack;
        // dense cohorts use a few tightly spaced rows, without stems.
        const lane = i % markerRows;
        const anchor = slot.start + slot.width * (i + 0.5) / bandPoints.length;
        const px = Math.max(left + 7, Math.min(W - right - 7, anchor));
        const py = barY - 3 - lane * 11;
        const selected = student.id === selectedStudentId;
        const text = escapeHtml(`${student.name || student.studentId || "Student"}, overall ${formatMark(mark)} (${grade}). Select student.`);
        const id = escapeHtml(student.id);
        const marker = `<circle class="student-chart-point stacked-student-pin${selected ? " is-selected" : ""}" cx="${px.toFixed(2)}" cy="${py.toFixed(2)}" r="${selected ? 7 : 6}" fill="${selected ? "#111" : "#fff"}" stroke="${selected ? "#fff" : "#222"}" stroke-width="2" data-student-id="${id}" role="button" tabindex="0" aria-label="${text}"><title>${text}</title></circle>`;
        positions.set(student.id, marker);
      });
    }
    pins = Array.from(positions.values()).join("");
  }
  const label = counts.map(({ grade, count }) => `${grade} ${count}`).join(", ");
  return `<svg class="stacked-grade-chart${showPins ? " has-student-pins" : ""}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="${showPins ? "group" : "img"}" aria-label="Grade distribution for ${marks.length} completed results: ${label}">` +
    `<rect x="${left}" y="${barY}" width="${width}" height="${barH}" fill="#eee" stroke="#aaa"/>${segments}${pins}${legend}</svg>`;
}

function stackedCompetencyCounts(assessment) {
  const active = state.students.filter((student) => !isWithdrawn(student, assessment));
  const complete = active.filter((student) => isComplete(student, assessment));
  const sy = complete.filter((student) => competencyResult(student, assessment).grade === "SY").length;
  return { active: active.length, complete: complete.length, sy, uf: complete.length - sy, pending: active.length - complete.length };
}
function stackedCompetencyBar(assessment, printable = false) {
  const { active, sy, uf, pending } = stackedCompetencyCounts(assessment);
  const segments = [["sy", sy], ["uf", uf], ["pending", pending]]
    .filter(([, count]) => count > 0).map(([kind, count]) =>
      `<span class="${printable ? "print-competency-chart-" : "competency-chart-"}${kind}" style="${printable ? `width:${(count / active * 100).toFixed(4)}%` : `flex:${count}`}"></span>`).join("");
  const legend = `<div class="stacked-competency-legend">SY ${sy} · UF ${uf} · In progress ${pending}</div>`;
  return `<div class="${printable ? "print-competency-chart" : "competency-chart"} stacked-competency-chart" role="img" aria-label="${escapeHtml(`SY ${sy}, UF ${uf}, in progress ${pending}`)}">${segments}</div>${legend}`;
}
function stackedAssessmentSection(assessment) {
  const active = state.students.filter((student) => !isWithdrawn(student, assessment));
  const completed = active.filter((student) => isComplete(student, assessment));
  const title = escapeHtml(assessment.name || "Untitled assessment");
  const heading = `<h3>${title}</h3>`;
  if (isCompetency(assessment)) {
    const { sy, uf, pending } = stackedCompetencyCounts(assessment);
    const metrics = `${completed.length} / ${active.length} complete · SY ${sy} · UF ${uf} · In progress ${pending}`;
    return `<section class="stacked-analysis-group"><div class="stacked-analysis-heading">${heading}<p>${escapeHtml(metrics)}</p></div>${stackedCompetencyBar(assessment)}</section>`;
  }
  const marks = completed.map((student) => finalAssessmentMark(student, assessment));
  const summary = marks.length ? statsOf(marks) : null;
  const metrics = summary
    ? `${marks.length} / ${active.length} graded · Mean ${formatMark(summary.mean)} · Median ${formatMark(summary.median)} · SD ${formatMark(summary.sd)}`
    : `0 / ${active.length} graded`;
  return `<section class="stacked-analysis-group"><div class="stacked-analysis-heading">${heading}<p>${escapeHtml(metrics)}</p></div>${marks.length ? stackedGradeChartSVG(marks) : '<p class="stacked-analysis-empty">No completed marks yet.</p>'}</section>`;
}
function stackedAnalyticsHtml(marks, candidates, isOverall) {
  if (!isOverall) return stackedGradeChartSVG(marks);
  const points = candidates.map((student) => ({ student, mark: overallStudent(student).mark }));
  const overall = `<section class="stacked-analysis-group stacked-analysis-overall"><div class="stacked-analysis-heading"><h3>Combined course grade</h3><p>${marks.length} completed results${marks.length ? " · Select a student circle to open their marking record" : ""}</p></div>${marks.length ? stackedGradeChartSVG(marks, { points, selectedStudentId: state.selectedStudentId }) : '<p class="stacked-analysis-empty">No complete course results yet.</p>'}</section>`;
  return `<div class="stacked-analysis-list">${overall}${state.assignments.map(stackedAssessmentSection).join("")}</div>`;
}

function renderCompetencyAnalytics(assessment) {
  const overall = assessment === null;
  const records = state.students.filter((st) => overall ? !hasWithdrawn(st) : !isWithdrawn(st, assessment));
  const values = records.map((st) => overall
    ? { ready: courseOutcome(st).ready, grade: courseOutcome(st).grade }
    : competencyResult(st, assessment));
  const sy = values.filter((v) => v.ready && v.grade === "SY").length;
  const us = values.filter((v) => v.ready && v.grade !== "SY").length;
  const pending = records.length - sy - us;
  const name = overall ? "SY/FL course outcomes" : "Competency assessment outcomes";
  const n = Math.max(1, records.length);
  statsGrid.innerHTML = [["Satisfactory", sy], ["Unsatisfactory / review", us], ["Incomplete", pending], ["Completion", `${Math.round((sy + us) / n * 100)}%`]]
    .map(([label, value]) => `<div class="stat"><strong>${value}</strong><span>${label}</span></div>`).join("");
  const heading = `${name}: ${sy} satisfactory, ${us} unsatisfactory/review, ${pending} incomplete.`;
  analyticsNote.textContent = `${heading} Competency outcomes are reported separately from numerical course marks.`;
  const overallBar = `<div class="competency-chart" role="img" aria-label="${escapeHtml(heading)}"><span class="competency-chart-sy" style="flex:${sy}"></span><span class="competency-chart-us" style="flex:${us}"></span><span class="competency-chart-pending" style="flex:${pending}"></span></div>`;
  analyticsChart.innerHTML = overall
    ? `<div class="stacked-analysis-list"><section class="stacked-analysis-group stacked-analysis-overall"><div class="stacked-analysis-heading"><h3>Combined course outcome</h3><p>${sy} SY · ${us} not satisfactory / review · ${pending} in progress</p></div>${overallBar}</section>${state.assignments.map(stackedAssessmentSection).join("")}</div>`
    : overallBar;
  gradeCounts.innerHTML = `<span class="grade-count grade-sy">SY ${sy}</span><span class="grade-count grade-uf">UF / review ${us}</span><span class="grade-count">Incomplete ${pending}</span>`;
  // Competency is always categorical and already uses a stacked outcome bar.
  distributionBtn.disabled = true;
  curveBtn.disabled = true;
  stackedBtn.disabled = !overall;
  for (const button of [distributionBtn, curveBtn, stackedBtn]) {
    const selected = button === stackedBtn;
    button.classList.toggle("is-current", selected);
    button.setAttribute("aria-pressed", String(selected));
  }
  gradeCounts.hidden = overall;
  const active = state.students.filter((st) => !isWithdrawn(st, currentAssignment())).length;
  const complete = completedStudents().length;
  document.getElementById("gradedCount").textContent = String(complete);
  document.getElementById("pendingCount").textContent = String(active - complete);
  document.getElementById("withdrawnCount").textContent = String(state.students.length - active);
  document.getElementById("withdrawnProgress").hidden = active === state.students.length;
}

function renderAnalytics() {
  const a = currentAssignment();
  distributionBtn.disabled = false; curveBtn.disabled = false; stackedBtn.disabled = false;
  const overallScope = analyticsScope() === "overall";
  if ((!overallScope && isCompetency(a)) || (overallScope && framework() === "sy")) {
    renderCompetencyAnalytics(overallScope ? null : a);
    return;
  }
  updateWorkspaceHeading();
  const complete = completedStudents();
  const isOverall = analyticsScope() === "overall";
  const candidates = isOverall ? state.students.filter((s) => overallStudent(s).ready && !frameworkIssues().length) : complete;
  const marks = candidates.map((s) => (isOverall ? overallStudent(s).mark : finalAssessmentMark(s, a)));
  const n = marks.length;
  const active = state.students.filter((student) => (isOverall ? !hasWithdrawn(student) : !isWithdrawn(student, a))).length;
  const withdrawnCount = state.students.length - state.students.filter((student) => !isWithdrawn(student, a)).length;
  document.querySelector("#gradedCount").textContent = String(complete.length);
  document.querySelector("#pendingCount").textContent = String(state.students.length - withdrawnCount - complete.length);
  const withdrawalProgress = document.getElementById("withdrawnProgress");
  withdrawalProgress.hidden = withdrawnCount === 0;
  document.getElementById("withdrawnCount").textContent = String(withdrawnCount);
  const { mean, median, sd } = n ? statsOf(marks) : { mean: 0, median: 0, sd: 0 };
  statsGrid.innerHTML = [
    ["Marked", `${n} / ${active}`],
    ["Mean", n ? formatMark(mean) : "—"],
    ["Median", n ? formatMark(median) : "—"],
    ["Std. deviation", n ? formatMark(sd) : "—"],
  ]
    .map(([label, value]) => `<div class="stat"><strong>${value}</strong><span>${label}</span></div>`)
    .join("");
  for (const [view, button] of [["distribution", distributionBtn], ["curve", curveBtn], ["stacked", stackedBtn]]) {
    const selected = analyticsView === view;
    button.classList.toggle("is-current", selected);
    button.setAttribute("aria-pressed", String(selected));
  }
  gradeCounts.hidden = analyticsView === "stacked";
  analyticsNote.textContent = n
    ? `Based on ${n} ${isOverall ? "fully graded class" : "graded"} ${n === 1 ? "student" : "students"}. ${active - n} incomplete ${active - n === 1 ? "record is" : "records are"} excluded. ${analyticsView === "curve" ? "The curve is a normal-distribution reference fitted to this cohort, not a grading target." : analyticsView === "stacked" ? "The stacked bar shows the proportion of completed marks in each FL–HD grade band." : "Bars show observed marks in 10-point intervals."}`
    : "No final marks yet. Complete every rubric criterion or enter a manual final assessment mark.";
  if (isOverall) analyticsNote.textContent += " Overall course marks are rounded to whole marks (0.5 rounds up).";
  if (active !== state.students.length)
    analyticsNote.textContent += ` ${state.students.length - active} withdrawn ${state.students.length - active === 1 ? "record is" : "records are"} excluded.`;
  const grades = ["FL", "PS", "CR", "DN", "HD"];
  gradeCounts.innerHTML = grades
    .map(
      (g) =>
        `<span class="grade-count grade-${g.toLowerCase()}"><strong>${g}</strong> ${marks.filter((m) => gradeForMark(m) === g).length}</span>`,
    )
    .join("");
  if (!n && !(isOverall && analyticsView === "stacked")) {
    analyticsChart.innerHTML = '<div class="empty-state">Complete a student rubric to see the mark distribution.</div>';
    return;
  }
  analyticsChart.innerHTML = analyticsView === "stacked"
    ? stackedAnalyticsHtml(marks, candidates, isOverall)
    : distributionChartSVG(marks, {
        showCurve: analyticsView === "curve",
        students: isOverall ? [] : candidates,
        assessment: a,
        selectedStudentId: state.selectedStudentId,
      });
  if (isOverall && framework() === "hybrid") {
    const flagged = state.students.filter((s) => !hasWithdrawn(s) && courseOutcome(s).unmet.length).length;
    const waived = state.students.filter((s) => !hasWithdrawn(s) && courseOutcome(s).hurdles.some((h) => !!h.waiver)).length;
    analyticsNote.textContent += ` ${flagged} students have unmet hurdles; ${waived} have recorded hurdle waivers. Numerical results exclude competency points.`;
  }
  if (analyticsView === "stacked" && isOverall) analyticsNote.textContent += " Each assessment below uses its own completed records and grading system.";
  if (!isOverall && analyticsView !== "stacked") analyticsNote.textContent += " Select a student dot to open their assessment.";
}
distributionBtn.addEventListener("click", () => {
  analyticsView = "distribution";
  renderAnalytics();
});
curveBtn.addEventListener("click", () => {
  analyticsView = "curve";
  renderAnalytics();
});
stackedBtn.addEventListener("click", () => {
  analyticsView = "stacked";
  renderAnalytics();
});
document.querySelector("#analyticsScope").addEventListener("change", renderAnalytics);
function selectChartStudent(target) {
  const id = target?.closest?.(".student-chart-point")?.dataset.studentId;
  if (!id || (analyticsScope() === "overall" && analyticsView !== "stacked") || !state.students.some((student) => student.id === id)) return;
  state.selectedStudentId = id;
  saveState();
  renderStudents();
  renderMarking();
}
analyticsChart.addEventListener("click", (event) => selectChartStudent(event.target));
analyticsChart.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    if (!event.target.closest?.(".student-chart-point")) return;
    event.preventDefault();
    selectChartStudent(event.target);
  }
});

// Keep statistics in sync with all existing marking and roster operations.
const baseRenderStudents = renderStudents;
renderStudents = function () {
  baseRenderStudents();
  renderAnalytics();
};
const baseRenderWeightStatus = renderWeightStatus;
renderWeightStatus = function () {
  baseRenderWeightStatus();
  renderAnalytics();
};
const baseRenderMarking = renderMarking;
renderMarking = function () {
  baseRenderMarking();
  updateWorkspaceHeading();
};
// Expose setup on first use; keep it folded for established marking sessions.
const configurationDrawer = document.querySelector(".configuration-drawer");
if (!state.className || !currentAssignment().name || totalWeight() !== 100) configurationDrawer.open = true;
render();

// Portable backups: v1 data envelope. Import replaces current local workspace only after validation and confirmation.
function validateImportedState(data) {
  const payload = data?.format === "moodle-rubric-marker" ? data.data : data;
  if (
    !payload ||
    typeof payload.className !== "string" ||
    !Array.isArray(payload.assignments) ||
    !payload.assignments.length ||
    payload.assignments.length > 100
  )
    throw new Error("Invalid class or assessments.");
  const upgraded = structuredClone(payload);
  if (
    upgraded.classPeriod !== undefined &&
    (typeof upgraded.classPeriod !== "string" ||
      !["", "Term 1", "Term 2", "Term 3", "Semester 1", "Semester 2", "Summer term"].includes(upgraded.classPeriod))
  )
    throw new Error("Invalid class term or semester.");
  if (upgraded.classYear !== undefined && (!Number.isInteger(upgraded.classYear) || upgraded.classYear < 2000 || upgraded.classYear > 2200))
    throw new Error("Invalid class year.");
  if (upgraded.classYear === undefined) upgraded.classYear = new Date().getFullYear();
  if (upgraded.classPeriod === undefined) upgraded.classPeriod = "";
  if (!Array.isArray(upgraded.students)) migrateState(upgraded);
  if (upgraded.courseFramework !== undefined && !COURSE_FRAMEWORKS.includes(upgraded.courseFramework)) throw new Error("Invalid course framework.");
  if (upgraded.courseResolutions !== undefined && (!upgraded.courseResolutions || typeof upgraded.courseResolutions !== "object" || Array.isArray(upgraded.courseResolutions))) throw new Error("Invalid course resolutions.");
  if (!Array.isArray(upgraded.students) || upgraded.students.length > 10000) throw new Error("Invalid class roster.");
  const ids = new Set();
  for (const st of upgraded.students) {
    if (!st || typeof st.id !== "string" || !st.id || ids.has(st.id) || typeof st.name !== "string" || typeof st.studentId !== "string")
      throw new Error("Invalid student.");
    if (st.elp !== undefined && typeof st.elp !== "boolean") throw new Error("Invalid student ELP flag.");
    st.elp = st.elp === true; // Older sessions import as unflagged.
    ids.add(st.id);
  }
  const assignmentIds = new Set();
  for (const a of upgraded.assignments) {
    if (
      !a ||
      typeof a.id !== "string" ||
      assignmentIds.has(a.id) ||
      typeof a.name !== "string" ||
      !Array.isArray(a.criteria) ||
      a.criteria.length > 100 ||
      !a.marks ||
      typeof a.marks !== "object" ||
      Array.isArray(a.marks)
    )
      throw new Error("Invalid assessment.");
    assignmentIds.add(a.id);
    if (a.gradingSystem !== undefined && !["standard", "competency"].includes(a.gradingSystem)) throw new Error("Invalid grading system.");
    if (a.competencyCredit !== undefined && typeof a.competencyCredit !== "boolean") throw new Error("Invalid competency course credit flag.");
    if (a.competencyRule !== undefined && !["all", "threshold"].includes(a.competencyRule)) throw new Error("Invalid competency rule.");
    if (a.competencyThreshold !== undefined && (!Number.isFinite(a.competencyThreshold) || a.competencyThreshold < 1 || a.competencyThreshold > 100)) throw new Error("Invalid competency threshold.");
    if (a.hurdle !== undefined && typeof a.hurdle !== "boolean") throw new Error("Invalid hurdle flag.");
    if (a.hurdleMinimum !== undefined && (!Number.isFinite(a.hurdleMinimum) || a.hurdleMinimum < 0 || a.hurdleMinimum > 100)) throw new Error("Invalid hurdle minimum.");
    if (a.deadline !== undefined && (typeof a.deadline !== "string" || !validLocalDateTime(a.deadline)))
      throw new Error("Invalid assessment deadline.");
    if (a.extensions !== undefined) {
      if (!a.extensions || typeof a.extensions !== "object" || Array.isArray(a.extensions))
        throw new Error("Invalid assessment extensions.");
      for (const [sid, value] of Object.entries(a.extensions)) {
        if (!ids.has(sid) || typeof value !== "string" || !validLocalDateTime(value))
          throw new Error("Invalid student extension deadline.");
      }
    }
    if (a.submissions !== undefined) {
      if (!a.submissions || typeof a.submissions !== "object" || Array.isArray(a.submissions)) throw new Error("Invalid submission times.");
      for (const [sid, value] of Object.entries(a.submissions)) {
        if (!ids.has(sid) || typeof value !== "string" || !validLocalDateTime(value)) throw new Error("Invalid student submission time.");
      }
    }
    if (a.notes !== undefined) {
      if (!a.notes || typeof a.notes !== "object" || Array.isArray(a.notes)) throw new Error("Invalid assessment notes.");
      for (const [sid, note] of Object.entries(a.notes)) {
        if (!ids.has(sid) || typeof note !== "string" || note.length > 100000) throw new Error("Invalid student assessment note.");
      }
    }
    if (a.overrides !== undefined) {
      if (!a.overrides || typeof a.overrides !== "object" || Array.isArray(a.overrides)) throw new Error("Invalid overrides.");
      for (const [studentId, mark] of Object.entries(a.overrides)) {
        if (!ids.has(studentId) || typeof mark !== "number" || !Number.isFinite(mark) || mark < 0 || mark > 100)
          throw new Error("Invalid manual mark.");
      }
    }
    if (a.type !== undefined && !["individual", "group"].includes(a.type)) throw new Error("Invalid assessment type.");
    if (a.groups !== undefined) {
      if (!Array.isArray(a.groups) || a.groups.length > 10000) throw new Error("Invalid group records.");
      const linked = new Set();
      for (const g of a.groups) {
        if (
          !g ||
          typeof g.id !== "string" ||
          !Array.isArray(g.memberIds) ||
          !Array.isArray(g.individualIds) ||
          !g.marks ||
          typeof g.marks !== "object" ||
          Array.isArray(g.marks)
        )
          throw new Error("Invalid group.");
        for (const id of g.memberIds) {
          if (!ids.has(id) || linked.has(id)) throw new Error("Invalid or duplicated group member.");
          linked.add(id);
        }
        if (g.individualIds.some((id) => !g.memberIds.includes(id))) throw new Error("Invalid individual group member.");
        if (g.submittedAt !== undefined && (typeof g.submittedAt !== "string" || !validLocalDateTime(g.submittedAt)))
          throw new Error("Invalid group submission time.");
        if (
          g.override !== undefined &&
          (typeof g.override !== "number" || !Number.isFinite(g.override) || g.override < 0 || g.override > 100)
        )
          throw new Error("Invalid group override.");
        for (const band of Object.values(g.marks)) if (!assessmentBand(band, a)) throw new Error("Invalid group rubric band.");
      }
    }
    if (a.weight === undefined) a.weight = upgraded.assignments.length === 1 ? 100 : 0;
    if (!Number.isFinite(a.weight) || a.weight < 0 || a.weight > 100) throw new Error("Invalid assessment weighting.");
    const cids = new Set();
    for (const c of a.criteria) {
      if (
        !c ||
        typeof c.id !== "string" ||
        cids.has(c.id) ||
        typeof c.title !== "string" ||
        !Number.isFinite(c.weight) ||
        c.weight < 0 ||
        c.weight > 100
      )
        throw new Error("Invalid criterion.");
      cids.add(c.id);
    }
    for (const [id, marks] of Object.entries(a.marks)) {
      if (!ids.has(id) || !marks || typeof marks !== "object" || Array.isArray(marks)) throw new Error("Invalid mark record.");
      for (const [cid, band] of Object.entries(marks)) if (!cids.has(cid) || !assessmentBand(band, a)) throw new Error("Invalid band selection.");
    }
  }
  for (const student of upgraded.students) {
    if (
      student.withdrawnFromAssessmentId !== undefined &&
      (typeof student.withdrawnFromAssessmentId !== "string" || !assignmentIds.has(student.withdrawnFromAssessmentId))
    ) {
      throw new Error("Invalid student withdrawal assessment.");
    }
  }
  for (const [sid, record] of Object.entries(upgraded.courseResolutions || {})) {
    if (!ids.has(sid) || !record || typeof record !== "object" || Array.isArray(record)) throw new Error("Invalid course resolution record.");
    if (record.outcome !== null && record.outcome !== undefined) {
      if (!record.outcome || !["FL","PS","CR","DN","HD","UF","SY"].includes(record.outcome.grade) || typeof record.outcome.basis !== "string") throw new Error("Invalid course outcome override.");
    }
    if (record.waived !== undefined) {
      if (!record.waived || typeof record.waived !== "object" || Array.isArray(record.waived)) throw new Error("Invalid hurdle resolution.");
      for (const [aid, waiver] of Object.entries(record.waived)) if (!assignmentIds.has(aid) || !waiver || typeof waiver.basis !== "string") throw new Error("Invalid hurdle waiver.");
    }
    if (record.history !== undefined && (!Array.isArray(record.history) || record.history.length > 10000 || record.history.some((entry) => !entry || typeof entry.action !== "string" || typeof entry.at !== "string"))) throw new Error("Invalid resolution history.");
  }
  hydrateGradingState(upgraded);
  if (!assignmentIds.has(upgraded.selectedAssignmentId)) upgraded.selectedAssignmentId = upgraded.assignments[0].id;
  if (!ids.has(upgraded.selectedStudentId)) upgraded.selectedStudentId = upgraded.students[0]?.id || null;
  return upgraded;
}
function downloadJSON(name, payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function cleanFilename(name) {
  return (
    String(name || "class")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 55) || "class"
  );
}
document.querySelector("#exportBtn").addEventListener("click", () => {
  downloadJSON(`marking-minion-${cleanFilename(state.className)}.json`, {
    format: "moodle-rubric-marker",
    version: 3,
    exportedAt: new Date().toISOString(),
    data: state,
  });
});
const importFile = document.querySelector("#importFile");
document.querySelector("#importBtn").addEventListener("click", () => {
  importFile.value = "";
  importFile.click();
});
importFile.addEventListener("change", async () => {
  const file = importFile.files?.[0];
  if (!file) return;
  try {
    if (file.size > 10 * 1024 * 1024) throw new Error("File exceeds the 10 MB import limit.");
    const imported = validateImportedState(JSON.parse(await file.text()));
    const students = imported.students.length;
    if (
      !confirm(
        `Import ${imported.assignments.length} assessment(s) and ${students} student record(s)? This will replace the current local workspace. Export your existing data first if you wish to keep it.`,
      )
    )
      return;
    state = imported;
    saveState();
    render();
  } catch (error) {
    alert(`Import failed: ${error.message}\n\nYour current workspace has not been changed.`);
  }
});

// Rows are the only rubric presentation.
document.querySelector("#markingCriteria").classList.add("layout-rows");

document.querySelector("#assessmentType").addEventListener("change", (event) => {
  const assessment = currentAssignment();
  const next = event.target.value;
  if (next === "individual" && (assessment.groups || []).some((g) => g.memberIds.length)) {
    if (
      !confirm(
        "Switch to individual assessment? Group links and shared group results will no longer apply. Student-specific rubric records are retained. Export the session first if you need the group results.",
      )
    ) {
      event.target.value = "group";
      return;
    }
    // Preserve shared results on all members before unlinking, including manual overrides.
    for (const group of assessment.groups)
      for (const id of group.memberIds) {
        detachSubmission(id, assessment, group);
        if ((group.individualIds || []).includes(id)) continue;
        assessment.marks[id] = { ...(group.marks || {}) };
        assessment.overrides ||= {};
        if (typeof group.override === "number") assessment.overrides[id] = group.override;
        else delete assessment.overrides[id];
      }
    assessment.groups = [];
  }
  assessment.type = next;
  saveState();
  render();
});
// Group membership is a view of existing assessment results, not a separate
// group-contribution calculation. Each member uses the same effective mark
// and grade as the roster (including individual exceptions and late penalties).
function renderGroupPanel(student, assessment) {
  const panel = document.querySelector("#groupPanel");
  panel.hidden = assessment.type !== "group";
  if (panel.hidden) return;
  const group = studentGroup(student, assessment);
  const members = group
    ? group.memberIds.map((id) => state.students.find((s) => s.id === id)).filter(Boolean)
    : [];
  document.querySelector("#groupStatus").textContent = group
    ? `${members.length} ${members.length === 1 ? "student" : "students"} linked · Shared rubric unless individually marked`
    : "Not linked";
  document.querySelector("#groupIndividual").disabled = !group || isWithdrawn(student, assessment);
  document.querySelector("#groupIndividual").checked = individuallyMarked(student, assessment);

  const options = state.students.filter((s) => s.id !== student.id && !studentGroup(s, assessment) && !isWithdrawn(s, assessment));
  document.querySelector("#groupCandidates").innerHTML = options
    .map((s) => `<option value="${escapeHtml(s.studentId || s.name)}" label="${escapeHtml(s.name)}"></option>`)
    .join("");
  document.querySelector("#groupSearch").disabled = isWithdrawn(student, assessment);
  document.querySelector("#groupAdd").disabled = isWithdrawn(student, assessment);

  const tableBody = document.querySelector("#groupMembers");
  tableBody.innerHTML = members.length
    ? members.map((member) => {
        const withdrawn = isWithdrawn(member, assessment);
        const complete = isComplete(member, assessment);
        const penalty = complete ? latePenaltyInfo(member, assessment) : null;
        const score = complete ? penalty.adjustedMark : null;
        const grade = complete ? (isCompetency(assessment) ? competencyResult(member, assessment).grade : gradeForMark(score)) : null;
        const individual = individuallyMarked(member, assessment) ? individualIndicator() : "";
        const scoreHtml = complete
          ? `${isCompetency(assessment) ? "" : `<span class="group-score-value">${markedValueHtml(score, hasOverride(member, assessment), penalty)}</span>`}<span class="status-label status-label--grade grade-${grade.toLowerCase()}">${grade}</span>`
          : `<span class="group-score-pending">${withdrawn ? "Withdrawn" : "— · In progress"}</span>`;
        const name = member.name || member.studentId || "Unnamed student";
        const canUnlink = !isWithdrawn(student, assessment) && !withdrawn;
        return `<tr class="${member.id === student.id ? "is-current" : ""}${withdrawn ? " is-withdrawn" : ""}">
          <td><span class="group-name-line"><button type="button" class="group-student-select" data-id="${escapeHtml(member.id)}" aria-label="Open ${escapeHtml(name)} for marking" ${member.id === student.id ? 'aria-current="true"' : ""}>${escapeHtml(name)}</button>${individual}</span></td>
          <td class="group-student-id">${escapeHtml(member.studentId || "—")}</td>
          <td><span class="group-score">${scoreHtml}</span></td>
          <td class="group-remove-cell"><button type="button" class="group-unlink" data-id="${escapeHtml(member.id)}" title="Remove ${escapeHtml(name)} from group" aria-label="Remove ${escapeHtml(name)} from group" ${canUnlink ? "" : "disabled"}>×</button></td>
        </tr>`;
      }).join("")
    : '<tr><td colspan="4" class="group-empty">No students linked. Search above to create a group.</td></tr>';

  tableBody.querySelectorAll(".group-student-select").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.dataset.id === state.selectedStudentId) return;
      state.selectedStudentId = button.dataset.id;
      saveState();
      renderStudents();
      renderMarking();
    });
  });
  tableBody.querySelectorAll(".group-unlink").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.disabled || !group || isWithdrawn(student, assessment)) return;
      const id = button.dataset.id;
      const wasIndividual = (group.individualIds || []).includes(id);
      // Preserve the departing member's group submission timestamp and marks.
      detachSubmission(id, assessment, group);
      group.memberIds = group.memberIds.filter((memberId) => memberId !== id);
      group.individualIds = (group.individualIds || []).filter((memberId) => memberId !== id);
      if (!wasIndividual) {
        assessment.marks[id] = { ...(group.marks || {}) };
        assessment.overrides ||= {};
        if (typeof group.override === "number") assessment.overrides[id] = group.override;
        else delete assessment.overrides[id];
      }
      if (!group.memberIds.length) assessment.groups = (assessment.groups || []).filter((entry) => entry !== group);
      saveState();
      renderStudents();
      renderMarking();
    });
  });
}
document.querySelector("#groupAdd").addEventListener("click", () => {
  const student = currentStudent(),
    assessment = currentAssignment();
  if (!student || assessment.type !== "group" || isWithdrawn(student, assessment)) return;
  const input = document.querySelector("#groupSearch");
  const query = searchNormalise(input.value);
  if (!query) {
    input.focus();
    return;
  }
  const choices = state.students.filter((s) => s.id !== student.id && !studentGroup(s, assessment) && !isWithdrawn(s, assessment));
  const exact = choices.filter((s) => searchNormalise(s.studentId) === query || searchNormalise(s.name) === query);
  const matches = exact.length ? exact : choices.filter((s) => studentMatchesQuery(s, input.value));
  if (matches.length !== 1) {
    alert(matches.length ? "More than one student matches. Enter a student ID to identify one student." : "No available student matches.");
    return;
  }
  let group = studentGroup(student, assessment);
  if (!group) {
    group = {
      id: uid(),
      memberIds: [student.id],
      individualIds: [],
      marks: { ...studentMarks(student, assessment) },
      submittedAt: assessment.submissions?.[student.id] || assessment.submissions?.[matches[0].id] || "",
    };
    const override = manualMark(student, assessment);
    if (override !== null) group.override = override;
    assessmentGroups(assessment).push(group);
  }
  group.memberIds.push(matches[0].id);
  input.value = "";
  saveState();
  renderStudents();
  renderMarking();
});
document.querySelector("#groupIndividual").addEventListener("change", (event) => {
  const student = currentStudent(),
    assessment = currentAssignment(),
    group = studentGroup(student, assessment);
  if (!student || !group || isWithdrawn(student, assessment)) return;
  group.individualIds ||= [];
  if (event.target.checked) {
    assessment.marks[student.id] = { ...(group.marks || {}) };
    assessment.overrides ||= {};
    if (typeof group.override === "number") assessment.overrides[student.id] = group.override;
    else delete assessment.overrides[student.id];
    group.individualIds.push(student.id);
  } else group.individualIds = group.individualIds.filter((id) => id !== student.id);
  saveState();
  renderStudents();
  renderMarking();
});
function renderAssessmentWeightStatus() {
  const input = document.querySelector("#assessmentWeight");
  if (document.activeElement !== input) input.value = currentAssignment().weight ?? 0;
  document.querySelector("#assessmentWeightTotal").textContent = framework() === "sy" ? "Not used" : `${formatMark(totalAssessmentWeight())} / 100%`;
  document.querySelector("#assessmentWeightTotal").classList.toggle("invalid", Math.abs(totalAssessmentWeight() - 100) > 0.000001);
}
document.querySelector("#assessmentWeight").addEventListener("input", (e) => {
  if (isCompetency(currentAssignment()) && !currentAssignment().competencyCredit || framework() === "sy") return;
  currentAssignment().weight = Math.max(0, Math.min(100, Number(e.target.value) || 0));
  saveState();
  renderAssessmentWeightStatus();
  renderStudents();
  renderMarking();
});
function renderPriorMarks(student) {
  const current = currentAssignment();
  const items = state.assignments
    .filter((a) => a.id !== current.id)
    .map((a) => {
      const withdrawn = isWithdrawn(student, a);
      const done = isComplete(student, a);
      const score = done ? finalAssessmentMark(student, a) : null;
      const outcome = done ? (isCompetency(a) ? competencyResult(student, a).grade : gradeForMark(score)) : null;
      return `<span class="prior-mark"><strong>${escapeHtml(a.name)}</strong> ${withdrawn ? "Withdrawn" : done ? (isCompetency(a) ? `<span class="status-label status-label--grade grade-${outcome.toLowerCase()}">${outcome}</span>` : `${markedValueHtml(score, hasOverride(student, a), latePenaltyInfo(student, a))} (${outcome})`) : "In progress"}${isCompetency(a) ? "" : ` <small> · ${formatMark(Number(a.weight) || 0)}%</small>`}</span>`;
    });
  const total = overallStudent(student);
  document.querySelector("#priorMarks").innerHTML = items.length
    ? `<div class="prior-title">Other assessments</div>${items.join("")}${
        total.ready
          ? `<div class="prior-total">Course mark <strong>${formatMark(total.mark)} / 100 · ${gradeForMark(total.mark)}</strong></div>`
          : total.withdrawn
            ? `<div class="prior-total">Class result <strong>Withdrawn</strong></div>`
            : ""
      }`
    : "";
}
function renderCourseOutcome(student) {
  const panel = document.getElementById("courseOutcomePanel");
  const record = resolutionRecord(student);
  const outcome = courseOutcome(student);
  panel.hidden = framework() === "numeric" && !state.assignments.some((a) => a.hurdle) && !(record.history || []).length;
  if (panel.hidden) return;
  const status = document.getElementById("courseOutcomeStatus");
  const missed = (outcome.unmet || []).map((h) => h.assessment.name || "Unnamed assessment");
  const waiting = outcome.hurdles.filter((h) => !h.ready && !h.waiver).map((h) => h.assessment.name || "Unnamed assessment");
  const waived = outcome.hurdles.filter((h) => h.waiver).map((h) => h.assessment.name || "Unnamed assessment");
  // Warning styling belongs to unresolved, actually unmet hurdles only,
  // including when a manual course outcome has subsequently been recorded.
  panel.classList.toggle("has-unmet-hurdle", missed.length > 0);
  status.textContent = outcome.withdrawn ? "Withdrawn" : outcome.issues?.length ? "Check course setup"
    : outcome.overrideReview || outcome.hurdles.some((h) => h.needsReview) ? "Previous decision needs review"
    : missed.length ? `Hurdle not met: ${missed.join(", ")}${outcome.override ? " (manual outcome)" : ""}`
    : waiting.length ? `Awaiting: ${waiting.join(", ")}`
    : waived.length ? `Hurdle waived: ${waived.join(", ")}`
    : outcome.override ? "Course outcome overridden" : outcome.calculated === "—" ? "In progress" : "Requirements met";
  status.classList.toggle("has-warning", !!(missed.length || outcome.overrideReview || outcome.issues?.length));
  const mark = outcome.mark === null ? "" : ` - ${formatMark(outcome.mark)} numerical course marks`;
  document.getElementById("courseCalculatedOutcome").textContent = `Calculated course result: ${outcome.calculated || "—"}${mark}`;
  document.getElementById("courseReportedOutcome").textContent = `Recorded outcome: ${outcome.grade || "—"}${outcome.override ? " (manual)" : ""}`;
  const context = document.getElementById("courseOutcomeContext");
  context.textContent = missed.length
    ? `The following required assessment${missed.length > 1 ? "s have" : " has"} an unmet hurdle: ${missed.join(", ")}. A numerical course mark or SY result on another task does not satisfy these requirements.`
    : waived.length ? `Original hurdle evidence is retained. An exception was recorded for ${waived.join(", ")}.`
    : waiting.length ? `Required assessment${waiting.length > 1 ? "s are" : " is"} still awaiting results: ${waiting.join(", ")}.`
    : outcome.issues?.length ? "Review the course setup to calculate an indicative outcome." : "";
  context.hidden = !context.textContent;
  context.classList.toggle("has-unmet-hurdle", missed.length > 0);
  const list = document.getElementById("courseHurdleList");
  list.innerHTML = outcome.hurdles.length ? outcome.hurdles.map((h) => {
    const result = h.ready ? (isCompetency(h.assessment) ? competencyResult(student, h.assessment).grade : formatMark(finalAssessmentMark(student, h.assessment))) : null;
    const label = h.waiver ? `Waived (original: ${result || "pending"})${h.needsReview ? " - review needed" : ""}` : !h.ready ? "Awaiting result" : h.actual ? "Met" : `Not met${result ? ` (${result})` : ""}`;
    const action = h.waiver ? "Restore" : h.ready && !h.actual ? "Waive" : "";
    const note = h.waiver?.note ? `<small>${escapeHtml(h.waiver.note)}</small>` : "";
    const unmetClass = h.ready && !h.actual && !h.waiver ? " is-unmet-hurdle" : "";
    return `<div class="course-hurdle-row${unmetClass}"><span><strong>${escapeHtml(h.assessment.name)}</strong><small>${escapeHtml(label)}</small>${note}</span>${action && !outcome.withdrawn ? `<button type="button" data-hurdle="${escapeHtml(h.assessment.id)}" title="${escapeHtml(action + " hurdle requirement")}">${action}</button>` : ""}</div>`;
  }).join("") : '<p class="section-note">No required hurdles configured.</p>';
  const selector = document.getElementById("courseOutcomeGrade");
  const allowed = COURSE_GRADES[framework()];
  selector.innerHTML = `<option value="">Select outcome</option>` + allowed.map((g) => `<option value="${g}">${g}</option>`).join("");
  if (record.outcome && allowed.includes(record.outcome.grade)) selector.value = record.outcome.grade;
  document.getElementById("courseOutcomeReset").disabled = !record.outcome || outcome.withdrawn;
  document.getElementById("courseOutcomeApply").disabled = !!outcome.withdrawn || !!outcome.issues?.length || outcome.calculated === "—";
  const history = document.getElementById("courseResolutionHistory");
  document.getElementById("courseHistoryDrawer").hidden = !(record.history || []).length;
  history.innerHTML = (record.history || []).length
    ? [...record.history].reverse().map((event) => `<div class="course-history-event"><strong>${escapeHtml(event.description || event.action)}</strong><small>${escapeHtml(new Date(event.at).toLocaleString("en-AU"))}${event.note ? ` · ${escapeHtml(event.note)}` : ""}</small></div>`).join("")
    : '<p class="section-note">No manual resolutions recorded.</p>';
  if (outcome.overrideReview || outcome.hurdles.some((h) => h.needsReview)) {
    document.getElementById("courseReportedOutcome").textContent += " · Review after marking changes";
  }
}
document.getElementById("courseHurdleList").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-hurdle]");
  const student = currentStudent();
  if (!button || !student || hasWithdrawn(student)) return;
  const assessment = state.assignments.find((a) => a.id === button.dataset.hurdle);
  if (!assessment?.hurdle) return;
  const old = resolutionRecord(student).waived?.[assessment.id];
  const note = document.getElementById("courseOutcomeNote").value.trim();
  const { record, entry } = appendResolutionEvent(student, old ? "restore-hurdle" : "waive-hurdle", {
    assessmentId: assessment.id,
    description: old ? `Hurdle override removed: ${assessment.name}; original evaluation restored.`
      : `Hurdle overridden: ${assessment.name}; original assessment result retained.`,
    note, evidence: assessmentEvidenceSnapshot(student, assessment),
    originalMet: isCompetency(assessment) ? competencyResult(student, assessment).met : finalAssessmentMark(student, assessment) >= Number(assessment.hurdleMinimum),
  });
  if (old) delete record.waived[assessment.id];
  else {
    record.waived[assessment.id] = { at: entry.at, note, basis: "" };
    record.waived[assessment.id].basis = basisSignature(student);
  }
  document.getElementById("courseOutcomeNote").value = "";
  saveState(); renderStudents(); renderMarking();
});
document.getElementById("courseOutcomeApply").addEventListener("click", () => {
  const student = currentStudent();
  if (!student || hasWithdrawn(student)) return;
  const value = document.getElementById("courseOutcomeGrade").value;
  if (!COURSE_GRADES[framework()].includes(value)) { alert("Choose a course outcome from the list."); return; }
  const outcome = courseOutcome(student);
  if (value === "UF" && (!outcome.unmet.length || outcome.mark === null || outcome.mark < 40 || outcome.mark > 100)) { alert("UF is reserved for an unmet essential hurdle in a hybrid course, with a numerical mark of 40–100. Select a different outcome or review the hurdle."); return; }
  const note = document.getElementById("courseOutcomeNote").value.trim();
  const previous = resolutionRecord(student).outcome?.grade || null;
  const { record, entry } = appendResolutionEvent(student, "outcome-override", {
    previous, grade: value, note,
    evidence: { calculated: outcome.calculated, numericalMark: outcome.mark,
      hurdles: outcome.hurdles.map((h) => ({ assessmentId: h.assessment.id, actuallyMet: h.actual, waived: !!h.waiver })),
      assessments: state.assignments.map((a) => assessmentEvidenceSnapshot(student, a)) },
    description: `Course outcome manually ${previous ? "changed" : "overridden"} from ${previous || courseOutcome(student).calculated} to ${value}. Original hurdle and assessment results retained.`,
  });
  record.outcome = { grade: value, at: entry.at, note, basis: basisSignature(student) };
  document.getElementById("courseOutcomeNote").value = "";
  saveState(); renderStudents(); renderMarking();
});
document.getElementById("courseOutcomeReset").addEventListener("click", () => {
  const student = currentStudent();
  if (!student || !resolutionRecord(student).outcome) return;
  const previous = resolutionRecord(student).outcome.grade;
  const { record } = appendResolutionEvent(student, "reset-outcome", {
    previous, description: `Course outcome override ${previous} removed; calculated outcome restored. Original marking record retained.`,
  });
  record.outcome = null;
  saveState(); renderStudents(); renderMarking();
});

function analyticsScope() {
  return document.querySelector("#analyticsScope").value;
}
function updateOverrideControls(student, assignment) {
  const active = hasOverride(student, assignment);
  document.getElementById("overrideControls").hidden = isWithdrawn(student, assignment);
  document.getElementById("editFinalMark").hidden = isCompetency(assignment) || active;
  document.getElementById("resetFinalMark").hidden = isCompetency(assignment) || !active;
  // Competency assessment rubrics do not accept numeric mark overrides.
  closeInlineMarkEditor();
  document.getElementById("overallResult").classList.toggle("is-overridden", active);
}
function closeInlineMarkEditor() {
  document.getElementById("manualMarkEditor").hidden = true;
  document.querySelector(".result-mark-line").classList.remove("is-editing");
  const button = document.getElementById("editFinalMark");
  button.textContent = "✎";
  button.title = "Edit pre-penalty assessment mark";
  button.setAttribute("aria-label", button.title);
}
function openInlineMarkEditor() {
  const student = currentStudent();
  if (!student || isWithdrawn(student) || isCompetency(currentAssignment())) return;
  const input = document.getElementById("manualMarkInput");
  input.value = isComplete(student) ? String(calculateStudent(student)) : "";
  input.setCustomValidity("");
  document.getElementById("manualMarkEditor").hidden = false;
  document.querySelector(".result-mark-line").classList.add("is-editing");
  const button = document.getElementById("editFinalMark");
  button.textContent = "✓";
  button.title = "Confirm pre-penalty assessment mark";
  button.setAttribute("aria-label", button.title);
  input.focus();
  input.select();
}
function saveInlineMarkEditor() {
  const input = document.getElementById("manualMarkInput");
  const text = input.value.trim(),
    value = Number(text);
  if (!text || !Number.isFinite(value) || value < 0 || value > 100) {
    input.setCustomValidity("Enter a mark from 0 to 100.");
    input.reportValidity();
    return false;
  }
  input.setCustomValidity("");
  const student = currentStudent(),
    assessment = currentAssignment();
  if (!student || !assessment || isWithdrawn(student, assessment) || isCompetency(assessment)) return false;
  const enteredMark = Math.round((value + Number.EPSILON) * 100) / 100;
  // An unchanged rubric result is not a manual override. Compare against the
  // saved criterion selections, independently of any existing override.
  const rubricMark =
    Math.round(
      assessment.criteria.reduce((sum, criterion) => {
        const band = bandByKey(studentMarks(student, assessment)[criterion.id]);
        return sum + (band ? (band.midpoint * (Number(criterion.weight) || 0)) / 100 : 0);
      }, 0) * 100,
    ) / 100;
  if (Math.abs(enteredMark - rubricMark) < 0.000001) {
    setEffectiveOverride(student, assessment, null);
  } else {
    setEffectiveOverride(student, assessment, enteredMark);
  }
  closeInlineMarkEditor();
  saveState();
  renderStudents();
  renderMarking();
  return true;
}
document.getElementById("editFinalMark").addEventListener("click", () => {
  if (document.getElementById("manualMarkEditor").hidden) openInlineMarkEditor();
  else saveInlineMarkEditor();
});
// Prevent the input's blur handler firing before the confirm button click.
// Otherwise saving on blur can re-render the button as Reset before click lands.
document.getElementById("editFinalMark").addEventListener("pointerdown", (event) => {
  if (!document.getElementById("manualMarkEditor").hidden) event.preventDefault();
});
document.getElementById("manualMarkEditor").addEventListener("submit", (event) => {
  event.preventDefault();
  saveInlineMarkEditor();
});
document.getElementById("manualMarkInput").addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    closeInlineMarkEditor();
    document.getElementById("editFinalMark").focus();
  }
});
document.getElementById("manualMarkInput").addEventListener("input", (event) => event.target.setCustomValidity(""));
document.getElementById("manualMarkInput").addEventListener("blur", (event) => {
  // Do not discard a typed value when the user clicks elsewhere.
  if (!document.getElementById("manualMarkEditor").hidden) saveInlineMarkEditor();
});
document.getElementById("resetFinalMark").addEventListener("click", () => {
  const student = currentStudent(),
    assessment = currentAssignment();
  if (!student || isWithdrawn(student, assessment)) return;
  setEffectiveOverride(student, assessment, null);
  saveState();
  renderStudents();
  renderMarking();
});

const PRINT_ADVISORY =
  '<p class="marking-advisory print-marking-advisory"><strong>Marking advisory:</strong> All marks and grades calculated by Marking Minion are indicative only. Tutors and course convenors should refer to Moodle as the authoritative source for final marking calculations and grades.</p>';

// Print a complete register for the active assessment, including incomplete students.
// No student records are omitted, and partial results are never presented as final grades.
// Submission timing produces an indicative, derived late penalty; original rubric marks remain unchanged.
function validLocalDateTime(value) {
  if (value === "") return true;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return false;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return false;
  const two = (n) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}` === value
  );
}
// Extension deadlines are personal even when group submission timestamps are shared.
// An empty extension deadline must NOT fall back to the original assessment due
// date; an unset approved deadline needs explicit attention before calculating lateness.
function hasExtension(student, assignment) {
  return !!student && !!assignment &&
    Object.prototype.hasOwnProperty.call(assignment.extensions || {}, student.id);
}
function effectiveDeadline(student, assignment) {
  return hasExtension(student, assignment) ? assignment.extensions[student.id] : (assignment?.deadline || "");
}
function extensionPrintDetail(student, assignment) {
  if (!hasExtension(student, assignment)) return "";
  const deadline = effectiveDeadline(student, assignment);
  const label = deadline && validLocalDateTime(deadline)
    ? new Date(deadline).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" })
    : "deadline pending";
  return `<small class="print-extension-detail">Extension · ${escapeHtml(label)}</small>`;
}
// Assessment-only register: keep all submission details below the student name
// rather than forcing long extension dates into narrow Grade/Hurdle columns.
// Class summaries deliberately continue using their existing per-assessment cells.
function assessmentPrintTimingUnderName(student, assessment) {
  const submitted = effectiveSubmission(student, assessment);
  const submittedHtml = submitted && validLocalDateTime(submitted)
    ? `<small class="print-student-submission">Submitted ${escapeHtml(new Date(submitted).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" }))}</small>`
    : "";
  const timing = latenessText(student, assessment);
  const timingHtml = timing !== "—"
    ? `<small class="print-late${timing.startsWith("Late ") ? " print-late-status" : ""}">${escapeHtml(timing)}${isCompetency(assessment) && timing.startsWith("Late ") ? " · no numerical penalty" : ""}</small>`
    : "";
  const extensionHtml = extensionPrintDetail(student, assessment);
  return submittedHtml || timingHtml || extensionHtml
    ? `<div class="print-student-timing">${submittedHtml}${timingHtml}${extensionHtml}</div>`
    : "";
}
// Shared group timing takes precedence over legacy per-student timestamps.
// For existing sessions without a group timestamp, prefer the first recorded
// member time in roster order, so each member displays the same result.
function effectiveSubmission(student, assignment) {
  const group = assignment.type === "group" ? studentGroup(student, assignment) : null;
  if (group) {
    if (Object.prototype.hasOwnProperty.call(group, "submittedAt")) return group.submittedAt || "";
    const member = group.memberIds.find((id) => assignment.submissions?.[id]);
    return member ? assignment.submissions[member] : "";
  }
  return assignment.submissions?.[student.id] || "";
}
function setSubmission(student, assignment, value) {
  const group = assignment.type === "group" ? studentGroup(student, assignment) : null;
  if (group) group.submittedAt = value;
  else {
    assignment.submissions ||= {};
    if (value) assignment.submissions[student.id] = value;
    else delete assignment.submissions[student.id];
  }
}
function detachSubmission(studentId, assignment, group) {
  // A departing member retains the submission time previously shared by the group.
  const value = Object.prototype.hasOwnProperty.call(group, "submittedAt")
    ? group.submittedAt
    : group.memberIds.map((id) => assignment.submissions?.[id]).find(Boolean) || "";
  assignment.submissions ||= {};
  if (value) assignment.submissions[studentId] = value;
  else delete assignment.submissions[studentId];
}
function latenessText(student, assignment) {
  const deadline = effectiveDeadline(student, assignment);
  if (hasExtension(student, assignment) && !deadline) return "Extension deadline required";
  const submitted = effectiveSubmission(student, assignment);
  if (!deadline || !submitted || !validLocalDateTime(deadline) || !validLocalDateTime(submitted)) return "—";
  const minutes = Math.max(0, Math.ceil((new Date(submitted) - new Date(deadline)) / 60000));
  if (!minutes) return "On time";
  if (minutes <= LATE_GRACE_MINUTES) return "On time (within grace period)";
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return `Late ${hours ? `${hours}h ` : ""}${remainder ? `${remainder}m` : hours ? "" : "0m"}`.trim();
}
function renderLateness(student, assignment) {
  document.getElementById("lateDeadline").value = validLocalDateTime(assignment.deadline || "") ? assignment.deadline || "" : "";
  const submitted = effectiveSubmission(student, assignment);
  const withdrawn = isWithdrawn(student, assignment);
  document.getElementById("lateSubmitted").value = validLocalDateTime(submitted) ? submitted : "";
  document.getElementById("lateSubmitted").disabled = withdrawn;
  const extended = hasExtension(student, assignment);
  document.getElementById("lateExtensionReceived").checked = extended;
  document.getElementById("lateExtensionReceived").disabled = withdrawn;
  // Swap the static assessment deadline with the selected student's approved
  // deadline input, without moving the surrounding labels or altering the
  // original assessment-wide date.
  document.getElementById("lateDeadlineDisplay").hidden = extended;
  document.getElementById("lateExtensionDeadline").hidden = !extended;
  document.getElementById("lateExtensionDeadline").value = extended ? effectiveDeadline(student, assignment) : "";
  document.getElementById("lateExtensionDeadline").disabled = withdrawn;
  const info = latePenaltyInfo(student, assignment);
  const timing = latenessText(student, assignment);
  const result = document.getElementById("lateResult");
  const hasMark = hasOverride(student, assignment) || assignment.criteria.some((c) => bandByKey(studentMarks(student, assignment)[c.id]));
  const complete = isComplete(student, assignment);
  result.textContent = info.applied
    ? hasMark
      ? `${timing} · −${info.deduction.toFixed(2)} marks (${Math.round(info.rate * 100)}%${complete ? "" : ", provisional"})`
      : `${timing} · ${Math.round(info.rate * 100)}% penalty (mark pending)`
    : timing;
  if (isCompetency(assignment) && timing.startsWith("Late ")) result.textContent = `${timing} · competency timing recorded (no numerical penalty)`;
  document.getElementById("lateHint").textContent = extended && !effectiveDeadline(student, assignment)
    ? "Enter the approved extension deadline to calculate lateness. The original assessment deadline is unchanged."
    : isCompetency(assignment)
      ? "Competency grading: lateness is recorded but no numeric deduction applies. Check Moodle and applicable assessment procedures."
      : "Indicative automatic late deduction, using the extension deadline where recorded. Verify against Moodle.";
  result.classList.toggle("has-penalty", info.applied);
  const detail = document.getElementById("latePenaltyDetail");
  detail.hidden = !info.applied || !hasMark;
  detail.textContent =
    info.applied && hasMark
      ? `${complete ? "Original" : "Provisional"} ${formatMark(info.originalMark)} → adjusted ${formatMark(info.adjustedMark)} / 100`
      : "";
}
for (const [field, shared] of [
  ["lateDeadline", true],
  ["lateSubmitted", false],
]) {
  document.getElementById(field).addEventListener("change", (event) => {
    const student = currentStudent(),
      assignment = currentAssignment();
    if (!assignment || (!shared && !student) || (!shared && isWithdrawn(student, assignment))) return;
    const value = event.target.value;
    if (!validLocalDateTime(value)) return;
    if (shared) assignment.deadline = value;
    else {
      setSubmission(student, assignment, value);
    }
    saveState();
    render();
  });
}
// Changing this checkbox never edits the assessment-wide deadline or a group's
// submission timestamp. Only the selected student's extension is affected.
document.getElementById("lateExtensionReceived").addEventListener("change", (event) => {
  const student = currentStudent(), assignment = currentAssignment();
  if (!student || !assignment || isWithdrawn(student, assignment)) return;
  assignment.extensions ||= {};
  if (event.target.checked) assignment.extensions[student.id] = "";
  else delete assignment.extensions[student.id];
  saveState();
  render();
  if (event.target.checked) document.getElementById("lateExtensionDeadline").focus();
});
document.getElementById("lateExtensionDeadline").addEventListener("change", (event) => {
  const student = currentStudent(), assignment = currentAssignment();
  if (!student || !assignment || isWithdrawn(student, assignment) || !hasExtension(student, assignment)) return;
  const value = event.target.value;
  if (!validLocalDateTime(value)) return;
  assignment.extensions[student.id] = value;
  saveState();
  render();
});
// Append the requested scope's chart at the end of the register, independently
// of the on-screen analytics selection. Incomplete students are excluded.
// Print each course/assessment stack as its own atomic figure, so the existing
// measured paginator can keep its heading, metrics, chart, and caption together.
function printableMarkDistribution(assessment, allAssessments) {
  const completed = state.students.filter((student) => (allAssessments ? overallStudent(student).ready : isComplete(student, assessment)));
  const marks = completed.map((student) => (allAssessments ? overallStudent(student).mark : finalAssessmentMark(student, assessment)));
  const activeCount = state.students.filter((student) =>
    allAssessments ? !hasWithdrawn(student) : !isWithdrawn(student, assessment),
  ).length;
  const title = allAssessments ? "Overall class grade distribution" : `${assessment.name || "Assessment"} — mark distribution`;
  const summary = marks.length ? statsOf(marks) : null;
  const description = summary
    ? `${marks.length} of ${activeCount} active students graded · Mean ${formatMark(summary.mean)} · Median ${formatMark(summary.median)} · SD ${formatMark(summary.sd)}`
    : `No complete ${allAssessments ? "overall results" : "assessment marks"} available to plot.`;
  const note =
    summary && summary.sd > 0
      ? "Bars show observed marks in 10-point intervals. The dark curve is a fitted normal reference, not a grading target."
      : "Bars show observed marks in 10-point intervals. A fitted normal curve requires variation in completed marks.";
  const distributionSvg = marks.length ? distributionChartSVG(marks, { showCurve: true }) : "";
  const stackedSvg = marks.length ? stackedGradeChartSVG(marks) : "";
  const missing = '<p class="print-chart-empty">No completed results to plot.</p>';
  const figures = [];
  if (printPrefs.chart !== "stacked") figures.push(`<figure class="print-chart-section"><figcaption><h2>${escapeHtml(title)}</h2><p>${escapeHtml(description)}</p></figcaption>${distributionSvg || missing}<p class="print-chart-caption">${note}</p></figure>`);
  if (["stacked", "both"].includes(printPrefs.chart)) {
    figures.push(`<figure class="print-chart-section print-stacked-grade-section"><figcaption><h2>${escapeHtml(allAssessments ? "Combined course grade proportions" : `${assessment.name || "Assessment"} — grade proportions`)}</h2><p>${escapeHtml(description)}</p></figcaption>${stackedSvg || missing}<p class="print-chart-caption">Segments show the share of completed numerical results in each FL–HD grade band. Incomplete and withdrawn records are excluded.</p></figure>`);
    if (allAssessments) {
      for (const item of state.assignments) {
        const active = state.students.filter((student) => !isWithdrawn(student, item));
        const completedForItem = active.filter((student) => isComplete(student, item));
        const title = escapeHtml(item.name || "Untitled assessment");
        if (isCompetency(item)) {
          const counts = stackedCompetencyCounts(item);
          const metrics = `${counts.complete} / ${counts.active} complete · SY ${counts.sy} · UF ${counts.uf} · In progress ${counts.pending}`;
          figures.push(`<figure class="print-chart-section print-stacked-grade-section print-stacked-competency-section"><figcaption><h2>${title} — competency proportions</h2><p>${escapeHtml(metrics)}</p></figcaption>${stackedCompetencyBar(item, true)}<p class="print-chart-caption">Competency outcomes are categorical, not numerical course marks.</p></figure>`);
        } else {
          const itemMarks = completedForItem.map((student) => finalAssessmentMark(student, item));
          const stats = itemMarks.length ? statsOf(itemMarks) : null;
          const metrics = stats
            ? `${itemMarks.length} / ${active.length} graded · Mean ${formatMark(stats.mean)} · Median ${formatMark(stats.median)} · SD ${formatMark(stats.sd)}`
            : `0 / ${active.length} graded`;
          figures.push(`<figure class="print-chart-section print-stacked-grade-section"><figcaption><h2>${title} — grade proportions</h2><p>${escapeHtml(metrics)}</p></figcaption>${itemMarks.length ? stackedGradeChartSVG(itemMarks) : missing}<p class="print-chart-caption">Assessment grades use their own FL–HD results before course weighting.</p></figure>`);
        }
      }
    }
  }
  return figures.join("");
}

// The same competency counts that drive on-screen analytics are rendered in print,
// not forced through the numerical (10-bin/normal-curve) distribution chart.
// SY/FL courses have no WAM mark; display their categorical combined outcome
// before the assessment-level competency figures in the overall print report.
function printableOverallCompetencyDistribution() {
  const students = state.students.filter((student) => !hasWithdrawn(student));
  const results = students.map((student) => courseOutcome(student));
  const sy = results.filter((result) => result.ready && result.grade === "SY").length;
  const unsatisfactory = results.filter((result) => result.ready && result.grade !== "SY").length;
  const pending = students.length - sy - unsatisfactory;
  const size = students.length;
  const segments = [["sy", sy], ["uf", unsatisfactory], ["pending", pending]]
    .filter(([, count]) => count > 0).map(([kind, count]) =>
      `<span class="print-competency-chart-${kind}" style="width:${(count / size * 100).toFixed(4)}%"></span>`).join("");
  const summary = `${sy} SY · ${unsatisfactory} not satisfactory / review · ${pending} in progress`;
  const bar = size ? `<div class="print-competency-chart" role="img" aria-label="${escapeHtml(summary)}">${segments}</div>`
    : '<p class="print-chart-empty">No active students to plot.</p>';
  return `<figure class="print-chart-section print-competency-chart-section"><figcaption><h2>Combined course outcome proportions</h2><p>${escapeHtml(summary)}</p></figcaption>${bar}<p class="print-chart-caption">SY/FL course outcomes are categorical and excluded from numerical WAM calculations.</p></figure>`;
}
function printableCompetencyDistribution(assessment) {
  const active = state.students.filter((student) => !isWithdrawn(student, assessment));
  const complete = active.filter((student) => isComplete(student, assessment));
  const sy = complete.filter((student) => competencyResult(student, assessment).grade === "SY").length;
  const uf = complete.length - sy;
  const pending = active.length - complete.length;
  const count = active.length;
  const pct = (value) => count ? ((value / count) * 100).toFixed(4) : "0";
  const title = `${assessment.name || "Assessment"} — competency outcomes`;
  const summary = `${sy} SY · ${uf} UF · ${pending} in progress · ${count} active students`;
  const segments = [["sy", sy, "SY"], ["uf", uf, "UF"], ["pending", pending, "In progress"]]
    .filter(([, n]) => n > 0)
    .map(([kind, n, label]) => `<span class="print-competency-chart-${kind}" style="width:${pct(n)}%" title="${label}: ${n}"></span>`).join("");
  const bars = count ? `<div class="print-competency-chart" role="img" aria-label="${escapeHtml(summary)}">${segments}</div>`
    : `<p class="print-chart-empty">No active students available to plot.</p>`;
  return `<figure class="print-chart-section print-competency-chart-section"><figcaption><h2>${escapeHtml(title)}</h2><p>${escapeHtml(summary)}</p></figcaption>${bars}<div class="print-competency-legend"><span><i class="print-competency-key-sy" aria-hidden="true"></i> SY ${sy}</span><span><i class="print-competency-key-uf" aria-hidden="true"></i> UF ${uf}</span><span><i class="print-competency-key-pending" aria-hidden="true"></i> In progress ${pending}</span></div><p class="print-chart-caption">Outcomes for complete competency rubrics; withdrawn students are excluded. This is a categorical distribution, not a numerical mark curve.</p></figure>`;
}

// Reports for mixed or competency frameworks are distinct from the numerical register.
// Numerical course totals never incorporate internal competency points.
function renderFrameworkPrint(scope) {
  const all = scope === "all";
  const assessments = state.assignments;
  const assessment = assessments.find((a) => a.id === scope) || currentAssignment();
  const el = document.getElementById("cohortPrint");
  const timestamp = new Date().toLocaleString("en-AU");
  const heading = `<div class="print-register-heading"><h1>${all ? "Class course outcome summary" : "Assessment marking register"}</h1><p>${escapeHtml(state.className || "Unnamed class")} · ${escapeHtml(state.classPeriod || "")} ${escapeHtml(String(state.classYear))} · ${state.students.length} students · Printed ${escapeHtml(timestamp)}</p><p>Course framework: ${framework() === "sy" ? "SY/FL competency with hurdles" : framework() === "hybrid" ? "Traditional grading with competency hurdles" : "Traditional grading with hurdles"}</p>${PRINT_ADVISORY}</div>`;
  const issues = frameworkIssues();
  const warning = issues.length ? `<p class="print-configuration-warning"><strong>Configuration not final:</strong> ${escapeHtml(issues.join(" "))}</p>` : "";
  const nameCells = (st, relevant, assessmentSpecific = false) => {
    const groups = relevant.filter((v) => v.type === "group" && studentGroup(st, v));
    const members = [...new Set(groups.flatMap((a) => studentGroup(st, a).memberIds.filter((id) => id !== st.id)
      .map((id) => state.students.find((v) => v.id === id)?.name || "")).filter(Boolean))];
    const badges = `${st.elp ? elpIndicator() : ""}${groups.some((a) => individuallyMarked(st, a)) ? individualIndicator() : ""}`;
    const timingUnderName = assessmentSpecific ? assessmentPrintTimingUnderName(st, relevant[0]) : "";
    return `<td class="print-name-cell"><span class="print-name-line">${escapeHtml(st.name || "Unnamed student")} ${badges}</span>${members.length ? `<small class="print-group-note">Grouped with ${escapeHtml(members.join(", "))}</small>` : ""}${timingUnderName}</td><td>${escapeHtml(st.studentId || "—")}</td>`;
  };
  const gradeLabel = (grade) => grade === "—" ? "—" : `<span class="${grade === "SY" ? "print-competency-sy" : grade === "UF" || grade === "US" || grade === "Hurdle not met" ? "print-competency-us" : ""}">${escapeHtml(grade)}</span>`;
  const assessmentCell = (st, a) => {
    if (isWithdrawn(st, a)) return '<td class="print-assessment-cell">Withdrawn</td>';
    if (!isComplete(st, a)) return '<td class="print-assessment-cell">In progress</td>';
    const timing = latenessText(st, a);
    const timeHtml = (timing !== "—" ? `<small class="print-late">${escapeHtml(timing)}${isCompetency(a) && timing.startsWith("Late ") ? " · no numeric penalty" : ""}</small>` : "") + extensionPrintDetail(st, a);
    if (isCompetency(a)) {
      const info = competencyResult(st, a);
      const award = framework() === "hybrid" && a.competencyCredit ? (info.met ? Number(a.weight) || 0 : 0) : null;
      return `<td class="print-assessment-cell"><strong>${gradeLabel(info.grade)}</strong>${award === null ? '<small>Not weighted</small>' : `<small>Weight ${formatMark(a.weight)}% · Awards ${formatMark(award)} to course total (SY required)</small>`}${timeHtml}</td>`;
    }
    const penalty = latePenaltyInfo(st, a);
    const weighted = formatMark(Math.round(penalty.adjustedMark * (Number(a.weight) || 0)) / 100);
    return `<td class="print-assessment-cell"><strong>${markedValueHtml(penalty.adjustedMark, hasOverride(st, a), penalty)}</strong><small>Weight ${formatMark(a.weight)}% · Contributes ${weighted} to course total</small>${penalty.applied ? `<small class="print-penalty-detail">${escapeHtml(penaltyDescription(penalty))}</small>` : ""}${timeHtml}</td>`;
  };
  const hurdleCell = (st) => {
    const outcome = courseOutcome(st);
    if (outcome.withdrawn) return "Withdrawn";
    if (!outcome.hurdles.length) return "None";
    return outcome.hurdles.map((h) => `${escapeHtml(h.assessment.name)}: ${h.waiver ? `Waived${h.needsReview ? " (review needed)" : ""}` : !h.ready ? "Pending" : h.actual ? "Met" : "Not met"}`).join("<small class=\"print-hurdle-break\"></small>");
  };
  const printHistory = (st, colspan) => {
    const record = resolutionRecord(st);
    const entries = record.history || [];
    const noteItems = assessments.flatMap((a) => a.notes?.[st.id]?.trim() ? [`${escapeHtml(a.name)}: ${escapeHtml(a.notes[st.id].trim())}`] : []);
    const latest = entries.length ? entries.at(-1) : null;
    const msg = latest ? `<strong>Latest resolution:</strong> ${escapeHtml(latest.description)} <small>${escapeHtml(new Date(latest.at).toLocaleString("en-AU"))}${latest.note ? " · " + escapeHtml(latest.note) : ""}</small>` : "";
    if (!msg && !noteItems.length) return "";
    return `<tr class="print-student-note-row"><td colspan="${colspan}"><div class="print-note-wrap">${msg}${noteItems.length ? `<div>${noteItems.join(" · ")}</div>` : ""}</div></td></tr>`;
  };
  let table="";
  if (all) {
    const rows = state.students.map((st) => {
      const result = courseOutcome(st);
      const mark = result.mark === null || result.issues?.length ? "—" : `${formatMark(result.mark)} / 100`;
      const grade = result.grade;
      return `<tr>${nameCells(st, assessments)}${assessments.map((a) => assessmentCell(st, a)).join("")}<td class="print-overall-cell"><strong>${mark}</strong></td><td class="print-grade-cell"><strong>${gradeLabel(grade)}</strong>${result.override ? '<small class="print-override-flag">OV · manual outcome</small>' : ""}${result.overrideReview ? '<small>Review after marking changes</small>' : ""}</td><td class="print-hurdle-cell">${hurdleCell(st)}</td></tr>${printHistory(st, assessments.length + 5)}`;
    }).join("");
    table = `<table class="print-register-table print-summary-table print-framework-table"><thead><tr><th class="print-name-heading">Name</th><th class="print-id-heading">ID</th>${assessments.map((a) => `<th>${escapeHtml(a.name)}<small>${isCompetency(a) ? (a.competencyCredit ? `Competency course credit · ${formatMark(a.weight)}%` : "Competency · no course weighting") : `${formatMark(a.weight)}% course weight`}${a.hurdle ? " · Hurdle" : ""}</small></th>`).join("")}<th>Numerical course mark</th><th>Reported outcome</th><th class="print-hurdle-heading">Hurdles</th></tr></thead><tbody>${rows}</tbody></table>`;
  } else {
    const rows = state.students.map((st) => {
      const withdrawn = isWithdrawn(st, assessment);
      const completed = !withdrawn && isComplete(st, assessment);
      const bands = assessment.criteria.map((crit) => {
        const band = assessmentBand(studentMarks(st, assessment)[crit.id], assessment);
        return `<td class="print-criterion-cell">${band ? `<strong>${escapeHtml(band.short)}</strong>${isCompetency(assessment) ? "" : `<small>${formatMark((band.midpoint * crit.weight) / 100)} marks</small>`}` : "—"}</td>`;
      }).join("");
      const outcome = !completed ? (withdrawn ? "Withdrawn" : "In progress") : (isCompetency(assessment) ? competencyResult(st, assessment).grade : gradeForMark(finalAssessmentMark(st, assessment)));
      const overall = !completed ? "—" : (isCompetency(assessment) ? "" : markedValueHtml(finalAssessmentMark(st, assessment), hasOverride(st, assessment), latePenaltyInfo(st, assessment)));
      const hurdle = hurdleResults(st).find((h) => h.assessment.id === assessment.id);
      const hlabel = hurdle ? (hurdle.waiver ? "Waived" : !hurdle.ready ? "Pending" : hurdle.actual ? "Met" : "Not met") : "Not a hurdle";
      return `<tr>${nameCells(st, [assessment], true)}${bands}${isCompetency(assessment) ? "" : `<td class="print-overall-cell">${overall}</td>`}<td class="print-grade-cell">${gradeLabel(outcome)}</td><td class="print-hurdle-cell">${hlabel}</td></tr>${printHistory(st, assessment.criteria.length + (isCompetency(assessment) ? 4 : 5))}`;
    }).join("");
    table = `<table class="print-register-table print-assessment-table print-framework-table"><thead><tr><th class="print-name-heading">Name</th><th class="print-id-heading">ID</th>${assessment.criteria.map((crit, i) => `<th>C${i+1}: ${escapeHtml(crit.title)}<small>${formatMark(crit.weight)}%</small></th>`).join("")}${isCompetency(assessment) ? "" : "<th>Mark /100</th>"}<th>Outcome</th><th class="print-hurdle-heading">Hurdle</th></tr></thead><tbody>${rows}</tbody></table>`;
  }
  const footnote = `<p class="print-footnote">Competency selections are shown as SY/UF and are not numerical course marks. In these rubrics UF denotes an unsatisfactory selection; an official UF course grade requires a separate course outcome decision. In hybrid courses, credit-bearing competency tasks award their configured course contribution for SY and zero otherwise. SY/FL course outcomes are non-numerical. Hurdle failures are flagged for review, not automatically assigned UF. Manual resolutions preserve original rubric evidence. Numerical late penalties apply to numerically graded assessments only. Numerical course totals are rounded to the nearest whole mark (0.5 rounds up); assessment marks and weighted contributions retain their precision. All results are indicative; verify against Moodle and approved course rules.</p>`;
  const numericReport = framework() !== "sy" && (all || !isCompetency(assessment));
  const chart = numericReport ? printableMarkDistribution(assessment, all) : "";
  // Combined stacked print charts now include each competency assessment in
  // assessment order. Do not duplicate those figures in the legacy footer.
  const competencyAssessments = all
    ? (["stacked", "both"].includes(printPrefs.chart) && numericReport ? [] : assessments.filter(isCompetency))
    : isCompetency(assessment) ? [assessment] : [];
  const competencyCharts = (all && framework() === "sy" ? printableOverallCompetencyDistribution() : "") +
    competencyAssessments.map((item) => printableCompetencyDistribution(item)).join("");
  const competencyCount = state.students.filter((st) => !hasWithdrawn(st)).map((st) => all ? courseOutcome(st).grade : competencyResult(st, assessment).grade);
  const syCount = competencyCount.filter((grade) => grade === "SY").length;
  const compNotMetCount = competencyCount.filter((v) => ["UF", "US", "FL", "Hurdle not met"].includes(v)).length;
  const compPendingCount = competencyCount.filter((v) => v === null || v === "—" || v === "In progress").length;
  const compFooter = numericReport || all ? "" : `<div class="print-competency-summary"><h2>Competency outcomes</h2><p>SY ${syCount} · UF or hurdle review ${compNotMetCount} · Pending ${compPendingCount}</p></div>`;
  el.innerHTML = `${heading}${warning}${indicatorKeyHtml(true)}${table}${footnote}${chart}${competencyCharts}${compFooter}`;
}

function renderBaseCohortPrint() {
  const scope = document.querySelector("#printScope").value;
  if (framework() !== "numeric" || state.assignments.some((a) => a.hurdle || isCompetency(a))) {
    renderFrameworkPrint(scope);
    return;
  }
  const all = scope === "all";
  const assessments = state.assignments;
  const assessment = assessments.find((a) => a.id === scope) || currentAssignment();
  const el = document.getElementById("cohortPrint");
  const heading = `<h1>${all ? "Class marking summary" : "Assessment marking register"}</h1><p>${escapeHtml(state.className || "Unnamed class")}${state.classPeriod ? ` · ${escapeHtml(state.classPeriod)}` : ""} · ${escapeHtml(String(state.classYear || new Date().getFullYear()))} · ${state.students.length} students · Printed ${new Date().toLocaleString("en-AU")}</p>${PRINT_ADVISORY}`;
  const printKey = indicatorKeyHtml(true);
  // IM and EP belong beside the name; OV belongs only beside an overridden mark.
  const studentCells = (st, printedAssessment = null, withdrawn = false) => {
    const memberships = printedAssessment ? [printedAssessment] : assessments.filter((a) => a.type === "group" && studentGroup(st, a));
    const otherNames = [];
    for (const a of memberships) {
      const g = studentGroup(st, a);
      if (!g) continue;
      for (const id of g.memberIds) {
        if (id === st.id) continue;
        const other = state.students.find((s) => s.id === id);
        if (other && !otherNames.includes(other.name || other.studentId)) otherNames.push(other.name || other.studentId);
      }
    }
    const individually = memberships.some((a) => !isWithdrawn(st, a) && individuallyMarked(st, a));
    const note = otherNames.length ? `<small class="print-group-note">Grouped with ${escapeHtml(otherNames.join(", "))}</small>` : "";
    const indicators = `${individually ? individualIndicator() : ""}${st.elp === true ? elpIndicator() : ""}`;
    const withdrawalNote = withdrawn ? '<small class="print-withdrawn-note">Student withdrew from course</small>' : "";
    const timingUnderName = printedAssessment ? assessmentPrintTimingUnderName(st, printedAssessment) : "";
    return `<td class="print-name-cell"><span class="print-name-line"><span class="print-name-text">${escapeHtml(st.name || "—")}</span>${indicators}</span>${withdrawalNote}${note}${timingUnderName}</td><td class="print-id-cell">${escapeHtml(st.studentId || "—")}</td>`;
  };
  // Keep the duration while replacing the word "Late" with the shared LT marker.
  const printTiming = (timing, student = null, assessment = null) => {
    const extension = student && assessment ? extensionPrintDetail(student, assessment) : "";
    if (!timing || timing === "—") return extension;
    if (!timing.startsWith("Late ")) return `<small class="print-late">${escapeHtml(timing)}</small>${extension}`;
    return `<small class="print-late">${indicator("late", "Late submission")} <span class="print-late-duration">${escapeHtml(timing.slice(5))}</span></small>${extension}`;
  };
  const gradeCell = (grade, late = "", student = null, assessment = null) =>
    `<td class="print-grade-cell"><span class="print-grade-main">${grade}</span>${printTiming(late, student, assessment)}</td>`;
  // Separate table rows keep long feedback out of the name cell and preserve alignment.
  const studentNoteRow = (st, relevantAssessments, columnCount) => {
    const notes = relevantAssessments.flatMap((a) => {
      const value = a.notes?.[st.id];
      return typeof value === "string" && value.trim() ? [{ name: a.name || "Assessment", value: value.trim() }] : [];
    });
    if (!notes.length) return "";
    const content = notes
      .map(
        (n) =>
          `<div class="print-note-entry">${relevantAssessments.length > 1 ? `<strong>${escapeHtml(n.name)}:</strong> ` : ""}<span>${escapeHtml(n.value)}</span></div>`,
      )
      .join("");
    return `<tr class="print-student-note-row"><td colspan="${columnCount}"><div class="print-note-wrap"><strong class="print-note-title">Notes for ${escapeHtml(st.name || st.studentId || "student")}</strong> ${content}</div></td></tr>`;
  };

  if (all) {
    // Each assessment cell shows its mark and contribution to the course
    // total. This weighting is independent of group marking.
    const rows = state.students
      .map((st) => {
        const assessmentCells = assessments
          .map((a) => {
            if (isWithdrawn(st, a)) {
              return '<td class="print-assessment-cell print-withdrawn-cell"><strong>—</strong><small class="print-withdrawn-note">Student withdrew from course</small></td>';
            }
            const ready = isComplete(st, a);
            const penalty = ready ? latePenaltyInfo(st, a) : null;
            const score = ready ? penalty.adjustedMark : null;
            const timing = latenessText(st, a);
            const mark = ready ? markedValueHtml(score, hasOverride(st, a), penalty) : "—";
            const weightedContribution = ready ? formatMark((score * a.weight) / 100) : null;
            const contributionText = `Weight ${formatMark(a.weight)}%${ready ? ` · Contributes ${weightedContribution} to course total` : ""}`;
            return `<td class="print-assessment-cell"><strong>${mark}</strong>${penalty?.applied ? `<small class="print-penalty-detail">${escapeHtml(penaltyDescription(penalty))}</small>` : ""}<small>${contributionText}</small>${printTiming(timing, st, a)}</td>`;
          })
          .join("");
        const result = overallStudent(st);
        const combinedPenalty = result.ready ? overallPenaltyInfo(st) : null;
        const overall = result.ready ? markedValueHtml(result.mark, false, combinedPenalty) : "—";
        const grade = result.withdrawn ? "Withdrawn" : result.ready ? gradeForMark(result.mark) : "—";
        return `<tr>${studentCells(st)}${assessmentCells}<td class="print-overall-cell"><strong>${overall}</strong>${combinedPenalty?.applied ? `<small class="print-penalty-detail">${escapeHtml(penaltyDescription(combinedPenalty))}</small>` : ""}</td>${gradeCell(grade)}</tr>${studentNoteRow(st, assessments, assessments.length + 4)}`;
      })
      .join("");
    el.innerHTML = `<div class="print-register-heading">${heading}<p>Assessment weights: ${formatMark(totalAssessmentWeight())}/100%</p></div>${printKey}<table class="print-register-table print-summary-table"><thead><tr><th class="print-name-heading">Name</th><th class="print-id-heading">ID</th>${assessments.map((a) => `<th>${escapeHtml(a.name)}<small>${formatMark(a.weight)}% of overall${a.type === "group" ? " · Group" : ""}</small></th>`).join("")}<th>Overall score</th><th>Grade</th></tr></thead><tbody>${rows}</tbody></table><p class="print-footnote">Each assessment cell shows the mark out of 100, its weighting, weighted contribution (where graded), and submission timing if recorded. Overall scores require all assessments to be graded and their weights to total 100%. Reported course totals are rounded to the nearest whole mark (0.5 rounds up); assessment marks and weighted contributions retain their precision. Withdrawn students retain earlier marks but have no overall result and are excluded from analytics. Group membership appears beneath names. For Equitable Learning Plan arrangements, refer to authorised university records. Late deductions are indicative: 5 percentage points of the maximum possible assessment mark per commenced 24-hour band after 30 minutes, up to 25% at 120 hours; more than 120 hours receives zero. Verify Moodle and any approved extensions. No hurdles are calculated.</p>${printableMarkDistribution(assessment, true)}`;
  } else {
    const criteria = assessment.criteria;
    const rows = state.students
      .map((st) => {
        if (isWithdrawn(st, assessment)) {
          const blanks = criteria.map(() => '<td class="print-withdrawn-cell">—</td>').join("");
          return `<tr class="print-withdrawn-row">${studentCells(st, assessment, true)}${blanks}<td class="print-withdrawn-cell">—</td>${gradeCell("Withdrawn")}</tr>${studentNoteRow(st, [assessment], criteria.length + 4)}`;
        }
        const ready = isComplete(st, assessment);
        const penalty = ready ? latePenaltyInfo(st, assessment) : null;
        const score = ready ? penalty.adjustedMark : null;
        const criterionCells = criteria
          .map((c) => {
            const band = bandByKey(studentMarks(st, assessment)[c.id]);
            if (!band) return '<td class="print-unmarked">—</td>';
            const name = band.key === "NONE" ? "0" : band.key === "PERFECT" ? "100" : band.key;
            return `<td class="print-criterion-cell"><strong>${name}</strong><small>${formatMark((band.midpoint * c.weight) / 100)} marks</small></td>`;
          })
          .join("");
        const mark = ready ? markedValueHtml(score, hasOverride(st, assessment), penalty) : "—";
        const grade = ready ? gradeForMark(score) : "—";
        return `<tr>${studentCells(st, assessment)}${criterionCells}<td class="print-overall-cell"><strong>${mark}</strong>${penalty?.applied ? `<small class="print-penalty-detail">${escapeHtml(penaltyDescription(penalty))}</small>` : ""}</td>${gradeCell(grade)}</tr>${studentNoteRow(st, [assessment], criteria.length + 4)}`;
      })
      .join("");
    el.innerHTML = `<div class="print-register-heading">${heading}<p>${escapeHtml(assessment.name)}${assessment.type === "group" ? " · Group assessment" : ""} · Assessment weighting ${formatMark(assessment.weight)}% of class total · ${state.students.filter((st) => isComplete(st, assessment)).length} graded</p></div>${printKey}<table class="print-register-table print-assessment-table"><thead><tr><th class="print-name-heading">Name</th><th class="print-id-heading">ID</th>${criteria.map((c, i) => `<th>C${i + 1}: ${escapeHtml(c.title)}<small>${formatMark(c.weight)}% of assessment</small></th>`).join("")}<th>Mark /100</th><th>Grade</th></tr></thead><tbody>${rows}</tbody></table><p class="print-footnote">Criteria show the selected Moodle band and its weighted mark. Manual overrides retain the original rubric selections for reference. Group membership appears beneath student names. For Equitable Learning Plan arrangements, refer to authorised university records. Late deductions are indicative: 5 percentage points of the maximum possible assessment mark per commenced 24-hour band after 30 minutes, up to 25% at 120 hours; more than 120 hours receives zero. Verify Moodle and any approved extensions. Withdrawn records are retained but excluded from assessment statistics. Midpoints: 0, FL 30, PS 60, CR 70, DN 80, HD 90, Perfect 100.</p>${printableMarkDistribution(assessment, false)}`;
  }
}
// The complete print transformation is invoked both from the button and from
// browser-initiated printing (Cmd/Ctrl+P). It never modifies assessment records.
let lastPrintPreparedAt = 0;
function renderCohortPrint() {
  renderBaseCohortPrint();
  applyPrintAnnotations(document.querySelector("#printScope").value);
  lastPrintPreparedAt = Date.now();
}
window.addEventListener("beforeprint", () => {
  // Print preview fires beforeprint a second time after a direct print click.
  // Rebuilding then would discard the already-measured page layout.
  if (Date.now() - lastPrintPreparedAt > 3000) renderCohortPrint();
});

// v8 navigation: keep one class roster across assignments.
function stepNavigation(kind, delta) {
  const list = kind === "assessment" ? state.assignments : visibleRosterStudents();
  const key = kind === "assessment" ? "selectedAssignmentId" : "selectedStudentId";
  if (!list.length) return;
  const index = list.findIndex((item) => item.id === state[key]);
  const next = index + delta;
  if (next < 0 || next >= list.length) return;
  state[key] = list[next].id;
  saveState();
  render();
}
function updateNavigation() {
  for (const [kind, list, key, label] of [
    ["Assessment", state.assignments, "selectedAssignmentId", "Assessment"],
    ["Student", visibleRosterStudents(), "selectedStudentId", "Student"],
  ]) {
    const index = list.findIndex((item) => item.id === state[key]);
    document.querySelector(`#prev${kind}`).disabled = index <= 0;
    document.querySelector(`#next${kind}`).disabled = index < 0 || index >= list.length - 1;
    document.querySelector(`#${kind.toLowerCase()}Position`).textContent =
      index < 0 ? `0 / ${list.length}` : `${index + 1} / ${list.length}`;
  }
}
for (const [id, kind, direction] of [
  ["prevAssessment", "assessment", -1],
  ["nextAssessment", "assessment", 1],
  ["prevStudent", "student", -1],
  ["nextStudent", "student", 1],
])
  document.getElementById(id).addEventListener("click", () => stepNavigation(kind, direction));
const v8Render = render;
render = function () {
  v8Render();
  updateNavigation();
};
const v8RenderStudents = renderStudents;
renderStudents = function () {
  v8RenderStudents();
  updateNavigation();
};
const v8RenderMarking = renderMarking;
renderMarking = function () {
  v8RenderMarking();
  updateNavigation();
};

// RFC 4180-style parser: quotes, escaped quotes, commas and embedded newlines.
function parseRosterCSV(text) {
  const rows = [];
  let row = [],
    value = "",
    quoted = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        value += '"';
        i++;
      } else if (char === '"') quoted = false;
      else value += char;
    } else if (char === '"' && !value) quoted = true;
    else if (char === ",") {
      row.push(value);
      value = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(value);
      value = "";
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
    } else value += char;
  }
  if (quoted) throw new Error("CSV has an unclosed quoted field.");
  row.push(value);
  if (row.some((cell) => cell.trim())) rows.push(row);
  if (!rows.length) throw new Error("The CSV is empty.");
  const normalise = (header) =>
    header
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  const headers = rows.shift().map(normalise);
  const first = headers.indexOf("firstname"),
    last = headers.indexOf("lastname");
  const username = headers.indexOf("username");
  const email = headers.indexOf("emailaddress"),
    group = headers.indexOf("groups");
  if (first === -1 || last === -1 || username === -1) throw new Error("Required Moodle columns: First name, Last name, Username.");
  const records = rows.map((fields, index) => {
    const name = [fields[first], fields[last]]
      .map((v) => (v || "").trim())
      .filter(Boolean)
      .join(" ");
    const studentId = (fields[username] || "").trim();
    if (!studentId) throw new Error(`Row ${index + 2} has no Username. Import cancelled.`);
    return {
      name,
      studentId,
      email: email === -1 ? "" : (fields[email] || "").trim(),
      group: group === -1 ? "" : (fields[group] || "").trim(),
    };
  });
  if (!records.length) throw new Error("There are no student rows in the CSV.");
  return records;
}
const rosterCsvFile = document.querySelector("#rosterCsvFile");
document.querySelector("#importRosterBtn").addEventListener("click", () => {
  rosterCsvFile.value = "";
  rosterCsvFile.click();
});
rosterCsvFile.addEventListener("change", async () => {
  const file = rosterCsvFile.files?.[0];
  if (!file) return;
  try {
    if (file.size > 5 * 1024 * 1024) throw new Error("CSV exceeds 5 MB.");
    const records = parseRosterCSV(await file.text());
    const known = new Set(state.students.map((s) => s.studentId.trim().toLowerCase()).filter(Boolean));
    const additions = [],
      seen = new Set();
    let skipped = 0;
    for (const record of records) {
      const id = record.studentId.toLowerCase();
      if (known.has(id) || seen.has(id)) {
        skipped++;
        continue;
      }
      seen.add(id);
      additions.push({ id: uid(), ...record, elp: false });
    }
    if (!additions.length) {
      document.querySelector("#rosterImportStatus").textContent = `No new students — ${skipped} existing or duplicate IDs skipped.`;
      return;
    }
    if (
      !confirm(
        `Add ${additions.length} student(s) to the class roster? ${skipped} duplicate/existing ID(s) will be skipped. Existing students and marks will not be changed.`,
      )
    )
      return;
    state.students.push(...additions);
    if (!state.selectedStudentId) state.selectedStudentId = additions[0].id;
    saveState();
    render();
    document.querySelector("#rosterImportStatus").textContent = `Added ${additions.length} students; skipped ${skipped} duplicate IDs.`;
  } catch (error) {
    alert(`Roster import failed: ${error.message}\n\nNo changes were made.`);
  }
});
updateNavigation();

// Assessment notes are student-specific, even when rubric marks are shared by a group.
// Note editor state is ephemeral: never export an unsaved draft.
function studentNoteKey(student, assessment) {
  return student && assessment ? `${assessment.id}:${student.id}` : "";
}
function renderStudentNote(student, assessment) {
  const toggle = document.getElementById("studentNoteToggle");
  const edit = document.getElementById("studentNoteEdit");
  const remove = document.getElementById("studentNoteRemove");
  const panel = document.getElementById("studentNotePanel");
  const form = document.getElementById("studentNoteForm");
  const read = document.getElementById("studentNoteRead");
  const key = studentNoteKey(student, assessment);
  if (key !== noteViewKey) {
    noteViewKey = key;
    noteViewMode = "closed";
  }
  toggle.hidden = !student;
  if (!student) {
    panel.hidden = true;
    edit.hidden = true;
    remove.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    return;
  }
  const note = assessment.notes?.[student.id] || "";
  const locked = isWithdrawn(student, assessment);
  const exists = !!note.trim();
  toggle.classList.toggle("has-note", exists);
  if (locked && noteViewMode === "edit") noteViewMode = exists ? "read" : "closed";
  if (noteViewMode === "read" && !exists) noteViewMode = locked ? "closed" : "edit";
  const open = noteViewMode !== "closed";
  toggle.disabled = locked && !exists;
  panel.hidden = !open;
  read.hidden = noteViewMode !== "read";
  form.hidden = noteViewMode !== "edit";
  toggle.classList.toggle("is-open", open);
  toggle.setAttribute("aria-expanded", String(open));
  const label = noteViewMode === "edit" ? "Editing Note" : noteViewMode === "read" ? "Note Open" : exists ? "View Note" : "Add Note";
  toggle.title = label;
  toggle.setAttribute("aria-label", label);
  document.getElementById("studentNoteToggleText").textContent = label;
  edit.hidden = !open || locked;
  edit.textContent = noteViewMode === "edit" ? "✓" : "✎";
  edit.title = noteViewMode === "edit" ? "Save Note" : "Edit Note";
  edit.setAttribute("aria-label", edit.title);
  remove.hidden = !open || !exists || locked;
  document.getElementById("studentNoteText").textContent = note;
}
function showStudentNote(mode) {
  const student = currentStudent();
  if (!student) return;
  const assessment = currentAssignment();
  if (isWithdrawn(student, assessment) && mode === "edit") return;
  const note = assessment.notes?.[student.id] || "";
  noteViewMode = mode;
  if (mode === "edit") document.getElementById("studentNoteInput").value = note;
  renderStudentNote(student, assessment);
  if (mode === "edit") document.getElementById("studentNoteInput").focus();
}
document.getElementById("studentNoteToggle").addEventListener("click", () => {
  const student = currentStudent();
  if (!student) return;
  if (noteViewMode !== "closed") return showStudentNote("closed");
  const exists = !!(currentAssignment().notes?.[student.id] || "").trim();
  showStudentNote(exists ? "read" : "edit");
});
document.getElementById("studentNoteEdit").addEventListener("click", () => {
  if (noteViewMode === "edit") document.getElementById("studentNoteForm").requestSubmit();
  else showStudentNote("edit");
});
document.getElementById("studentNoteInput").addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    const student = currentStudent();
    showStudentNote((currentAssignment().notes?.[student.id] || "").trim() ? "read" : "closed");
  }
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    document.getElementById("studentNoteForm").requestSubmit();
  }
});
document.getElementById("studentNoteForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const student = currentStudent();
  if (!student) return;
  const assessment = currentAssignment();
  if (isWithdrawn(student, assessment)) return;
  const value = document.getElementById("studentNoteInput").value.trim();
  if (value.length > 100000) {
    alert("Please keep assessment notes below 100,000 characters.");
    return;
  }
  assessment.notes ||= {};
  if (value) assessment.notes[student.id] = value;
  else delete assessment.notes[student.id];
  noteViewMode = value ? "read" : "closed";
  saveState();
  renderStudents();
  renderStudentNote(student, assessment);
});
document.getElementById("studentNoteRemove").addEventListener("click", () => {
  const student = currentStudent();
  if (!student || isWithdrawn(student)) return;
  if (!confirm("Remove this student’s note for the current assessment? This cannot be undone.")) return;
  const assessment = currentAssignment();
  if (assessment.notes) delete assessment.notes[student.id];
  noteViewMode = "closed";
  saveState();
  renderStudents();
  renderStudentNote(student, assessment);
});

// Clipboard-only Markdown companion for Obsidian (no student identifiers or file access).
// Criterion order and band labels come from the active assessment and existing marks.
const COPY_GRADE_EMOJI = Object.freeze({
  NONE: "🔴",
  FL: "🔴",
  PS: "🟡",
  CR: "🟢",
  DN: "🔵",
  HD: "🟣",
  PERFECT: "🟣",
  SY: "🟢",
  US: "🔴",
});
function resetCopyFeedback() {
  copyFeedbackToken++;
  if (copyFeedbackTimer) clearTimeout(copyFeedbackTimer);
  copyFeedbackTimer = null;
  copyRubricGradesButton.classList.remove("is-copied");
  copyRubricGradesButton.querySelector(".copy-grades-symbol").hidden = false;
  copyRubricGradesButton.querySelector(".copy-grades-check").hidden = true;
  copyRubricGradesButton.title = "Copy rubric grades and final assessment mark";
  copyRubricGradesButton.setAttribute("aria-label", copyRubricGradesButton.title);
  copyRubricGradesStatus.classList.remove("is-visible", "is-error");
  copyRubricGradesStatus.textContent = "";
}
function updateCopyGradesAvailability(student, assessment) {
  resetCopyFeedback();
  copyRubricGradesButton.disabled = !student || !assessment?.criteria?.length || isWithdrawn(student, assessment);
}

function formatCopiedRubricGrades(student, assessment) {
  const selections = studentMarks(student, assessment);
  const grades = assessment.criteria.map((criterion, index) => {
    const band = assessmentBand(selections[criterion.id], assessment);
    const grade = band ? `${COPY_GRADE_EMOJI[band.key]} ${band.short}` : "⚪ Not marked";
    return `C${index + 1}: ${grade}`;
  });
  const selected = assessment.criteria.some((criterion) => assessmentBand(selections[criterion.id], assessment));
  const complete = isComplete(student, assessment);
  // The existing calculation already respects manual overrides and group marking.
  // Incomplete rubrics retain their provisional numeric result but are explicitly labelled.
  const penalty = latePenaltyInfo(student, assessment);
  const mark = complete || selected ? penalty.adjustedMark.toFixed(2) : "—";
  const penaltyNote = penalty.applied ? `; ${Math.round(penalty.rate * 100)}% late penalty applied` : "";
  if (isCompetency(assessment)) return `${grades.join(" · ")} [Outcome: ${complete ? competencyResult(student, assessment).grade : "In progress"}]`;
  return `${grades.join(" · ")} [Marks: ${mark}${complete ? "" : " (in progress)"}${penaltyNote}]`;
}

async function writeGradesClipboard(value) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch (error) {
      // file:// and restricted contexts may reject the modern Clipboard API.
    }
  }
  const field = document.createElement("textarea");
  field.value = value;
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
  document.body.appendChild(field);
  const priorFocus = document.activeElement;
  field.focus();
  field.select();
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } finally {
    field.remove();
    if (priorFocus?.focus) priorFocus.focus();
  }
  if (!copied) throw new Error("Clipboard permission unavailable");
}

copyRubricGradesButton.addEventListener("click", async () => {
  const student = currentStudent();
  const assessment = currentAssignment();
  if (!student || !assessment?.criteria?.length || isWithdrawn(student, assessment)) return;
  const markdown = formatCopiedRubricGrades(student, assessment);
  resetCopyFeedback();
  const token = copyFeedbackToken;
  copyRubricGradesButton.disabled = true;
  try {
    await writeGradesClipboard(markdown);
    if (token !== copyFeedbackToken) return;
    copyRubricGradesButton.classList.add("is-copied");
    copyRubricGradesButton.querySelector(".copy-grades-symbol").hidden = true;
    copyRubricGradesButton.querySelector(".copy-grades-check").hidden = false;
    copyRubricGradesButton.title = "Grades copied";
    copyRubricGradesButton.setAttribute("aria-label", "Grades copied");
    copyRubricGradesStatus.textContent = "Grades copied";
  } catch (error) {
    if (token !== copyFeedbackToken) return;
    copyRubricGradesStatus.textContent = "Copy failed — check clipboard permissions";
    copyRubricGradesStatus.classList.add("is-error");
  } finally {
    if (token === copyFeedbackToken) {
      copyRubricGradesStatus.classList.add("is-visible");
      copyRubricGradesButton.disabled = false;
      copyFeedbackTimer = setTimeout(() => {
        if (token !== copyFeedbackToken) return;
        copyRubricGradesStatus.classList.remove("is-visible");
        copyRubricGradesButton.classList.remove("is-copied");
        copyRubricGradesButton.querySelector(".copy-grades-symbol").hidden = false;
        copyRubricGradesButton.querySelector(".copy-grades-check").hidden = true;
        copyRubricGradesButton.title = "Copy rubric grades and final assessment mark";
        copyRubricGradesButton.setAttribute("aria-label", copyRubricGradesButton.title);
        copyFeedbackTimer = setTimeout(() => {
          if (token === copyFeedbackToken) {
            copyRubricGradesStatus.textContent = "";
            copyRubricGradesStatus.classList.remove("is-error");
          }
        }, 260);
      }, 2000);
    }
  }
});


// v1.9.5 — Print annotations. This module operates only on the generated report.
// Persistent rubric, note and resolution data are never edited or migrated.
const PRINT_OPTIONS_KEY = "markingMinion.printPreferences.v1";
const PRINT_PAGE_HEIGHT_MM = 182; // A4 landscape, 12 mm margins; 4 mm safety allowance.
const PRINT_PAGE_WIDTH_MM = 273;
const printPrefs = { notes: false, history: false, placement: "page", chart: "distribution" };
function savePrintPrefs() {
  try { localStorage.setItem(PRINT_OPTIONS_KEY, JSON.stringify(printPrefs)); } catch (_) { /* optional */ }
}
function loadPrintPrefs() {
  try {
    const loaded = JSON.parse(localStorage.getItem(PRINT_OPTIONS_KEY) || "null");
    if (loaded && typeof loaded === "object") {
      printPrefs.notes = loaded.notes === true;
      printPrefs.history = loaded.history === true;
      printPrefs.placement = loaded.placement === "end" ? "end" : "page";
      printPrefs.chart = ["distribution", "stacked", "both"].includes(loaded.chart) ? loaded.chart : "distribution";
    }
  } catch (_) { /* keep conservative defaults */ }
  document.getElementById("printIncludeNotes").checked = printPrefs.notes;
  document.getElementById("printIncludeHistory").checked = printPrefs.history;
  document.getElementById("printAnnotationMode").value = printPrefs.placement;
  document.getElementById("printChartStyle").value = printPrefs.chart;
  updatePrintOptionsHint();
}
function updatePrintOptionsHint(message = "") {
  const hasExtras = printPrefs.notes || printPrefs.history;
  document.querySelector(".print-option-placement").hidden = !hasExtras;
  const label = document.getElementById("printOptionsStatus");
  label.textContent = message || (hasExtras
    ? "Only selected annotations are included. Marking data stays unchanged."
    : "Notes and history are excluded by default.");
}
for (const [id, key, prop] of [
  ["printIncludeNotes", "notes", "checked"],
  ["printIncludeHistory", "history", "checked"],
  ["printAnnotationMode", "placement", "value"],
  ["printChartStyle", "chart", "value"],
]) {
  document.getElementById(id).addEventListener("change", (event) => {
    printPrefs[key] = event.target[prop];
    savePrintPrefs();
    updatePrintOptionsHint();
  });
}
loadPrintPrefs();
document.addEventListener("click", (event) => {
  const details = document.getElementById("printOptions");
  if (details.open && !details.contains(event.target)) details.open = false;
});
document.getElementById("printOptions").addEventListener("keydown", (event) => {
  if (event.key === "Escape") { event.currentTarget.open = false; event.currentTarget.querySelector("summary").focus(); }
});

// A student receives one numbered N reference for notes and one H reference
// for their resolution history. Within either reference every event is retained.
function printAnnotationRecords(scope) {
  const all = scope === "all";
  const assessments = all ? state.assignments : state.assignments.filter((a) => a.id === scope);
  let noteNo = 0, historyNo = 0;
  return state.students.map((student) => {
    const notes = printPrefs.notes ? assessments.flatMap((a) => {
      const value = a.notes?.[student.id];
      return typeof value === "string" && value.trim()
        ? [{ assessment: a.name || "Assessment", value: value.trim() }]
        : [];
    }) : [];
    const history = printPrefs.history ? (resolutionRecord(student).history || [])
      .filter((event) => all || event.assessmentId === scope)
      .map((event) => ({
        date: event.at ? new Date(event.at).toLocaleString("en-AU") : "Date not recorded",
        description: event.description || event.action || "Manual resolution",
        note: typeof event.note === "string" ? event.note.trim() : "",
      })) : [];
    const refs = [];
    if (notes.length) refs.push(`N${++noteNo}`);
    if (history.length) refs.push(`H${++historyNo}`);
    return { student, notes, history, refs };
  });
}
function annotationHtml(record) {
  if (!record.refs.length) return "";
  const name = escapeHtml(record.student.name || record.student.studentId || "Unnamed student");
  const notesRef = record.refs.find((ref) => ref[0] === "N");
  const historyRef = record.refs.find((ref) => ref[0] === "H");
  let html = "";
  if (notesRef) {
    html += `<div class="print-annotation-item"><span class="print-annotation-code">${notesRef}</span><div class="print-annotation-detail"><strong>${name} · Assessment notes</strong>${record.notes.map((n) =>
      `<p><strong>${escapeHtml(n.assessment)}:</strong> ${escapeHtml(n.value)}</p>`).join("")}</div></div>`;
  }
  if (historyRef) {
    html += `<div class="print-annotation-item"><span class="print-annotation-code">${historyRef}</span><div class="print-annotation-detail"><strong>${name} · Resolution history</strong>${record.history.map((h) =>
      `<p><span class="print-annotation-time">${escapeHtml(h.date)}</span> · ${escapeHtml(h.description)}${h.note ? ` <em>Note: ${escapeHtml(h.note)}</em>` : ""}</p>`).join("")}</div></div>`;
  }
  return html;
}
function annotationBlockHtml(records) {
  const entries = records.map(annotationHtml).filter(Boolean).join("");
  return entries ? `<aside class="print-page-annotations" aria-label="Referenced notes and resolution history"><h2>Notes and resolutions</h2><div class="print-annotation-entries">${entries}</div></aside>` : "";
}
function printEndnotesHtml(records, reason = "") {
  const content = annotationBlockHtml(records);
  if (!content) return "";
  return `<section class="print-endnotes-section" aria-label="Notes and resolution endnotes"><h2>Referenced notes and resolutions</h2>${reason ? `<p class="print-annotation-continuation">${escapeHtml(reason)}</p>` : ""}${content}</section>`;
}
// Print pages are assembled as complete, measurable units. Besides the table and
// student footnotes, the closing advisory and each complete chart figure are
// independent segments. A figure includes its heading, legend and closing note;
// none of those pieces may be separated during pagination.
function printAnnotationMeasure(headHtml, table) {
  const stage = document.createElement("div");
  stage.className = "print-measure-stage";
  stage.setAttribute("aria-hidden", "true");
  document.body.appendChild(stage);
  const renderHeight = (content) => {
    stage.innerHTML = `<div class="print-measure-content">${content}</div>`;
    return stage.firstElementChild?.getBoundingClientRect().height || 0;
  };
  const sheetHead = renderHeight(headHtml);
  const continueHead = renderHeight(`<div class="print-page-continuation"><strong>${escapeHtml(state.className || "Class marking register")}</strong><span>Marking register · continued</span></div>`);
  const heightProbe = document.createElement("div");
  heightProbe.style.height = `${PRINT_PAGE_HEIGHT_MM}mm`;
  stage.appendChild(heightProbe);
  const maxHeight = heightProbe.getBoundingClientRect().height || PRINT_PAGE_HEIGHT_MM * 3.78;
  const annotationCache = new Map();
  const tailCache = new Map();
  return {
    maxHeight,
    headerHeight: (pageIndex) => pageIndex === 0 ? sheetHead : continueHead,
    tableHeight: (pageRows) => pageRows.length ? renderHeight(`<table class="${table.className}"><thead>${table.tHead.innerHTML}</thead><tbody>${pageRows.map((row) => row.outerHTML).join("")}</tbody></table>`) : 0,
    annotationHeight: (pageRecords) => {
      if (!pageRecords.length) return 0;
      const key = pageRecords.map((record) => record.student.id).join("|");
      if (!annotationCache.has(key)) annotationCache.set(key, renderHeight(annotationBlockHtml(pageRecords)));
      return annotationCache.get(key);
    },
    tailHeight: (segments) => {
      if (!segments.length) return 0;
      const key = segments.join("\n");
      if (!tailCache.has(key)) tailCache.set(key, renderHeight(`<div class="print-sheet-tail">${key}</div>`));
      return tailCache.get(key);
    },
    close: () => stage.remove(),
  };
}

function paginatePrintAnnotations(headHtml, table, rows, annotationRecords, tailSegments = []) {
  const measure = printAnnotationMeasure(headHtml, table);
  try {
    // Keep conservative room for Edge's differences between DOM measurement
    // and A4-landscape printing. Only add a whole chart when it fits the page.
    const budget = measure.maxHeight * 0.90;
    const graphOnlyBudget = measure.maxHeight * 0.96;
    const pageFooterAndGaps = 24;
    const estimatedTable = 44;
    const heightFor = (pageIndex, pageRows, pageAnnotations, tail = []) =>
      (measure.headerHeight(pageIndex) || (pageIndex === 0 ? 110 : 34)) +
      (pageRows.length ? (measure.tableHeight(pageRows) || (estimatedTable + 39 * pageRows.length)) : 0) +
      (measure.annotationHeight(pageAnnotations) || (pageAnnotations.length ? 36 * pageAnnotations.length : 0)) +
      (tail.length ? (measure.tailHeight?.(tail) || 0) : 0) + pageFooterAndGaps;
    const pages = [];
    let current = { rows: [], annotations: [], tail: [] };
    for (let i = 0; i < rows.length; i++) {
      const candidateRows = current.rows.concat(rows[i]);
      const candidateNotes = annotationRecords[i].refs.length
        ? current.annotations.concat(annotationRecords[i]) : current.annotations;
      if (current.rows.length && heightFor(pages.length, candidateRows, candidateNotes) > budget) {
        pages.push(current);
        current = { rows: [], annotations: [], tail: [] };
      }
      const nextRows = current.rows.concat(rows[i]);
      const nextNotes = annotationRecords[i].refs.length
        ? current.annotations.concat(annotationRecords[i]) : current.annotations;
      if (heightFor(pages.length, nextRows, nextNotes) > budget) return null;
      current.rows = nextRows;
      current.annotations = nextNotes;
    }
    if (current.rows.length) pages.push(current);
    if (!pages.length) pages.push(current);

    // Fill the actual remaining space on the last register page before making
    // any additional pages. The advisory is one segment; each graph is another.
    // Never split a graph from its caption or from its concluding explanation.
    for (const segment of tailSegments) {
      let page = pages[pages.length - 1];
      const pageIndex = pages.length - 1;
      if (heightFor(pageIndex, page.rows, page.annotations, page.tail.concat(segment)) > budget) {
        page = { rows: [], annotations: [], tail: [] };
        // A chart-only page has no dense table/footnotes: allow a smaller
        // safety margin rather than falling back on an otherwise valid figure.
        if (heightFor(pages.length, [], [], [segment]) > graphOnlyBudget) return null;
        pages.push(page);
      }
      page.tail.push(segment);
    }
    const headingTitle = state.className || "Class marking register";
    return pages.map((page, i) => {
      const pageHeading = i === 0 ? headHtml : `<div class="print-page-continuation"><strong>${escapeHtml(headingTitle)}</strong><span>Marking register · continued · Page ${i + 1}</span></div>`;
      const body = page.rows.length ? `<table class="${table.className}"><thead>${table.tHead.innerHTML}</thead><tbody>${page.rows.map((row) => row.outerHTML).join("")}</tbody></table>` : "";
      return `<section class="print-sheet${i === pages.length - 1 ? " print-sheet--last" : ""}${page.rows.length ? "" : " print-sheet--supplement"}" aria-label="Marking register page ${i + 1}"><div class="print-sheet-header">${pageHeading}</div>` +
        body + (page.tail.length ? `<div class="print-sheet-tail">${page.tail.join("")}</div>` : "") +
        `${annotationBlockHtml(page.annotations)}<div class="print-sheet-number">Page ${i + 1} of ${pages.length}</div></section>`;
    }).join("");
  } finally {
    measure.close();
  }
}

// Put reference superscripts beside the actual name, before ELP/group badges.
// Competency-framework rows use a text node; standard rows have a name span.
function appendPrintNameReference(row, refs) {
  if (!refs.length) return;
  const line = row.querySelector(".print-name-line");
  if (!line) return;
  let name = line.querySelector(".print-name-text");
  if (!name) {
    const text = Array.from(line.childNodes).find((node) => node.nodeType === 3 && node.textContent.trim());
    if (!text) return;
    name = document.createElement("span");
    name.className = "print-name-text";
    line.replaceChild(name, text);
    name.appendChild(text);
  }
  const sup = document.createElement("sup");
  sup.className = "print-annotation-ref";
  sup.textContent = refs.join(", ");
  name.appendChild(sup);
}
function applyPrintAnnotations(scope) {
  const host = document.getElementById("cohortPrint");
  const table = host.querySelector(".print-register-table");
  if (!table?.tBodies?.length) return;
  // Remove all original inline detail rows even if neither option is checked.
  table.querySelectorAll("tr.print-student-note-row").forEach((row) => row.remove());
  const rows = Array.from(table.tBodies[0].rows);
  // Always paginate the register and charts in same-page mode, even when
  // annotations are disabled. This lets the closing advisory and each whole
  // graph occupy unused space rather than inheriting browser-only page breaks.
  const records = printAnnotationRecords(scope);
  const hasAnnotations = records.some((record) => record.refs.length);
  for (let i = 0; i < rows.length; i++) {
    const record = records[i];
    if (!record?.refs.length) continue;
    appendPrintNameReference(rows[i], record.refs);
  }
  const nodes = Array.from(host.children);
  const index = nodes.indexOf(table);
  if (index < 0) return;
  const before = nodes.slice(0, index).map((v) => v.outerHTML).join("");
  const tailSegments = nodes.slice(index + 1).map((v) => v.outerHTML);
  const placement = printPrefs.placement;
  if (placement === "end" && hasAnnotations) {
    // Natural flow lets endnotes use space remaining beneath the register.
    table.insertAdjacentHTML("afterend", printEndnotesHtml(records));
    return;
  }
  const paged = paginatePrintAnnotations(before, table, rows, records, tailSegments);
  if (!paged) {
    // A difficult page (including an unusually large graph) keeps native
    // browser flow instead of forcing overflowing fixed-size print sheets.
    if (hasAnnotations) {
      table.insertAdjacentHTML("afterend", printEndnotesHtml(records, "Footnotes are collected here because the selected content cannot safely fit alongside its register page."));
      updatePrintOptionsHint("Content exceeded a safe print page; endnotes and natural pagination used for this print.");
    }
    return;
  }
  host.innerHTML = paged;
  if (hasAnnotations) updatePrintOptionsHint(`${records.filter((r) => r.refs.length).length} student annotations assigned to printed register pages. Check Edge print preview before saving.`);
}
