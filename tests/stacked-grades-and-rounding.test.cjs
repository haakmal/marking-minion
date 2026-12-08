const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '../style.css'), 'utf8');
function extract(from,to) {
  const start=app.indexOf(from);
  const end=app.indexOf(to,start);
  assert.ok(start>=0&&end>start, `Missing code region ${from}`);
  return app.slice(start,end);
}
const assessment={id:'a',weight:100,gradingSystem:'standard',criteria:[{id:'c',weight:100}],name:'Assessment'};
const student={id:'s',name:'Student One'};
let testMark=50;
const context={Math, Number,
  state:{assignments:[assessment],students:[student],courseFramework:'numeric'},
  framework:()=>context.state.courseFramework,
  hasWithdrawn:()=>false,
  isCompetency:(a)=>a.gradingSystem==='competency',
  isComplete:()=>true,
  finalAssessmentMark:()=>testMark,
  competencyResult:()=>({met:true}),
  isWithdrawn:()=>false,
  formatMark:(n)=>String(n),
  escapeHtml:(s)=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;'),
  statsOf:(values)=>({mean:values.reduce((s,v)=>s+v,0)/values.length, median:values[0],sd:1}),
  distributionChartSVG:()=>'<svg class="numeric-histogram"/>',
  printPrefs:{chart:'distribution'},
};
vm.createContext(context);
vm.runInContext(extract('function overallStudent(student) {','function saveState() {'),context);
vm.runInContext(extract('function gradeForMark(mark) {','const els = {'),context);
vm.runInContext(extract('function gradeColor(g) {','function distributionChartSVG('),context);
vm.runInContext(extract('const NUMERIC_GRADE_BANDS =','function renderCompetencyAnalytics('),context);
vm.runInContext(extract('function printableMarkDistribution(','// The same competency counts'),context);

function overall(value) {testMark=value;return context.overallStudent(student);}

test('overall course total rounds 50.4 down and 50.5 up',()=>{
  assert.equal(overall(50.4).mark,50);
  assert.equal(overall(50.5).mark,51);
  assert.equal(overall(50.4999).mark,50);
  assert.equal(overall(50.5001).mark,51);
});
test('overall grade boundary uses whole course mark rather than unrounded weighted total',()=>{
  assert.equal(overall(49.5).mark,50);
  assert.equal(context.gradeForMark(overall(49.5).mark),'PS');
  assert.equal(context.gradeForMark(overall(49.4).mark),'FL');
  assert.equal(overall(84.5).mark,85);
  assert.equal(context.gradeForMark(overall(84.5).mark),'HD');
});
test('round only after combining assessment weights, with underlying marks unchanged',()=>{
  const b={...assessment,id:'b',weight:50};
  assessment.weight=50;
  context.state.assignments=[assessment,b];
  let score={a:40,b:61};
  context.finalAssessmentMark=(_,a)=>score[a.id];
  assert.equal(context.overallStudent(student).mark,51); // 20 + 30.5 = 50.5
  assert.equal(context.gradeForMark(context.overallStudent(student).mark),'PS');
  assert.equal(score.b,61);
  score={a:40,b:60.8};
  assert.equal(context.overallStudent(student).mark,50); // 20 + 30.4 = 50.4
  context.state.assignments=[assessment];assessment.weight=100;
  context.finalAssessmentMark=()=>testMark;
});
test('stacked grade categories follow actual FL/PS/CR/DN/HD thresholds',()=>{
  const input=[0,49.5,50,64.9,65,74.9,75,84.9,85,100];
  // Grade classification is based on input marks; only overall results are rounded beforehand.
  const counts=Array.from(context.gradeDistribution(input));
  assert.deepEqual(counts.map(v=>v.grade),['FL','PS','CR','DN','HD']);
  assert.deepEqual(counts.map(v=>v.count),[2,2,2,2,2]);
  const svg=context.stackedGradeChartSVG(input);
  assert.match(svg,/aria-label="Grade distribution for 10 completed results:/);
  assert.match(svg,/FL: 2 of 10/);
  assert.match(svg,/HD: 2 of 10/);
  assert.match(svg,/FL 2<\/text>/);
});
test('stacked chart handles empty data and narrow grade segments gracefully',()=>{
  assert.equal(context.stackedGradeChartSVG([]),'');
  const marks=[...Array(99).fill(60),100];
  const svg=context.stackedGradeChartSVG(marks);
  assert.match(svg,/HD: 1 of 100/);
  assert.match(svg,/PS: 99 of 100/);
  assert.equal((svg.match(/<rect /g)||[]).length, 1+2+5);
});
test('print numeric report supports distribution, stacked, and both choices as distinct complete figures',()=>{
  const st=context.printPrefs;
  for(const [choice,expected] of [['distribution',1],['stacked',1],['both',2]]){
    st.chart=choice;
    const output=context.printableMarkDistribution(assessment,false);
    assert.equal((output.match(/<figure /g)||[]).length,expected,choice);
    assert.equal(output.includes('class="numeric-histogram"'),choice!=='stacked',choice);
    assert.equal(output.includes('stacked-grade-chart'),choice!=='distribution',choice);
    assert.equal((output.match(/<p class="print-chart-caption">/g)||[]).length,expected);
  }
});
test('new controls and version label are present; grade counts hidden only in stacked',()=>{
  assert.match(html,/id="stackedBtn"/);
  assert.match(html,/id="printChartStyle"/);
  assert.match(html,/value="both">Both charts/);
  assert.match(html,/v1\.9\.14/);
  assert.match(app,/gradeCounts\.hidden = analyticsView === "stacked"/);
  assert.match(css,/\.grade-counts\[hidden\] \{ display: none !important; \}/);
});
