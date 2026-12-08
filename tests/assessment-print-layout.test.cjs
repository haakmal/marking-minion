const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const app = fs.readFileSync(path.resolve(__dirname, '../app.js'), 'utf8');
const html = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf8');
const css = fs.readFileSync(path.resolve(__dirname, '../style.css'), 'utf8');
const extract = (start, end) => {
  const first = app.indexOf(start);
  const last = app.indexOf(end, first);
  assert.ok(first >= 0 && last > first, `Invalid extraction: ${start}`);
  return app.slice(first, last);
};
const st = {id:'s1', name:'Alex Chen', studentId:'z123456', elp:false};
const a = {
  id:'a1', name:'Project', type:'individual', gradingSystem:'standard', weight:60,
  criteria:[{id:'c1',title:'Research',weight:100}],
  marks:{s1:{c1:'PS'}}, notes:{}, deadline:'2026-10-01T12:00',
  submissions:{s1:'2026-10-03T12:40'},
  extensions:{s1:'2026-10-03T12:00'},
};
let scope='a1';
const printOutput={innerHTML:''};
const ctx={
  Math, Date, Number, LATE_GRACE_MINUTES:30,
  state:{className:'Sample',classYear:2026,classPeriod:'T3',students:[st],assignments:[a]},
  document:{
    querySelector:(s)=>s==='#printScope'?{get value(){return scope;}}:null,
    getElementById:(id)=>id==='cohortPrint'?printOutput:null,
  },
  currentAssignment:()=>a,
  framework:()=>ctx.state.courseFramework || 'numeric',
  frameworkIssues:()=>[],
  isCompetency:(v)=>v.gradingSystem === 'competency',
  isWithdrawn:()=>false, hasWithdrawn:()=>false,
  isComplete:()=>true, hasOverride:()=>false,
  studentGroup:()=>null, individuallyMarked:()=>false,
  individualIndicator:()=>'', elpIndicator:()=>'',
  gradeForMark:()=> 'PS',
  markedValueHtml:(n)=>String(n),
  bandByKey:(v)=>({key:v, midpoint:60}),
  assessmentBand:(v)=>({short:v, midpoint:60}),
  studentMarks:(student,assessment)=>assessment.marks[student.id],
  latePenaltyInfo:()=>({adjustedMark:55,applied:true,originalMark:60,deduction:5,rate:0.05}),
  finalAssessmentMark:()=>55,
  penaltyDescription:()=> '60 - 5 (5%)',
  overallStudent:()=>({ready:true,mark:55,withdrawn:false}),
  overallPenaltyInfo:()=>({applied:false}),
  courseOutcome:()=>({mark:55,grade:'PS',issues:[],hurdles:[],withdrawn:false,override:false}),
  competencyResult:()=>({grade:'SY',met:true}),
  hurdleResults:()=>[{assessment:a,waiver:false,ready:true,actual:true}],
  resolutionRecord:()=>({history:[]}),
  totalAssessmentWeight:()=>60,
  indicatorKeyHtml:()=>'<div class="print-key"></div>',
  printableMarkDistribution:()=>'<figure class="print-chart-section"></figure>',
  printableCompetencyDistribution:()=>'',
  formatMark:(n)=>String(n),
  escapeHtml:(s)=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'),
  indicator:()=>'<span>LT</span>',
  PRINT_ADVISORY:'',
  printPrefs:{chart:'distribution'},
};
vm.createContext(ctx);
vm.runInContext(extract('function validLocalDateTime(', '// Extension deadlines are personal'),ctx);
vm.runInContext(extract('function hasExtension(', '// Shared group timing takes precedence'),ctx);
vm.runInContext(extract('function effectiveSubmission(', 'function setSubmission('),ctx);
vm.runInContext(extract('function latenessText(', 'function renderLateness('),ctx);
vm.runInContext(extract('function renderFrameworkPrint(', 'function renderBaseCohortPrint('),ctx);
vm.runInContext(extract('function renderBaseCohortPrint(', '// The complete print transformation'),ctx);

