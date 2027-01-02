// Run with node macos/scripts/test-workspace.mjs. Open the printed URL
// in a fresh private window and keep it foregrounded until testing finishes.
// Use a separate loopback origin so the tests never open the desktop database.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
const startup = 'init().then(checkTaskReminders)';
if (!app.includes(startup)) throw new Error('Workspace startup has changed');
const html = app.replace(startup, () => testWorkspace.toString() + '\n\ninit().then(testWorkspace)');
const server = createServer((req, res) => {
  if (req.url !== '/') return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html);
});
server.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port + '/'));

// This harness is served exclusively on a new loopback origin, never in the desktop database.
async function testWorkspace(){
 const output=document.createElement('section');
 output.style.cssText='position:fixed;bottom:4px;left:4px;z-index:99999;background:#222;color:white;padding:8px;font:12px monospace;pointer-events:none';
 document.body.append(output);
 const log=text=>output.append(calElement('div','',text));
 const check=(ok,text)=>{if(!ok)throw Error(text);log('PASS '+text);};
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 window.addEventListener('error',e=>log('ERROR '+e.message+' '+e.lineno));
 try{
  const w=workspace(),a=activeSourceEditor(),set=text=>a.replace(text,{from:0,to:a.source().length});
  const checklist='- [x] Done\n- [ ] Open';
  const roundedSquares=container=>{
    const boxes=$$('input[type=checkbox]',container);
    return boxes.length===2&&boxes.every(box=>{
      const style=getComputedStyle(box);
      return style.width===style.height&&style.borderRadius==='5px';
    });
  };
  set(checklist);
  check(roundedSquares(a.root),'note checkboxes match Calendar');
  const renderedMath=()=>Array.from(a.root.querySelectorAll('.math-widget .katex')).filter(el=>el.getClientRects().length);
  for(const equation of ['$x^2$','\\(a+b\\)','$$\n\\frac{1}{2}\n$$','\\[\nx^2\n\\]']){
    set('');
    for(const character of equation)a.replace(character);
    const end=equation.length;
    check(a.source()===equation&&a.selection().from===end&&renderedMath().length===1,'render typed '+equation.trim().replaceAll('\n',' '));
    a.setSelection({from:2,to:3});
    check(!renderedMath().length&&a.root.querySelector('.md-math-source').offsetWidth,'show only selected TeX source');
    a.setSelection({from:end,to:end});
    a.replace('\n');
    check(renderedMath().length===1&&a.source()===equation+'\n','keep math visible on the next line');
  }
  set('$x$ $y$');
  a.setSelection({from:3,to:3});
  check(renderedMath().length===2,'both equations render beside a separator');
  a.root.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true}));
  check(a.selection().from===2&&renderedMath().length===1,'arrow enters just one equation');
  a.root.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
  check(a.selection().from===3&&renderedMath().length===2,'arrow restores preview at boundary');
  set('$$x^2$$');set('$$x^{$$');
  check(a.root.querySelector('.previous-render .katex'),'retain valid math');
  set('$$x^3$$');check(!a.root.querySelector('.previous-render')&&a.root.querySelector('.katex'),'replace math preview');
  const diagram=src=>set('```mermaid\n'+src+'\n```');
  diagram('graph TD\n A-->B');await wait(650);
  check(a.root.querySelector('.diagram-viewport'),'render diagram');
  diagram('invalid diagram');await wait(200);
  check(a.root.querySelector('.previous-render svg'),'retain diagram on error');
  diagram('graph TD\n X-->Y');await wait(300);
  check(a.root.querySelectorAll('.diagram-viewport').length===1&&!a.root.querySelector('.previous-render'),'replace diagram preview');
  const lineMetrics=()=>{
   const line=a.root.lastElementChild;
   const {top,height}=line.getBoundingClientRect();
   return [top,height,getComputedStyle(line).lineHeight];
  };
  for(const [line,gap] of [[1.2,0],[1.65,.85],[2.4,1.8]]){
   a.root.style.setProperty('--reading-line',line);
   a.root.style.setProperty('--reading-gap',gap+'em');
   set('First');
   a.root.dispatchEvent(new InputEvent('beforeinput',{inputType:'insertParagraph',bubbles:true,cancelable:true}));
   const empty=lineMetrics();
   a.replace('Next');
   check(a.source()==='First\nNext'&&lineMetrics().every((value,i)=>value===empty[i]),'stable new line at spacing '+line);
  }
  a.root.style.removeProperty('--reading-line');
  a.root.style.removeProperty('--reading-gap');
  const host=a.root.parentElement;
  set('First paragraph\n\nSecond paragraph');
  host.style.maxWidth='380px';
  a.model.marginalia=[{id:uid(),from:0,to:5,text:'Read this again',quote:'First'}];a.refreshMarginalia();await wait(160);
  const mark=host.querySelector('.marginalia-anchor');
  check(mark?.textContent==='1'&&mark.nextElementSibling.hidden,'compact margin numbers');
  mark.click();await wait(120);
  check(!mark.nextElementSibling.hidden&&a.root.firstElementChild.style.getPropertyValue('--margin-room'),'open margin below paragraph');
  mark.click();await wait(120);
  check(mark.nextElementSibling.hidden&&!a.root.firstElementChild.style.getPropertyValue('--margin-room'),'release margin space');
  host.style.maxWidth='';a.model.marginalia=[];a.refreshMarginalia();
  const oldId=uid(),note=a.model;
  set('![Lost image](cnvx:'+oldId+')');
  const canvas=newCanvas();await wait(150);
  $('.canvas-add-note').click();await wait(80);
  $('.canvas-add-note').click();await wait(80);
  check($('.room-choice')&&$('.canvas-insertion')&&canvas.canvas.items.length===1,'staged insertion');
  $('.room-choice .primary').click();await wait(100);
  check(canvas.canvas.items.length===2&&canvas.canvas.items[0].x!==canvas.canvas.items[1].x||canvas.canvas.items.length===2&&canvas.canvas.items[0].y!==canvas.canvas.items[1].y,'make room');
  canvas.canvas.locations=[{id:uid(),name:'A very long location name that should never overflow',x:0,y:0,zoom:1}];
  canvas.canvas.items[0].text=checklist;
  if($('.canvas-minimap').hidden)$('.canvas-map-toggle').click();
  commitCanvas(w,canvas);await wait(220);
  check($$('.canvas-markdown-content').some(roundedSquares),'canvas checkboxes match Calendar');
  check($('.canvas-map-labels span')&&$('.canvas-minimap').scrollWidth<=$('.canvas-minimap').clientWidth+1,'minimap bounds');
  const pixels=document.createElement('canvas');pixels.width=pixels.height=16;
  const file=new File([await new Promise(resolve=>pixels.toBlob(resolve))],'replacement.png',{type:'image/png'});
  const card=canvas.canvas.items[0];card.text='![Lost image](cnvx:'+oldId+')';commitCanvas(w,canvas);await wait(160);
  const review=async selector=>{
   const request=relinkWorkspaceAsset(w,oldId,file,{review:true});
   for(let i=0;i<40&&!$('.repair-review');i++)await wait(60);
   if(!$('.repair-review')){await request;throw Error('No review');}
   check($$('.repair-review li').length===2,'review note and Canvas');
   $('.repair-review '+selector).click();
   return request;
  };
  check(await review('button')===null&&note.source.includes(oldId)&&card.text.includes(oldId),'cancel repair leaves both untouched');
  const repair=await review('.primary');
  check(repair.updatedCount===2&&note.source.includes(repair.newId)&&card.text.includes(repair.newId)&&!collectWorkspaceAssetRefs(w).has(oldId),'repair both locations together');
  const k='2032-03-15',next=moveCalendarDate(k,'day',1);
  const sample=[[540,660],[600,720],[1080,1140]].map(([start,end])=>({timeBlock:{start,end}}));
  const availability=calendarCapacity(w,k,sample,new Date(2032,2,15,9));
  check(availability.occupied===180&&availability.remaining===300&&availability.gaps.length===1,'overlaps and after-hours');
  check(calendarCapacity(w,k,sample,new Date(2032,2,15,14)).remaining===180,'elapsed time');
  const family=[0,1,2].map((depth,i)=>({id:uid(),text:'Part '+i,depth,done:i===2}));
  family[0].timeBlock={start:600,end:630};writeCalendarDay(k,family,w);
  moveTaskToInbox(w,k,family[0]);check(inboxTasks(w).length===1&&!calendarTasks(k,w).length,'intact Inbox family');
  w.calendar.inbox=cleanInbox(structuredClone(w.calendar.inbox));
  placeInboxTask(w,family[0].id,k);
  check(calendarTasks(k,w).every((t,i)=>t.depth===i&&t.id===family[i].id&&t.done===family[i].done)&&calendarTasks(k,w)[0].timeBlock.start===600,'checklist round trip');
  // An alert can follow a new start across midnight, keep its clock, or be left untouched.
  const due=calendarDate(k);due.setHours(9,45,0,0);
  const target=calendarDate(next);target.setHours(10,45,0,0);
  saveTaskReminder(w,k,family[0],{at:due.getTime()},false);
  const drag=()=>calendarPlaceBlock(w,k,calendarTasks(k,w)[0],next,{start:660,end:690});
  drag();
  check($$('.cal-alert-choices input').length===2,'offer both reminder times');
  $('#dialog [data-cancel]').click();await wait(80);
  check(taskReminder(w,k,family[0]).at===due.getTime()&&!calendarTasks(next,w).length,'cancel drag leaves reminder and day intact');
  drag();$('.cal-alert-choices input[value="1"]').click();$('#dialog button[type="submit"]').click();await wait(100);
  check(taskReminder(w,next,family[0])?.at===target.getTime()&&calendarTasks(next,w).length===3,'follow new start with original lead time');
  $('#toast button').click();await wait(60);
  check(taskReminder(w,k,family[0])?.at===due.getTime()&&!calendarTasks(next,w).length,'alert and family move undo');
  calendarPlaceBlock(w,k,calendarTasks(k,w)[0],'2000-01-01',{start:660,end:690});
  check($$('.cal-alert-choices input:disabled').length===2&&!$('.cal-alert-choices input:checked'),'past reminders require explicit action');
  $('#dialog [data-cancel]').click();await wait(60);
  saveTaskReminder(w,k,family[0],null,false);
  const plan=parseQuickCalendarTask('Late edit @ 23:30-00:30',k);
  applyQuickCalendarTask(w,family[0],plan);writeCalendarDay(k,family,w);
  check(calendarContinuations(next,w)[0].id===family[0].id&&calendarTasks(next,w).length===0,'one overnight identity');
  const imported={calendar:importCalendar(structuredClone(w.calendar))};
  check(calendarContinuations(next,imported)[0].id===calendarTasks(k,imported)[0].id,'overnight import');
  const rule={id:uid(),start:k,frequency:'daily',text:'Review',states:{[k]:'done'}};
  w.calendar.repeats=[rule];
  check(!deleteAllTodayTasks(w,k),'guard incomplete steps');
  family.forEach(t=>t.done=true);writeCalendarDay(k,family,w);
  openCalendar();const state=calendarState();state.date=k;state.mode='day';refreshCalendarViews(w,null);await wait(180);
  const shell=$('.calendar-shell');
  const taskBox=$('.cal-task-row input[type=checkbox]',shell);
  check(taskBox&&getComputedStyle(taskBox).borderRadius==='5px','calendar tasks use rounded squares');
  showTodayAgenda();
  const track=getComputedStyle($('.today-progress-track'));
  check(track.width==='20px'&&track.borderRadius==='5px'&&track.backgroundImage==='none','wide solid agenda progress bar');
  hideTodayAgenda();
  shell.style.cssText='max-width:350px';await wait(150);
  const heading=$('.cal-period',shell);
  check(heading.scrollWidth<=heading.clientWidth+1&&!$('.ws-toolbar-overflow',shell),'narrow date fits with one menu');
  $('.cal-planning-options',shell).click();
  check(['Today','Search calendar tasks','Inbox'].every(t=>$('#menu').textContent.includes(t)),'secondary actions stay available');
  $('.cal-planning-options',shell).dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  shell.style.cssText='';await wait(100);
  check(!$('.cal-day .cal-capacity')&&$('.cal-done-toggle')&&!$('.cal-day .cal-delete-all').hidden,'quiet Day and visible trash');
  $('.cal-day .cal-delete-all').click();
  check(!calendarDisplayTasks(k,w).length&&calendarDisplayTasks(next,w).length===1&&!$('.cal-day .cal-delete-all').matches(':not([hidden])'),'clear whole day and preserve next repeat');
  $('#toast button').click();
  check(calendarDisplayTasks(k,w).length===4&&calendarDisplayTasks(next,w).length===2,'restore whole day');
  check(deleteAllTodayTasks(w,k),'clear restored day');
  addCalendarRepeat(w,k);
  check($('.repeat-preview span').textContent.trim().split('\n').length===3,'three occurrence preview');
  $('#dialog').close();
  await wait(80);rule.states[next]='skipped';
  addCalendarRepeat(w,k,{rule,text:rule.text});
  check($('.repeat-color button')&&$('.repeat-preview s')?.textContent.includes('skipped'),'series color and skipped date');
  $('#dialog').close();
  check(sidebarResizeWidth(-50)===200&&sidebarResizeWidth(131)===200&&sidebarResizeWidth(203)===203,'sidebar stops at 200px');
  settings().sidebarHidden=false;
  settings().sidebarWidth=146;
  applySettings();
  await wait(400);
  const sidebar=$('#sidebar'),grip=$('#sidebar-resizer');
  const aligned=()=>sidebar.getBoundingClientRect().left===0&&sidebar.getBoundingClientRect().width===200;
  check(aligned()&&settings().sidebarWidth===200,'restore narrow sidebar without clipping');
  finishSidebarWidth(256);
  await wait(400);
  grip.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true}));
  await wait(400);
  check(aligned()&&!settings().sidebarHidden&&grip.getAttribute('aria-valuenow')==='200','keyboard minimum keeps sidebar open');
  const bounds=selector=>$(selector).getBoundingClientRect();
  const insideDialog=selector=>{
   const box=bounds(selector),dialog=bounds('#dialog');
   return box.width>0&&box.height>0&&box.top>=dialog.top-1&&box.bottom<=dialog.bottom+1
    &&box.left>=dialog.left-1&&box.right<=dialog.right+1;
  };
  settingsDialog();await wait(260);
  const appearance=(translucency,contrast)=>{
   for(const [key,value] of [['translucent',translucency],['contrast',contrast]]){
    const input=$('#'+key+'-setting');input.value=value;input.dispatchEvent(new Event('input'));
   }
   return [getComputedStyle(sidebar).backgroundColor,getComputedStyle($('#panes')).backgroundColor,getComputedStyle($('.settings-group')).color];
  };
  check(!$('#search-count'),'file tree has no item counter');
  check($('#new-note-btn').closest('.creation-split').nextElementSibling===$('#passwords-btn')&&!$('#passwords-btn').textContent.trim(),'password icon sits beside New note');
  check(/^\d{2}:\d{2}:\d{2} \| \d{2}\/\d{2}\/\d{4}$/.test($('#sidebar-clock').textContent),'numeric sidebar clock');
  const iconEdge=bounds('#sidebar-clock svg').right,time=bounds('.clock-time');
  check(Math.abs(iconEdge+sidebar.clientWidth-time.left-time.right)<1&&$('.clock-time').clientWidth>=$('.clock-time').scrollWidth,
    'clock text is centered and fits at minimum sidebar width');
  const closeButton=$('.dialog-close'),stepButton=$('[data-font-step]');
  const clearIcon=el=>getComputedStyle(el).backgroundColor==='rgba(0, 0, 0, 0)';
  check(clearIcon(closeButton)&&clearIcon(stepButton),'dialog icon backgrounds stay clear');
  check(getComputedStyle($('#settings-calendar')).getPropertyValue('--icon-glow')==='','labeled settings action keeps its styling');
  const solid=appearance(0,0),glass=appearance(100,0),strong=appearance(100,100);
  if(!matchMedia('(prefers-reduced-transparency:reduce)').matches)
   check(solid[0]!==glass[0]&&solid[1]!==glass[1],'both desktop surfaces follow translucency');
  if(!matchMedia('(prefers-contrast:more)').matches)
   check(glass[2]!==strong[2],'secondary labels follow contrast');
  appearance(55,28);
  $('#reading-preset').click();await wait(240);
  check(insideDialog('#reading-preset-menu'),'reading presets stay inside Settings');
  $('[data-reading-preset="dense"]').click();
  check($('#reading-preset-menu').hidden&&settings().reading.line===1.35,'select a reading preset and dismiss its menu');
  $('#settings-calendar').click();await wait(260);
  $('#cal-start-time').click();await wait(240);
  check(insideDialog('#cal-start-time-menu'),'working hours stay inside Calendar settings');
  $('#dialog').close();await wait(80);
  openPasswordManager();await wait(160);
  const vault=$('.vault-shell');vault.style.maxWidth='460px';vault.style.maxHeight='390px';await wait(170);
  check(bounds('.vault-trash-bar').bottom<=bounds('.vault-detail').top+1,'password list and details never overlap at narrow widths');
  addPasswordEntry();await wait(100);
  const entry=$('.vault-entry.current');
  check(entry?.firstElementChild.matches('.tree-label')&&entry.querySelector('.row-menu'),'password rows start with the label and retain options');
  for(const selector of ['#passwords-btn','#sidebar-clock','.workspace-button','#settings-btn']){
   check(getComputedStyle($(selector)).backgroundColor==='rgba(0, 0, 0, 0)',selector+' has no background fill');
  }
  openNewTab();await wait(220);
  const home=$('.pane-home');
  check(home&&!home.querySelector('h2,.home-welcome,[aria-keyshortcuts]'),'Home opens without introductory content');
  check(home.querySelector('.home-wallpaper')&&home.querySelector('.home-scratch-trigger'),'Home retains wallpaper and scratchpad');
  log('ALL TESTS PASSED');
 }catch(e){log('FAIL '+e.message+' '+e.stack?.slice(0,180));}
}
