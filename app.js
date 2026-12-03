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
  };
}

function defaultState() {
  const assignment = createAssignment();
  return {
    className: "",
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
  if (hasOverride(student, assignment)) return true;
  return (
    assignment.criteria.length > 0 &&
    Math.abs(totalWeight(assignment) - 100) < 0.000001 &&
    assignment.criteria.every((c) => bandByKey(studentMarks(student, assignment)[c.id]))
  );
}
function overallStudent(student) {
  if (hasWithdrawn(student)) return { ready: false, mark: null, withdrawn: true };
  const ready = state.assignments.length && state.assignments.every((a) => isComplete(student, a));
  const total = state.assignments.reduce((n, a) => n + ((Number(a.weight) || 0) * finalAssessmentMark(student, a)) / 100, 0);
  return { ready: !!ready && Math.abs(totalAssessmentWeight() - 100) < 0.000001, mark: Math.round(total * 100) / 100 };
}
function totalAssessmentWeight() {
  return state.assignments.reduce((n, a) => n + (Number(a.weight) || 0), 0);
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
  const manual = manualMark(student, assignment);
  if (manual !== null) return manual;
  const total = assignment.criteria.reduce((sum, criterion) => {
    const key = studentMarks(student, assignment)[criterion.id];
    const band = bandByKey(key);
    if (!band) return sum;
    return sum + (band.midpoint * (Number(criterion.weight) || 0)) / 100;
  }, 0);

  return Math.round((total + Number.EPSILON) * 100) / 100;
}

// The supplied late-submission schedule deducts 5% of the awarded mark per
// 24-hour band after a 30-minute grace period. Over 120 hours deducts 100%.
// Penalties are derived, never stored or applied to rubric selections/overrides.
const LATE_GRACE_MINUTES = 30;
const LATE_DAY_MINUTES = 24 * 60;
function latePenaltyRate(minutes) {
  if (!Number.isFinite(minutes) || minutes <= LATE_GRACE_MINUTES) return 0;
  if (minutes > 5 * LATE_DAY_MINUTES) return 1;
  return (Math.ceil(minutes / LATE_DAY_MINUTES) * 5) / 100;
}
function latePenaltyInfo(student, assessment, originalMark = calculateStudent(student, assessment)) {
  const deadline = assessment?.deadline || "";
  const submitted = student && assessment ? effectiveSubmission(student, assessment) : "";
  const valid = !!deadline && !!submitted && validLocalDateTime(deadline) && validLocalDateTime(submitted);
  const minutes = valid ? Math.max(0, Math.ceil((new Date(submitted) - new Date(deadline)) / 60000)) : null;
  const rate = valid ? latePenaltyRate(minutes) : 0;
  const adjustedMark = Math.round((originalMark * (1 - rate) + Number.EPSILON) * 100) / 100;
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
  const originalMark = state.assignments.reduce(
    (sum, assessment) => sum + (calculateStudent(student, assessment) * (Number(assessment.weight) || 0)) / 100,
    0,
  );
  const adjustedMark = state.assignments.reduce(
    (sum, assessment) => sum + (finalAssessmentMark(student, assessment) * (Number(assessment.weight) || 0)) / 100,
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

// View preference is UI-only; it does not affect session exports or marking data.
let rosterMode = "assessment";
let rosterSort = { column: null, direction: "asc" }; // UI preference only; never reorders session records.
const rosterCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const GRADE_ORDER = { FL: 0, PS: 1, CR: 2, DN: 3, HD: 4 };
function rosterResult(student) {
  if (rosterMode === "overall") {
    const result = overallStudent(student);
    return { withdrawn: hasWithdrawn(student), mark: result.ready ? result.mark : null };
  }
  const assessment = currentAssignment();
  return {
    withdrawn: isWithdrawn(student, assessment),
    mark: isComplete(student, assessment) ? finalAssessmentMark(student, assessment) : null,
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
      const rank = (r) => (r.withdrawn ? 2 : r.mark === null ? 1 : 0);
      if (rank(ra) !== rank(rb)) return rank(ra) - rank(rb);
      if (ra.mark !== null && rb.mark !== null) {
        const va = column === "grade" ? GRADE_ORDER[gradeForMark(ra.mark)] : ra.mark;
        const vb = column === "grade" ? GRADE_ORDER[gradeForMark(rb.mark)] : rb.mark;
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
    button.querySelector(".roster-sort-icon").textContent = active ? (rosterSort.direction === "asc" ? "↑" : "↓") : "↕";
    button.title = `Sort ${th.dataset.sort} ${active && rosterSort.direction === "asc" ? "descending" : "ascending"}`;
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
      const result = isWithdrawn(student, assessment)
        ? "Withdrawn"
        : isComplete(student, assessment)
          ? formatMark(finalAssessmentMark(student, assessment))
          : "—";
      return `${label} ${result}`;
    })
    .join(" · ");
}
function renderStudents() {
  const assignment = currentAssignment();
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
    const overall = rosterMode === "overall" ? overallStudent(student) : null;
    const withdrawn = rosterMode === "overall" ? hasWithdrawn(student) : isWithdrawn(student, assignment);
    const completed = overall ? overall.ready : isComplete(student, assignment);
    const mark = completed ? (overall ? overall.mark : finalAssessmentMark(student, assignment)) : null;
    const penalty =
      !withdrawn && completed ? (rosterMode === "overall" ? overallPenaltyInfo(student) : latePenaltyInfo(student, assignment)) : null;
    const overridden = rosterMode === "overall" ? state.assignments.some((a) => hasOverride(student, a)) : hasOverride(student, assignment);
    const breakdown = rosterMode === "overall" ? rosterAssessmentBreakdown(student) : "";
    const row = document.createElement("tr");
    const grade = mark === null ? null : gradeForMark(mark);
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
      <td><span class="roster-student-line"><span class="roster-student-name">${escapeHtml(student.name || "Unnamed student")}</span>${individualBadge}${elpBadge}${noteBadge}${lateBadge}</span>${withdrawalNote}${breakdown ? `<span class="roster-assessment-breakdown" title="${escapeHtml(state.assignments.map((a, i) => `${a.name}: ${isWithdrawn(student, a) ? "Withdrawn" : isComplete(student, a) ? formatMark(finalAssessmentMark(student, a)) : "In progress"}`).join(" | "))}">${escapeHtml(breakdown)}</span>` : ""}</td>
      <td>${escapeHtml(student.studentId || "—")}</td>
      <td class="numeric">${mark === null ? "—" : markedValueHtml(mark, overridden, penalty)}</td>
      <td>${withdrawn ? "—" : grade === null ? "—" : `<span class="status-label status-label--grade grade-${grade.toLowerCase()}">${grade}</span>`}</td>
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
      state.assignments.forEach((a) => {
        delete a.marks[student.id];
        if (a.overrides) delete a.overrides[student.id];
        if (a.submissions) delete a.submissions[student.id];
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
  document.getElementById("workspaceOverrideBadge").hidden = !student || withdrawn || !hasOverride(student, assignment);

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
    document.getElementById("lateResult").textContent = "—";
    renderStudentNote(null, assignment);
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
  const selectedCount = assignment.criteria.filter((c) => bandByKey(studentMarks(student, assignment)[c.id])).length;
  const hasCalculatedResult = hasOverride(student, assignment) || selectedCount > 0;
  document.getElementById("overallResult").classList.toggle("has-late-penalty", penalty.applied && hasCalculatedResult && !withdrawn);
  els.overallMark.textContent = withdrawn ? "—" : hasCalculatedResult ? formatMark(mark) : "—";
  els.overallGrade.textContent = withdrawn
    ? "Withdrawn"
    : completed
      ? gradeForMark(mark)
      : hasCalculatedResult
        ? `${gradeForMark(mark)} · In progress`
        : "In progress";
  updateOverrideControls(student, assignment);
  els.printClass.textContent = state.className || "—";
  els.printAssignment.textContent = assignment.name || "—";
  els.printStudent.textContent = student.name || "—";
  els.printStudentId.textContent = student.studentId || "—";

  renderPriorMarks(student);
  renderLateness(student, assignment);
  renderGroupPanel(student, assignment);
  renderStudentNote(student, assignment);
  els.markingCriteria.innerHTML = "";
  assignment.criteria.forEach((criterion) => {
    const selected = studentMarks(student, assignment)[criterion.id] || "";
    const selectedBand = bandByKey(selected);
    const contribution = selectedBand ? (selectedBand.midpoint * (Number(criterion.weight) || 0)) / 100 : 0;

    const item = document.createElement("section");
    item.className = "marking-item" + (hasOverride(student, assignment) || withdrawn ? " rubric-suspended" : "");
    item.innerHTML = `
      <div class="marking-item-head">
        <div class="marking-item-title">${escapeHtml(criterion.title || "Untitled criterion")}</div>
        <div class="marking-item-weight">${formatMark(Number(criterion.weight) || 0)}%</div>
        <div class="marking-item-score">${selectedBand ? `${selectedBand.midpoint} × ${formatMark(Number(criterion.weight) || 0)}% = ${formatMark(contribution)}` : "Not marked"}</div>
      </div>
      <div class="band-options" role="radiogroup" aria-label="${escapeHtml(criterion.title || "Criterion")} band"></div>
    `;

    const options = item.querySelector(".band-options");
    BANDS.forEach((band) => {
      const option = document.createElement("label");
      option.className = `band-option band-${band.key.toLowerCase()}`;
      option.innerHTML = `
        <input type="radio" name="band-${criterion.id}" value="${band.key}" ${selected === band.key ? "checked" : ""}>
        <span>
          <strong class="band-code">${escapeHtml(band.short)}</strong>
          <span class="band-midpoint">${band.midpoint}</span>
        </span>
      `;
      option.querySelector("input").disabled = withdrawn || hasOverride(student, assignment);
      // Clicking the currently selected band clears it (radio inputs do not
      // normally fire change when clicked again). Preserve the other bands.
      if (selected === band.key && !withdrawn && !hasOverride(student, assignment)) {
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
  els.bandReference.innerHTML = BANDS.map(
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
  assignment.weight = Math.max(0, Math.round((100 - totalAssessmentWeight()) * 100) / 100);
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
  document.getElementById("lateResult").textContent = "—";
  document.getElementById("rosterImportStatus").textContent = "";
  document.getElementById("analyticsScope").value = "current";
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

function renderAnalytics() {
  const a = currentAssignment();
  updateWorkspaceHeading();
  const complete = completedStudents();
  const isOverall = analyticsScope() === "overall";
  const candidates = isOverall ? state.students.filter((s) => overallStudent(s).ready) : complete;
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
  distributionBtn.classList.toggle("is-current", analyticsView === "distribution");
  curveBtn.classList.toggle("is-current", analyticsView === "curve");
  distributionBtn.setAttribute("aria-pressed", String(analyticsView === "distribution"));
  curveBtn.setAttribute("aria-pressed", String(analyticsView === "curve"));
  analyticsNote.textContent = n
    ? `Based on ${n} ${isOverall ? "fully graded class" : "graded"} ${n === 1 ? "student" : "students"}. ${active - n} incomplete ${active - n === 1 ? "record is" : "records are"} excluded. ${analyticsView === "curve" ? "The curve is a normal-distribution reference fitted to this cohort, not a grading target." : "Bars show observed marks in 10-point intervals."}`
    : "No final marks yet. Complete every rubric criterion or enter a manual final assessment mark.";
  if (active !== state.students.length)
    analyticsNote.textContent += ` ${state.students.length - active} withdrawn ${state.students.length - active === 1 ? "record is" : "records are"} excluded.`;
  const grades = ["FL", "PS", "CR", "DN", "HD"];
  gradeCounts.innerHTML = grades
    .map(
      (g) =>
        `<span class="grade-count grade-${g.toLowerCase()}"><strong>${g}</strong> ${marks.filter((m) => gradeForMark(m) === g).length}</span>`,
    )
    .join("");
  if (!n) {
    analyticsChart.innerHTML = '<div class="empty-state">Complete a student rubric to see the mark distribution.</div>';
    return;
  }
  analyticsChart.innerHTML = distributionChartSVG(marks, {
    showCurve: analyticsView === "curve",
    students: isOverall ? [] : candidates,
    assessment: a,
    selectedStudentId: state.selectedStudentId,
  });
  if (!isOverall) analyticsNote.textContent += " Select a student dot to open their assessment.";
}
distributionBtn.addEventListener("click", () => {
  analyticsView = "distribution";
  renderAnalytics();
});
curveBtn.addEventListener("click", () => {
  analyticsView = "curve";
  renderAnalytics();
});
document.querySelector("#analyticsScope").addEventListener("change", renderAnalytics);
function selectChartStudent(target) {
  const id = target?.closest?.(".student-chart-point")?.dataset.studentId;
  if (!id || analyticsScope() === "overall" || !state.students.some((student) => student.id === id)) return;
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
    if (a.deadline !== undefined && (typeof a.deadline !== "string" || !validLocalDateTime(a.deadline)))
      throw new Error("Invalid assessment deadline.");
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
        for (const band of Object.values(g.marks)) if (!bandByKey(band)) throw new Error("Invalid group rubric band.");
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
      for (const [cid, band] of Object.entries(marks)) if (!cids.has(cid) || !bandByKey(band)) throw new Error("Invalid band selection.");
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
    version: 2,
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
        const grade = complete ? gradeForMark(score) : null;
        const individual = individuallyMarked(member, assessment) ? individualIndicator() : "";
        const scoreHtml = complete
          ? `<span class="group-score-value">${markedValueHtml(score, hasOverride(member, assessment), penalty)}</span><span class="status-label status-label--grade grade-${grade.toLowerCase()}">${grade}</span>`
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
  document.querySelector("#assessmentWeightTotal").textContent = `${formatMark(totalAssessmentWeight())} / 100%`;
  document.querySelector("#assessmentWeightTotal").classList.toggle("invalid", Math.abs(totalAssessmentWeight() - 100) > 0.000001);
}
document.querySelector("#assessmentWeight").addEventListener("input", (e) => {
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
      return `<span class="prior-mark"><strong>${escapeHtml(a.name)}</strong> ${withdrawn ? "Withdrawn" : done ? `${markedValueHtml(score, hasOverride(student, a), latePenaltyInfo(student, a))} (${gradeForMark(score)})` : "In progress"} <small> · ${formatMark(Number(a.weight) || 0)}%</small></span>`;
    });
  const total = overallStudent(student);
  document.querySelector("#priorMarks").innerHTML = items.length
    ? `<div class="prior-title">Other assessments</div>${items.join("")}${
        total.ready
          ? `<div class="prior-total">Class result <strong>${formatMark(total.mark)} / 100 · ${gradeForMark(total.mark)}</strong></div>`
          : total.withdrawn
            ? `<div class="prior-total">Class result <strong>Withdrawn</strong></div>`
            : ""
      }`
    : "";
}
function analyticsScope() {
  return document.querySelector("#analyticsScope").value;
}
function updateOverrideControls(student, assignment) {
  const active = hasOverride(student, assignment);
  document.getElementById("overrideControls").hidden = isWithdrawn(student, assignment);
  document.getElementById("editFinalMark").hidden = active;
  document.getElementById("resetFinalMark").hidden = !active;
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
  if (!student || isWithdrawn(student)) return;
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
  if (!student || !assessment || isWithdrawn(student, assessment)) return false;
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
  const deadline = assignment.deadline || "";
  const submitted = effectiveSubmission(student, assignment);
  if (!deadline || !submitted || !validLocalDateTime(deadline) || !validLocalDateTime(submitted)) return "—";
  const minutes = Math.max(0, Math.ceil((new Date(submitted) - new Date(deadline)) / 60000));
  if (!minutes) return "On time";
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return `Late ${hours ? `${hours}h ` : ""}${remainder ? `${remainder}m` : hours ? "" : "0m"}`.trim();
}
function renderLateness(student, assignment) {
  document.getElementById("lateDeadline").value = validLocalDateTime(assignment.deadline || "") ? assignment.deadline || "" : "";
  const submitted = effectiveSubmission(student, assignment);
  document.getElementById("lateSubmitted").value = validLocalDateTime(submitted) ? submitted : "";
  document.getElementById("lateSubmitted").disabled = isWithdrawn(student, assignment);
  const info = latePenaltyInfo(student, assignment);
  const timing = latenessText(student, assignment);
  const result = document.getElementById("lateResult");
  const hasMark = hasOverride(student, assignment) || assignment.criteria.some((c) => bandByKey(studentMarks(student, assignment)[c.id]));
  const complete = isComplete(student, assignment);
  result.textContent = info.applied
    ? hasMark
      ? `${timing} · −${info.deduction.toFixed(2)} marks (${Math.round(info.rate * 100)}%${complete ? "" : ", provisional"})`
      : `${timing} · ${Math.round(info.rate * 100)}% penalty (mark pending)`
    : info.minutes > 0 && info.minutes <= LATE_GRACE_MINUTES
      ? `${timing} · within 30-minute grace period`
      : timing;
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
// Append the requested scope's chart at the end of the register, independently
// of the on-screen analytics selection. Incomplete students are excluded.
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
  const svg = marks.length ? distributionChartSVG(marks, { showCurve: true }) : "";
  return `<figure class="print-chart-section"><figcaption><h2>${escapeHtml(title)}</h2><p>${escapeHtml(description)}</p></figcaption>${svg || '<p class="print-chart-empty">No completed results to plot.</p>'}<p class="print-chart-caption">${note}</p></figure>`;
}

function renderCohortPrint() {
  const scope = document.querySelector("#printScope").value;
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
    return `<td class="print-name-cell"><span class="print-name-line"><span class="print-name-text">${escapeHtml(st.name || "—")}</span>${indicators}</span>${withdrawalNote}${note}</td><td class="print-id-cell">${escapeHtml(st.studentId || "—")}</td>`;
  };
  // Keep the duration while replacing the word "Late" with the shared LT marker.
  const printTiming = (timing) => {
    if (!timing || timing === "—") return "";
    if (!timing.startsWith("Late ")) return `<small class="print-late">${escapeHtml(timing)}</small>`;
    return `<small class="print-late">${indicator("late", "Late submission")} <span class="print-late-duration">${escapeHtml(timing.slice(5))}</span></small>`;
  };
  const gradeCell = (grade, late = "") =>
    `<td class="print-grade-cell"><span class="print-grade-main">${grade}</span>${printTiming(late)}</td>`;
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
            return `<td class="print-assessment-cell"><strong>${mark}</strong>${penalty?.applied ? `<small class="print-penalty-detail">${escapeHtml(penaltyDescription(penalty))}</small>` : ""}<small>${contributionText}</small>${printTiming(timing)}</td>`;
          })
          .join("");
        const result = overallStudent(st);
        const combinedPenalty = result.ready ? overallPenaltyInfo(st) : null;
        const overall = result.ready ? markedValueHtml(result.mark, false, combinedPenalty) : "—";
        const grade = result.withdrawn ? "Withdrawn" : result.ready ? gradeForMark(result.mark) : "—";
        return `<tr>${studentCells(st)}${assessmentCells}<td class="print-overall-cell"><strong>${overall}</strong>${combinedPenalty?.applied ? `<small class="print-penalty-detail">${escapeHtml(penaltyDescription(combinedPenalty))}</small>` : ""}</td>${gradeCell(grade)}</tr>${studentNoteRow(st, assessments, assessments.length + 4)}`;
      })
      .join("");
    el.innerHTML = `<div class="print-register-heading">${heading}<p>Assessment weights: ${formatMark(totalAssessmentWeight())}/100%</p></div>${printKey}<table class="print-register-table print-summary-table"><thead><tr><th class="print-name-heading">Name</th><th class="print-id-heading">ID</th>${assessments.map((a) => `<th>${escapeHtml(a.name)}<small>${formatMark(a.weight)}% of overall${a.type === "group" ? " · Group" : ""}</small></th>`).join("")}<th>Overall score</th><th>Grade</th></tr></thead><tbody>${rows}</tbody></table><p class="print-footnote">Each assessment cell shows the mark out of 100, its weighting, weighted contribution (where graded), and submission timing if recorded. Overall scores require all assessments to be graded and their weights to total 100%. Withdrawn students retain earlier marks but have no overall result and are excluded from analytics. Group membership appears beneath names. For Equitable Learning Plan arrangements, refer to authorised university records. Late deductions are indicative: 5% of the original assessment mark per commenced 24-hour band after 30 minutes, up to 25% at 120 hours; more than 120 hours receives zero. Verify Moodle and any approved extensions. No hurdles are calculated.</p>${printableMarkDistribution(assessment, true)}`;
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
        const timing = latenessText(st, assessment);
        return `<tr>${studentCells(st, assessment)}${criterionCells}<td class="print-overall-cell"><strong>${mark}</strong>${penalty?.applied ? `<small class="print-penalty-detail">${escapeHtml(penaltyDescription(penalty))}</small>` : ""}</td>${gradeCell(grade, timing === "—" ? "" : timing)}</tr>${studentNoteRow(st, [assessment], criteria.length + 4)}`;
      })
      .join("");
    el.innerHTML = `<div class="print-register-heading">${heading}<p>${escapeHtml(assessment.name)}${assessment.type === "group" ? " · Group assessment" : ""} · Assessment weighting ${formatMark(assessment.weight)}% of class total · ${state.students.filter((st) => isComplete(st, assessment)).length} graded</p></div>${printKey}<table class="print-register-table print-assessment-table"><thead><tr><th class="print-name-heading">Name</th><th class="print-id-heading">ID</th>${criteria.map((c, i) => `<th>C${i + 1}: ${escapeHtml(c.title)}<small>${formatMark(c.weight)}% of assessment</small></th>`).join("")}<th>Mark /100</th><th>Grade</th></tr></thead><tbody>${rows}</tbody></table><p class="print-footnote">Criteria show the selected Moodle band and its weighted mark. Manual overrides retain the original rubric selections for reference. Group membership appears beneath student names. For Equitable Learning Plan arrangements, refer to authorised university records. Late deductions are indicative: 5% of the original mark per commenced 24-hour band after 30 minutes, up to 25% at 120 hours; more than 120 hours receives zero. Verify Moodle and any approved extensions. Withdrawn records are retained but excluded from assessment statistics. Midpoints: 0, FL 30, PS 60, CR 70, DN 80, HD 90, Perfect 100.</p>${printableMarkDistribution(assessment, false)}`;
  }
}
window.addEventListener("beforeprint", renderCohortPrint);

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
    const band = bandByKey(selections[criterion.id]);
    const grade = band ? `${COPY_GRADE_EMOJI[band.key]} ${band.short}` : "⚪ Not marked";
    return `C${index + 1}: ${grade}`;
  });
  const selected = assessment.criteria.some((criterion) => bandByKey(selections[criterion.id]));
  const complete = isComplete(student, assessment);
  // The existing calculation already respects manual overrides and group marking.
  // Incomplete rubrics retain their provisional numeric result but are explicitly labelled.
  const penalty = latePenaltyInfo(student, assessment);
  const mark = complete || selected ? penalty.adjustedMark.toFixed(2) : "—";
  const penaltyNote = penalty.applied ? `; ${Math.round(penalty.rate * 100)}% late penalty applied` : "";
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