function getNameCell(report){const found=report.match(/<td class="print-name-cell">([\s\S]*?)<\/td>/);assert.ok(found,'Missing student name');return found[1];}
function getGradeCell(report){const found=report.match(/<td class="print-grade-cell">([\s\S]*?)<\/td>/);assert.ok(found,'Missing grade cell');return found[1];}
function getHurdleCell(report){const found=report.match(/<td class="print-hurdle-cell">([\s\S]*?)<\/td>/);assert.ok(found,'Missing hurdle cell');return found[1];}

test('normal assessment print puts submitted date, lateness and extension under name',()=>{
  scope='a1';ctx.state.courseFramework='numeric';
  ctx.renderBaseCohortPrint();
  const name=getNameCell(printOutput.innerHTML);
  assert.match(name,/Alex Chen/);
  assert.match(name,/Submitted .*2026/);
  assert.match(name,/Late 40m/);
  assert.match(name,/Extension .*2026/);
  assert.doesNotMatch(getGradeCell(printOutput.innerHTML),/Extension|Late|Submitted/);
});
test('normal class print retains original timing beneath assessment cells',()=>{
  scope='all';ctx.renderBaseCohortPrint();
  assert.doesNotMatch(getNameCell(printOutput.innerHTML),/Submitted|Extension/);
  assert.match(printOutput.innerHTML,/class="print-assessment-cell"[\s\S]*?Extension/);
});
test('hybrid assessment report moves timing out of Hurdle column',()=>{
  scope='a1';ctx.state.courseFramework='hybrid';a.hurdle=true;
  ctx.renderFrameworkPrint(scope);
  const name=getNameCell(printOutput.innerHTML);
  assert.match(name,/Submitted .*2026/);
  assert.match(name,/Late 40m/);
  assert.match(name,/Extension .*2026/);
  assert.doesNotMatch(getHurdleCell(printOutput.innerHTML),/Extension|Late|Submitted/);
  assert.match(printOutput.innerHTML,/<th class="print-hurdle-heading">Hurdle<\/th>/);
});
test('hybrid class summary retains original per-assessment timing',()=>{
  scope='all';ctx.renderFrameworkPrint(scope);
  assert.doesNotMatch(getNameCell(printOutput.innerHTML),/Submitted|Extension/);
  assert.match(printOutput.innerHTML,/class="print-assessment-cell"[\s\S]*?Extension/);
});
test('date input replaces read-only deadline without duplicating field',()=>{
  assert.match(html,/<label class="late-deadline-field">[\s\S]*?<span>Assessment deadline<\/span>[\s\S]*?id="lateDeadlineDisplay"[\s\S]*?id="lateExtensionDeadline"[\s\S]*?<\/label>/);
  assert.ok(!html.includes('id="lateExtensionField"'));
  assert.equal((html.match(/id="lateExtensionDeadline"/g)||[]).length,1);
  assert.match(app,/lateDeadlineDisplay"\)\.hidden = extended/);
  assert.match(app,/lateExtensionDeadline"\)\.hidden = !extended/);
  assert.match(css,/\.late-deadline-field \.late-deadline-value\[hidden\]/);
});
test('extension deadline pending appears only below name, including without submission',()=>{
  scope='a1';ctx.state.courseFramework='numeric';
  const initial=a.extensions.s1, submitted=a.submissions.s1;
  try {
    a.extensions.s1='';a.submissions.s1='';
    ctx.renderBaseCohortPrint();
    assert.match(getNameCell(printOutput.innerHTML),/Extension deadline required/);
    assert.match(getNameCell(printOutput.innerHTML),/Extension · deadline pending/);
    assert.doesNotMatch(getGradeCell(printOutput.innerHTML),/deadline pending/);
  } finally {
    a.extensions.s1=initial;a.submissions.s1=submitted;
  }
});
