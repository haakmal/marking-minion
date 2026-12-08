const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
function extract(from, to) {
  const start = source.indexOf(from), end = source.indexOf(to, start);
  assert.ok(start >= 0 && end > start, `Missing region ${from}`);
  return source.slice(start, end);
}
const students = [
  {id:'s1',name:'Alex Chen'}, {id:'s2',name:'Priya Shah'},
  {id:'s3',name:'Jordan Lee'}, {id:'s4',name:'Sam Taylor'},
  {id:'s5',name:'Lee Green'},
];
const assessment1={id:'n1',name:'Studio Project',gradingSystem:'standard'};
const assessment2={id:'c1',name:'Safety Competency',gradingSystem:'competency'};
const assessment3={id:'n2',name:'Research Report',gradingSystem:'standard'};
const numerical={
  n1:{s1:50,s2:50,s3:75,s4:88,s5:49},
  n2:{s1:70,s2:70,s3:90,s4:62,s5:55},
};
const overall={s1:60,s2:60,s3:82,s4:75,s5:52};
const context={
  Math, Number, state:{students,assignments:[assessment1,assessment2,assessment3],selectedStudentId:'s2',courseFramework:'hybrid'},
  isCompetency:(a)=>a.gradingSystem==='competency',
  isComplete:(student,assessment)=>assessment.id==='c1' ? student.id!=='s5' : true,
  isWithdrawn:()=>false, hasWithdrawn:()=>false,
  competencyResult:(student)=>({grade:student.id==='s4'?'UF':'SY'}),
  finalAssessmentMark:(student,assessment)=>numerical[assessment.id][student.id],
  overallStudent:(student)=>({ready:true,mark:overall[student.id]}),
  gradeForMark:(n)=>n>=85?'HD':n>=75?'DN':n>=65?'CR':n>=50?'PS':'FL',
  escapeHtml:(value)=>String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),
  formatMark:(n)=>Number(n.toFixed(2)).toString(),
  statsOf:(numbers)=>{
    const ordered=[...numbers].sort((a,b)=>a-b),n=ordered.length;
    const mean=numbers.reduce((sum,n)=>sum+n,0)/n;
    const median=n%2?ordered[(n-1)/2]:(ordered[n/2-1]+ordered[n/2])/2;
    const sd=Math.sqrt(numbers.reduce((sum,n)=>sum+(n-mean)**2,0)/n);
    return {mean,median,sd};
  },
  printPrefs:{chart:'stacked'},
  distributionChartSVG:()=>'<svg class="original-distribution"/>',
};
vm.createContext(context);
vm.runInContext(extract('function gradeColor(g) {','function distributionChartSVG('),context);
vm.runInContext(extract('const NUMERIC_GRADE_BANDS =','function renderCompetencyAnalytics('),context);
vm.runInContext(extract('function printableMarkDistribution(','// The same competency counts'),context);
vm.runInContext(extract('function printableOverallCompetencyDistribution() {','function renderFrameworkPrint('),context);

