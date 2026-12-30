// Run with node macos/scripts/test-calendar-zoom.mjs. Open the printed URL
// in a private window, keep it foregrounded, and compare against idle timing.
// Use a separate loopback origin so the tests never open the desktop database.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
const startup = 'init().then(checkTaskReminders)';
if (!app.includes(startup)) throw new Error('Workspace startup has changed');
const html = app.replace(startup, () => testCalendarZoom.toString() + '\n\ninit().then(testCalendarZoom)');
const server = createServer((req, res) => {
  if (req.url !== '/') return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html);
});
server.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port + '/'));

async function testCalendarZoom(){
 const log=document.createElement('section');
 log.style.cssText='position:fixed;bottom:6px;left:6px;background:#141419ed;color:#fff;font:13px/1.6 monospace;padding:10px;z-index:999999;pointer-events:none';
 document.body.append(log);
 const report=s=>{const line=document.createElement('div');line.textContent=s;log.append(line);};
 let error;
 window.onerror=(m,f,l)=>{error=m+' '+l;report(error);};
 const assert=(ok,desc)=>{if(!ok)throw Error(desc)};
 const wait=n=>new Promise(r=>setTimeout(r,n));
 const frame=()=>new Promise(r=>requestAnimationFrame(r));
 const body=(i=0)=>document.querySelector('.cal-split-view[data-cal-side="'+i+'"] .cal-body:not(.cal-zoom-preview)');
 const mode=name=>{document.querySelector('.cal-toolbar .cal-scale').click();[...document.querySelectorAll('#menu button')].find(b=>b.textContent.trim().toLowerCase()===name).click();};
 const point=node=>{const r=node.getBoundingClientRect();return {clientX:r.left+r.width/2,clientY:r.top+Math.min(r.height/2,80)}};
 const wheel=(node,deltaY,keys={ctrlKey:true})=>node.dispatchEvent(new WheelEvent('wheel',{...point(node),...keys,deltaY,bubbles:true,cancelable:true}));
 const gesture=(node,name,p,where=point(node))=>node.dispatchEvent(Object.assign(new Event('gesture'+name,{bubbles:true,cancelable:true}),{scale:2.4**p,...where}));
 const date=(key,i=0)=>body(i).querySelector('[data-cal-date="'+key+'"]');
 const clean=()=>assert(!document.querySelector('.cal-zoom-preview,.cal-zoom-dates,.cal-zoom-shared'),'leaked stage');
 const stats=times=>{const vals=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b);return [0.5,0.95,1].map(p=>vals[Math.ceil(vals.length*p)-1].toFixed(1)).join('/')};
 async function zoom(node,direction,expected,i=0){
  const times=[],p=point(node),first=body(i).dataset.calView;
  gesture(node,'start',0,p);
  times.push(await frame());
  let cost;
  for(let n=1;n<=25;n++){
   const t=performance.now();
   gesture(node,'change',direction*n/40,p);
   if(n===1)cost=performance.now()-t;
   times.push(await frame());
  }
  const preview=document.querySelector('.cal-zoom-preview');
  assert(preview,'no preview '+first+' '+JSON.stringify(p));
  const top=preview.scrollTop;
  gesture(node,'end',direction*.625,p);
  const until=performance.now()+530;
  while(performance.now()<until)times.push(await frame());
  report(first+' → '+body(i).dataset.calView+'  setup '+cost.toFixed(1)+'ms  frames p50/95/max '+stats(times)+'ms');
  assert(body(i)===preview&&body(i).dataset.calView===expected,'preview swap '+expected);
  assert(Math.abs(top-body(i).scrollTop)<2,'scroll jump '+top+' vs '+body(i).scrollTop);
  clean();
 }
 try{
  openCalendar();const state=calendarState();if(state.split)document.querySelector('[data-cal-split-toggle]').click();state.date='2026-03-01';mode('year');await wait(350);
  if(!workspaceMotion.matches)Object.defineProperty(workspaceMotion,'matches',{configurable:true,value:true});
  report('WebKit '+innerWidth+'×'+innerHeight+' motion '+workspaceMotion.matches);
  const base=[];
  for(let i=0;i<30;i++)base.push(await frame());
  report('Idle (p50/95/max) '+stats(base)+'ms');
  assert(wheel(body(),22,{}),'plain wheel canceled');
  await zoom(date('2026-03-29'),1,'month');
  assert(state.date==='2026-03-29','wrong month '+state.date);
  await zoom(date('2026-03-31'),1,'week');
  assert(body().querySelector('.cal-time-column').dataset.timeDate==='2026-03-29','wrong week');
  assert(body().querySelectorAll('.cal-time-column').length===7,'bad week size');
  await zoom(body().querySelector('[data-time-date="2026-04-02"]'),-1,'month');
  assert(state.date==='2026-04-02','cross-month '+state.date);
  await zoom(date('2026-04-11'),-1,'year');
  const key='2026-05-10',cell=date(key);
  assert(wheel(cell,60)===false,'wheel not handled at Year');
  assert(body().dataset.calView==='year','went beyond Year');clean();
  wheel(cell,-9);await wait(640);assert(body().dataset.calView==='year','small delta');clean();
  wheel(cell,-45,{metaKey:true});await wait(640);assert(state.date==='2026-05-10','command-wheel '+state.date);clean();
  const d=date(key);gesture(d,'start',0);gesture(d,'change',.6);await wait(100);gesture(d,'change',.02);gesture(d,'end',.02);await wait(500);clean();assert(body().dataset.calView==='month','reversal');
  wheel(d,-48);await wait(195);wheel(d,82);await wait(640);
  assert(body().dataset.calView==='month','interrupt during settling');clean();
  report('PASS ordinary scroll, early release, Command-scroll, reversal');
  const press=(node,key)=>node.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  d.focus();press(d,'+');await wait(550);assert(document.activeElement.matches('.cal-week-open-day'),'week focus');
  press(document.activeElement,'-');await wait(550);assert(document.activeElement===date(key),'return focus');clean();
  wheel(date(key),-55);mode('day');await wait(620);assert(body().dataset.calView==='day','stale navigation');clean();
  wheel(body(),-60);assert(body().dataset.calView==='day','day limit');clean();
  report('PASS keyboard focus, toolbar interruption, Daily untouched');
  state.date=key;mode('month');document.querySelector('[data-cal-split-toggle]').click();await wait(400);
  await zoom(date(key),1,'week');
  assert(body(1).dataset.calView==='day','secondary mode');
  report('PASS split view, week across month boundary, stable scroll');
  document.querySelector('[data-cal-split-toggle]').click();
  state.date='2026-12-25';mode('month');await wait(120);
  await zoom(date('2026-12-25'),-1,'year');
  assert(state.date==='2026-12-25','wrong year '+state.date);
  const late=date('2026-12-25');
  assert(point(late).clientY<innerHeight,'December hidden');
  await zoom(late,1,'month');
  assert(state.date==='2026-12-25','late month '+state.date);
  report('PASS bottom edge');
  const end=date('2026-12-25');
  gesture(end,'start',0);gesture(end,'change',.03);await wait(15);gesture(end,'change',.23);gesture(end,'end',.23);
  await wait(560);assert(body().dataset.calView==='week','fast flick');clean();
  const savedTop=body().scrollTop;
  await zoom(body().querySelector('[data-time-date="2026-12-25"]'),1,'day');
  assert(state.date==='2026-12-25','day anchor');
  await zoom(body(),-1,'week');
  const week=body();assert(Math.abs(week.scrollTop-savedTop)<2,'week position');
  Object.defineProperty(workspaceMotion,'matches',{configurable:true,value:false});
  const column=week.querySelector('[data-time-date="2026-12-25"]');
  gesture(column,'start',0);gesture(column,'change',-.5);clean();gesture(column,'end',-.5);clean();
  assert(body().dataset.calView==='month','reduced motion');
  delete workspaceMotion.matches;
  date('2026-12-25').click();assert(body().dataset.calView==='day','fallback click');
  report('PASS flick, limit, reduced motion, normal click');
  assert(!error,error);
  report('ALL TESTS PASSED');
 }catch(e){report('FAIL '+e.message+' '+e.stack?.slice(0,300));}
}
