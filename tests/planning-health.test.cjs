const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../Workspace.html'),'utf8');
function section(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+a.length);assert.ok(i>=0&&j>i);return html.slice(i,j);}
test('password health checks active entries locally and tracks password age separately',()=>{
 const ctx=vm.createContext({});vm.runInContext(section('function passwordHealth(entries','function passwordHealthDialog('),ctx);
 const now=500*86400000,entries=[
  {name:'old',password:'123456',passwordChangedAt:now-366*86400000,updated:now},
  {name:'reused',password:'123456',created:now-400*86400000,updated:1},
  {name:'good',password:'A long unique passphrase!',passwordChangedAt:now},
  {name:'fresh-created',password:'Yet another unique passphrase!',created:now-10*86400000},
  {name:'dateless',password:'Another long unique passphrase!',updated:1},
  {name:'trash',password:'A long unique passphrase!',deleted:1},
  {name:'empty',password:''}
 ];
 const report=ctx.passwordHealth(entries,now);
 assert.deepEqual(Array.from(report,x=>[x.entry.name,x.weak,x.reused,x.stale,x.unknown]),[
  ['old',true,true,true,false],['reused',true,true,true,false],['good',false,false,false,false],
  ['fresh-created',false,false,false,false],['dateless',false,false,false,true]
 ]);
 // Entries with no recorded password change age from their Workspace creation date.
 assert.deepEqual(Array.from(report,x=>x.ageDays),[366,400,0,10,null]);
});
test('storage breakdown separates notes, media, Canvas assets and passwords without double counting',()=>{
 const ctx=vm.createContext({Blob,isMediaFile:n=>!!n.asset,isCanvasFile:n=>n.type==='canvas',noteAssetIds:n=>n.assets||[],assetKind:a=>a.mime});
 vm.runInContext(section('function storageByteSize(','function formatStorageBytes('),ctx);
 const w={notes:[{id:'n',source:'hello',html:'<p>hello</p>'},{id:'c',type:'canvas',source:'board',assets:['ci']},{id:'p',asset:'pdf'}],assets:{pdf:{id:'pdf',mime:'pdf',size:1000},image:{id:'image',mime:'image',size:2000},ci:{id:'ci',mime:'image',size:4000}},passwordManager:{entries:[{password:'secret'},{password:'deleted',deleted:1}]}};
 const rows=Object.fromEntries(ctx.storageBreakdown(w).map(row=>[row.name,row]));
 assert.equal(rows.PDFs.bytes,1000);assert.equal(rows.Images.bytes,2000);assert.equal(rows['Canvas assets'].count,2);assert.equal(rows['Canvas assets'].bytes,4000+new Blob([JSON.stringify(w.notes[1])]).size);assert.equal(rows.Notes.count,1);assert.equal(rows.Passwords.count,1);
});
test('password health button uses an ECG wave icon, not the checkmark',()=>{
 assert.match(html,/ecg:'<path d="M22 12h-4l-3 9L9 3 6 12H2"\/>'/);
 assert.match(html,/action\('ecg','Password health','health'\)/);
 assert.doesNotMatch(html,/action\('check','Password health','health'\)/);
});
test('day-plan rehearsal drafts moves, detects conflicts and working hours without changing live data',()=>{
 const tasks=key=>key==='2026-01-01'?[{id:'a',text:'A',depth:0,timeBlock:{start:540,end:600}},{id:'b',text:'B',depth:0,timeBlock:{start:600,end:660}},{id:'c',text:'C',depth:0,timeBlock:{start:600,end:660}}]:[];
 const ctx=vm.createContext({structuredClone,validCalendarTimeBlock:r=>!!r&&Number.isInteger(r.start)&&Number.isInteger(r.end)&&r.start>=0&&r.end<=1440&&r.start<r.end,validCalendarKey:k=>/^\d{4}-\d\d-\d\d$/.test(k),calendarBlockId:t=>t.id,calendarManageSnapshot:w=>structuredClone(w.calendar),calendarTimeTasks:(key,w)=>structuredClone(w.calendar.days[key]?.tasks||[]),calendarTasks:(key,w)=>structuredClone(w.calendar.days[key]?.tasks||[]),writeCalendarDay:(key,tasks,w)=>{w.calendar.days[key]={tasks:structuredClone(tasks)};},workingHours:()=>({enabled:true,start:540,end:720,days:[4]}),outsideWorkingIntervals:()=>[{start:0,end:540},{start:720,end:1440}],calendarManageCleanupPlan:(w,selection,action,target)=>{for(const item of selection){const source=w.calendar.days[item.key],moving=source.tasks.filter(t=>t.id===item.task.id);source.tasks=source.tasks.filter(t=>t.id!==item.task.id);(w.calendar.days[target]??={tasks:[]}).tasks.push(...moving);}return {after:w.calendar};}});
 vm.runInContext(section('function calendarRehearsalPlan(','function calendarRehearsalDialog('),ctx);
 const w={calendar:{days:{'2026-01-01':{tasks:tasks('2026-01-01')}}}},before=JSON.stringify(w);
 const plan=ctx.calendarRehearsalPlan(w,'2026-01-01',[{id:'a',date:'2026-01-01',start:570,duration:60},{id:'b',date:'2026-01-02',start:720,duration:60}]);
 assert.equal(JSON.stringify(w),before);assert.equal(plan.rows.length,2);assert.equal(plan.conflicts,1);assert.deepEqual(Array.from(plan.warnings),['b']);assert.equal(plan.after.days['2026-01-01'].tasks[0].timeBlock.start,570);assert.equal(plan.after.days['2026-01-02'].tasks[0].id,'b');
});
test('calendar search includes dated tasks, inbox and recurring occurrence edits',()=>{
 const rule={id:'r',text:'Weekly review',start:'2025-01-01',occurrences:{'2025-02-01':{text:'Special review'},'2025-03-01':{text:'Skipped review'}}};
 const w={calendar:{days:{'2020-01-01':{},'2030-01-01':{}},inbox:[{text:'Inbox review'}],repeats:[rule]}};
 const ctx=vm.createContext({validCalendarKey:k=>/^\d{4}-\d\d-\d\d$/.test(k),calendarTasks:k=>k==='2020-01-01'?[{text:'Old review',done:true}]:[{text:'Other task'}],calendarDate:k=>new Date(k+'T12:00:00Z'),firstCalendarRepeatDate:()=>rule.start,calendarRepeatLabel:()=> 'Weekly',calendarRepeats:k=>k==='2025-03-01'?[]:[{rule}]});
 vm.runInContext(section('function calendarSearchRows(','function calendarSearchDialog('),ctx);
 const rows=ctx.calendarSearchRows(w,'REVIEW');
 assert.deepEqual(Array.from(rows,r=>r.text),['Old review','Inbox review','Weekly review','Special review']);
 assert.equal(rows[0].key,'2020-01-01');assert.equal(rows[1].inbox,true);assert.equal(ctx.calendarSearchRows(w,'  ').length,0);
});