test('combined stacked analytics renders overall before every assessment, in configured order',()=>{
  const marks=students.map(student=>overall[student.id]);
  const html=context.stackedAnalyticsHtml(marks,students,true);
  const positions=['Combined course grade','Studio Project','Safety Competency','Research Report'].map(x=>html.indexOf(x));
  assert.ok(positions.every(x=>x>=0));
  assert.ok(positions.every((x,i)=>!i||x>positions[i-1]), positions.join(','));
  assert.equal((html.match(/class="stacked-analysis-group/g)||[]).length,4);
  assert.match(html,/Studio Project[\s\S]*Mean [\d.]+ · Median [\d.]+ · SD [\d.]+/);
  assert.match(html,/Safety Competency[\s\S]*SY 3 · UF 1 · In progress 1/);
  assert.match(html,/Research Report[\s\S]*Mean [\d.]+/);
  assert.equal((html.match(/class="stacked-grade-chart/g)||[]).length,3);
  assert.equal((html.match(/data-student-id=/g)||[]).length,5);
  assert.match(html,/data-student-id="s2"/);
});


test('incomplete overall cohorts still show assessment distributions',()=>{
  const html=context.stackedAnalyticsHtml([],[],true);
  assert.match(html,/No complete course results yet/);
  assert.match(html,/Studio Project/);
  assert.match(html,/Safety Competency/);
  assert.match(html,/Research Report/);
});

test('overall chart pins are staggered and remain attached to grade-band slots',()=>{
  const points=students.map(student=>({student,mark:overall[student.id]}));
  const svg=context.stackedGradeChartSVG(points.map(p=>p.mark),{points,selectedStudentId:'s2'});
  assert.doesNotMatch(svg, /stacked-pin-line|<line[^>]*x1=/, 'no marker stems');
  assert.equal((svg.match(/class="student-chart-point stacked-student-pin/g)||[]).length,5);
  assert.match(svg,/stacked-student-pin is-selected/);
  assert.match(svg,/role="button" tabindex="0" aria-label="Priya Shah, overall 60 \(PS\)\. Select student\."/);
  const markers=[...svg.matchAll(/class="student-chart-point stacked-student-pin[^" ]*(?: is-selected)?" cx="([\d.]+)" cy="([\d.]+)"/g)];
  assert.equal(markers.length,5);
  assert.ok(markers.every(match => Number(match[2]) < Number(svg.match(/<rect x="16" y="([\d.]+)"/)[1])), 'pin heads rest on top of the bar');
  assert.equal(context.stackedGradeChartSVG(points.map(p=>p.mark)).includes('data-student-id'),false,'print charts omit pins');
});


test('markers remain visually close to the stack without stems even for dense cohorts',()=>{
  const dense=Array.from({length:140},(_,i)=>({student:{id:`dense-${i}`,name:`Student ${i}`},mark:60+(i%16)}));
  const svg=context.stackedGradeChartSVG(dense.map(p=>p.mark),{points:dense});
  const barY=Number(svg.match(/<rect x="16" y="([\d.]+)"/)[1]);
  const markers=[...svg.matchAll(/class="student-chart-point stacked-student-pin" cx="([\d.]+)" cy="([\d.]+)"/g)];
  assert.equal(markers.length,140);
  assert.ok(markers.every(m=>barY-Number(m[2])<=36 && barY-Number(m[2])>=0),'each marker remains near stack');
  assert.ok(new Set(markers.map(m=>m[2])).size>=2,'dense cohort staggered vertically');
  assert.doesNotMatch(svg,/stacked-pin-line/);
});

test('legend grade counts remain close together instead of spaced across full width',()=>{
  const svg=context.stackedGradeChartSVG([20,55,68,80,90]);
  const legend=[...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)" font-size="13" fill="#333">(FL|PS|CR|DN|HD) \d+<\/text>/g)];
  assert.equal(legend.length,5);
  const positions=legend.map(item=>Number(item[1]));
  assert.ok(positions[4]-positions[0]<380, `legend spans ${positions[4]-positions[0]} of 800px`);
});

test('combined stacked print follows overall with each assessment including competency, without pins',()=>{
  const html=context.printableMarkDistribution(assessment1,true);
  const headings=['Combined course grade proportions','Studio Project — grade proportions','Safety Competency — competency proportions','Research Report — grade proportions'];
  const positions=headings.map(heading=>html.indexOf(heading));
  assert.ok(positions.every(x=>x>=0));
  assert.ok(positions.every((x,i)=>!i||x>positions[i-1]));
  assert.equal((html.match(/<figure /g)||[]).length,4);
  assert.equal((html.match(/<p class="print-chart-caption">/g)||[]).length,4);
  assert.doesNotMatch(html,/data-student-id=/);
  assert.match(html,/Safety Competency — competency proportions[\s\S]*SY 3 · UF 1 · In progress 1/);
  context.printPrefs.chart='both';
  assert.equal((context.printableMarkDistribution(assessment1,true).match(/<figure /g)||[]).length,5);
  context.printPrefs.chart='distribution';
  assert.equal((context.printableMarkDistribution(assessment1,true).match(/<figure /g)||[]).length,1);
  context.printPrefs.chart='stacked';
});

test('SY/FL-only overall print has a combined categorical stack separate from each assessment',()=>{
  context.state.courseFramework='sy';
  context.courseOutcome=(student)=>({ready:true,grade:student.id==='s4'?'Hurdle not met':'SY'});
  const html=context.printableOverallCompetencyDistribution();
  assert.match(html,/Combined course outcome proportions/);
  assert.match(html,/4 SY · 1 not satisfactory \/ review/);
  assert.match(html,/print-competency-chart-sy/);
  assert.match(html,/print-competency-chart-uf/);
  assert.doesNotMatch(html,/Overall.*\d+\/100/);
});

test('overall stacked pin selection is allowed; other overall charts stay noninteractive',()=>{
  const selected={id:'s1'}, scope=()=> 'overall';
  let saves=0, roster=0, marking=0;
  const ctx={analyticsView:'stacked',analyticsScope:scope,state:{students,selectedStudentId:'s5'},saveState:()=>saves++,renderStudents:()=>roster++,renderMarking:()=>marking++};
  vm.createContext(ctx);
  vm.runInContext(extract('function selectChartStudent(target) {','analyticsChart.addEventListener('),ctx);
  ctx.selectChartStudent({closest:()=>({dataset:{studentId:selected.id}})});
  assert.equal(ctx.state.selectedStudentId,'s1');
  assert.deepEqual([saves,roster,marking],[1,1,1]);
  ctx.analyticsView='curve';
  ctx.selectChartStudent({closest:()=>({dataset:{studentId:'s2'}})});
  assert.equal(ctx.state.selectedStudentId,'s1');
});

test('base stylesheet is retained and the patch is restricted to additive chart styling',()=>{
  assert.match(css,/\.stacked-analysis-list/);
  assert.match(css,/\.stacked-student-pin/);
  const patchStart=css.indexOf('/* v1.9.13');
  assert.ok(patchStart>0);
  const preserved=css.slice(0,patchStart).replace(/\n$/, '');
  assert.equal(crypto.createHash('sha256').update(preserved).digest('hex'), '60250953dbdfd7c614c4206ef3cde36d8726e3828851a9249a118f46239b3bee');
});


test('version 1.9.14 only appends to CSS and leaves earlier colours untouched',()=>{
  const old=fs.readFileSync(path.join(root,'../mm-v1913-work/style.css'),'utf8');
  assert.ok(css.startsWith(old));
  assert.match(css,/v1\.9\.14/);
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  assert.match(html, /aria-label="Version 1\.9\.14">v1\.9\.14/);
});
