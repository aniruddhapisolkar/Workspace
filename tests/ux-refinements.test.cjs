const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '../Workspace.html'), 'utf8');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
const section = (from, to) => {
  const start = html.indexOf(from), end = html.indexOf(to, start + from.length);
  assert.ok(start >= 0 && end > start, `Missing source section ${from}`);
  return html.slice(start, end);
};
const plain = value => JSON.parse(JSON.stringify(value));

test('all executable scripts parse', () => {
  for (const [, attrs, source] of scripts) {
    const type = attrs.match(/\btype="([^"]+)"/)?.[1];
    const id = attrs.match(/\bid="([^"]+)"/)?.[1];
    if (!type || type === 'text/javascript' || id === 'math-engine-source') new vm.Script(source, {filename:id||'Workspace.html'});
    if (type === 'application/json') JSON.parse(source);
  }
});

test('file tree sorts folders first, then canvases, PDFs, images and notes, alphabetically within each group', () => {
  const ctx=vm.createContext({});
  vm.runInContext(section('const treeNameCollator=', 'function flattenedTreeEntries('),ctx);
  const items=[{kind:'note',item:{title:'zebra'}},{kind:'folder',item:{name:'alpha'}},{kind:'note',item:{title:'10 things'}},{kind:'folder',item:{name:'Alpha'}},{kind:'note',item:{title:'2 things'}},{kind:'folder',item:{name:'Beta'}},{kind:'note',item:{title:'!symbol'}},{kind:'note',item:{title:'zzz canvas',type:'canvas'}},{kind:'note',item:{title:'aaa pdf',type:'pdf'}},{kind:'note',item:{title:'aaa image',type:'image'}},{kind:'note',item:{title:'mid canvas',type:'canvas'}}];
  items.sort(ctx.treeEntryCompare);
  assert.deepEqual(items.map(x=>x.item.name||x.item.title),['Alpha','alpha','Beta','mid canvas','zzz canvas','aaa pdf','aaa image','2 things','10 things','zebra','!symbol'],'folders first, then canvases, PDFs, images and notes, each alphabetical (numbers first within a group)');
});

test('Trash orders files and folders together at every level', () => {
  const folders=[{id:'b',name:'Beta',deleted:1},{id:'a',name:'Alpha',deleted:1},{id:'c',name:'2 Folder',parent:'a',deleted:1}];
  const notes=[{id:'n',title:'1 Note',deleted:1},{id:'m',title:'10 Note',folder:'a',deleted:1},{id:'p',title:'1 Note',folder:'a',deleted:1}];
  const w={folders,notes};
  const ctx=vm.createContext({workspace:()=>w,workspaceIndex:()=>({foldersById:new Map(folders.map(f=>[f.id,f]))}),query:''});
  vm.runInContext(section('const treeNameCollator=', 'function flattenedTreeEntries(')+'var trashTreeEntries;'+section('trashTreeEntries=function(notes,w=workspace())', '/* Permanently remove only expired'),ctx);
  assert.deepEqual(plain(ctx.trashTreeEntries(notes,w).map(e=>[e.item.name||e.item.title,e.depth])),[['Alpha',0],['2 Folder',1],['1 Note',1],['10 Note',1],['Beta',0],['1 Note',0]],'folders come before notes at every level, alphabetical within each kind');
});

test('key chips split shortcuts into physical keys, retain prose and escape arbitrary labels', () => {
  const ctx=vm.createContext({});
  vm.runInContext(section('const esc=s=>','const uid='),ctx);
  const keys=markup=>[...markup.matchAll(/<kbd class="ws-key-chip">([^<]*)<\/kbd>/g)].map(m=>m[1]);
  assert.deepEqual(keys(ctx.keyHintHTML('Ctrl/⌘ Shift Enter · Esc',true,false)),['Ctrl','Shift','Enter','Esc']);
  assert.deepEqual(keys(ctx.keyHintHTML('Ctrl/⌘ K / Ctrl/⌘ Shift F',true,true)),['⌘','K','⌘','Shift','F']);
  assert.deepEqual(keys(ctx.keyHintHTML('Alt + → / Alt + ← in the task field',true)),['Alt','→','Alt','←']);
  assert.deepEqual(keys(ctx.keyHintHTML('Ctrl/⌘ \\',true,false)),['Ctrl','\\']);
  assert.deepEqual(keys(ctx.keyHintHTML('Tab between cells. Ctrl/⌘ Z to undo.',false,false)),['Tab','Ctrl','Z']);
  assert.deepEqual(keys(ctx.keyHintHTML('Enter')),['Enter']);
  assert.equal(ctx.keyHintHTML('Shift time blocks…'),'Shift time blocks…');
  assert.equal(ctx.keyHintHTML('<img src=x onerror=alert(1)>'),'&lt;img src=x onerror=alert(1)&gt;');
  assert.deepEqual(keys(ctx.keyHintHTML('/',true)),['/']);
  assert.deepEqual(keys(ctx.keyHintHTML('+',true)),['+']);
  assert.deepEqual(keys(ctx.keyHintHTML('New note · N')),['N'],'a single-letter shortcut after the separator renders as a key chip, like in Keyboard shortcuts');
  assert.deepEqual(keys(ctx.keyHintHTML('Temporary scratchpad · S')),['S']);
  assert.equal(ctx.keyHintHTML('A note about B topics'),'A note about B topics','ordinary capital letters in prose stay plain');
});

test('horizontal arrows use unscaled native system glyphs instead of Obel Mono', () => {
  const faces=html.match(/@font-face\{font-family:"Workspace Arrows"[^}]+\}/g)||[];
  assert.equal(faces.length,1);
  assert.match(faces[0],/src:local\("Arial"\),local\("Segoe UI Symbol"\)/);
  assert.match(faces[0],/unicode-range:U\+2190,U\+2192,U\+2194/);
  assert.doesNotMatch(faces[0],/base64|size-adjust/);
  assert.doesNotMatch(html,/Workspace Arrows Wide/);
  assert.match(html,/--font:"Workspace Arrows","Obel Mono"/);
});

test('Canvas guides restore alignment snaps and nearest spacing measurements', () => {
  const ctx=vm.createContext({});vm.runInContext(section('function canvasGuideGeometry(', 'function openEmbeddedViewer('),ctx);
  const rect=(left,right,top=0,bottom=100)=>({left,right,top,bottom});
  let [horizontal]=ctx.canvasGuideGeometry([rect(104,154)],[rect(0,100)],1);
  assert.equal(horizontal.alignment.at,100);assert.equal(horizontal.alignment.delta,-4);
  assert.equal(horizontal.spacing.pixels,4);
  [horizontal]=ctx.canvasGuideGeometry([rect(130,180)],[rect(0,100)],1);
  assert.equal(horizontal.alignment,null);assert.equal(horizontal.spacing.pixels,30);
  [horizontal]=ctx.canvasGuideGeometry([rect(130,180)],[rect(0,100)],2);
  assert.equal(horizontal.spacing.pixels,15);
  [horizontal]=ctx.canvasGuideGeometry([rect(108,158)],[rect(0,100)],1,{previous:[{alignment:{at:100}}]});
  assert.equal(horizontal.alignment.at,100);
  [horizontal]=ctx.canvasGuideGeometry([rect(104,154)],[rect(0,100)],1,{exact:true});
  assert.equal(horizontal.alignment,null);
  assert.match(html,/canvas-guide-line/);
});

test('spreadsheet paste becomes a table immediately, including quoted and piped cells', () => {
  const ctx=vm.createContext({});vm.runInContext(section('function serializeMarkdownTable(', 'function growMarkdownTable('),ctx);
  assert.equal(ctx.spreadsheetMarkdownTable('Name\tScore\nAda\t10\nGrace\t9'),'| Name | Score |\n| --- | --- |\n| Ada | 10 |\n| Grace | 9 |\n\n');
  assert.equal(ctx.spreadsheetMarkdownTable('A\tB\n"x\ty"\tone|two'),'| A | B |\n| --- | --- |\n| x\ty | one\\|two |\n\n');
  assert.equal(ctx.spreadsheetMarkdownTable('ordinary\nmultiline text'),null);
  assert.match(html,/const spreadsheet=spreadsheetMarkdownTable\(text\);\s*if\(spreadsheet\)\{replaceEditorText\(spreadsheet,selection,'paste'\);return;\}/);
});

test('pinned folders stay at the top without duplicating their normal tree position', () => {
  const w={folders:[{id:'z',name:'Zeta',parent:null,closed:false},{id:'p',name:'Alpha',parent:'z',closed:false}],notes:[],pinnedFolders:['p']};
  const index={foldersById:new Map(w.folders.map(f=>[f.id,f])),foldersByParent:new Map([[null,[w.folders[0]]],['z',[w.folders[1]]]]),notesByFolder:new Map()};
  const ctx=vm.createContext({workspace:()=>w,workspaceIndex:()=>index,archiveMode:false,trashMode:false,searchMode:false,query:'',activeSidebarFocus:()=>null,archiveRoot:()=>null,inArchive:()=>false,folderInTrash:()=>false,sidebarFolderClosed:f=>f.closed});
  vm.runInContext(section('const treeNameCollator=', 'function flattenedTreeEntries(')+section('function pinnedFolderIds(', 'function folderMenu(')+section('function flattenedTreeEntries(', 'function treeWindowBounds('),ctx);
  const entries=ctx.flattenedTreeEntries(w.notes,w);
  assert.deepEqual(plain(entries.map(entry=>[entry.item.id,entry.depth])),[['p',0],['z',0]]);
  assert.match(html,/Pin to top/);assert.match(html,/Unpin from top/);
});

test('unused attachment review ignores referenced notes, canvases and wallpaper', () => {
  const w={wallpaper:'wall',assets:{wall:{id:'wall'},used:{id:'used'},canvas:{id:'canvas'},orphan:{id:'orphan'}},notes:[{asset:'used'},{canvas:{items:[{type:'image',asset:'canvas'}]}},{html:'<div data-asset="canvas"></div>'}]};
  const noteAssetIds=note=>note.asset?new Set([note.asset]):note.canvas?new Set(note.canvas.items.map(item=>item.asset).filter(Boolean)):new Set([...String(note.html||'').matchAll(/data-asset="([^"]+)"/g)].map(match=>match[1]));
  const ctx=vm.createContext({workspace:()=>w,noteAssetIds});vm.runInContext(section('function attachmentIndexNeedsRefresh(', 'function attachmentSizeLabel('),ctx);
  assert.deepEqual(plain(ctx.unusedAttachmentAssets(w).map(asset=>asset.id)),['orphan']);
  assert.ok(section('function filesMenu(', 'function emptyFolderCandidates(').includes("{text:'Clean up Workspace',icon:'trash',run:cleanUpWorkspaceDialog}"), 'Clean up Workspace is offered from the sidebar menu');
});

test('offline code highlighting escapes source and does not read comments inside strings', () => {
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const ctx=vm.createContext({esc});vm.runInContext(section('const codeLanguageChoices=', 'const sourceParser='),ctx);
  const result=ctx.codeHighlightHTML('const url = "https://example.com"; // note <tag>\nreturn 42;','js');
  assert.match(result,/code-token-keyword">const/);assert.match(result,/code-token-string">&quot;https:\/\/example.com&quot;/);assert.match(result,/code-token-comment">\/\/ note &lt;tag&gt;/);assert.match(result,/code-token-number">42/);
  assert.doesNotMatch(result,/code-token-comment">https/);assert.equal(ctx.codeLanguageName('ts'),'TypeScript');
  assert.equal(ctx.codeHighlightHTML('<script>alert(1)</script>','text'),'&lt;script&gt;alert(1)&lt;/script&gt;');
  assert.match(html,/indentMarker\(pre\) \+ codeHighlightHTML\(rest, codeLanguage\)/);assert.match(html,/button\.title='Choose code language'/);
});

test('image imports deduplicate matching filenames and bytes without hashing unmatched imports', async () => {
  const existing={id:'old',name:'same.png',mime:'image/png',size:3,data:new Blob(['abc'])};
  const fresh={...existing,id:'new',data:new Blob(['abc'])},w={assets:{old:existing}};
  let hashes=0;
  const ctx=vm.createContext({attachmentDigest:async bytes=>{hashes++;return new TextDecoder().decode(bytes);},attachmentBlob:async asset=>asset.data});
  vm.runInContext(section('const assetDigestCache=', 'async function assetForFile('),ctx);
  assert.equal(await ctx.reusableImageAsset(w,{...fresh,name:'copy.png'}),null);
  assert.equal(await ctx.reusableImageAsset(w,{...fresh,mime:'image/gif'}),null);
  assert.equal(await ctx.reusableImageAsset(w,{...fresh,size:4,data:new Blob(['nope'])}),null);
  assert.equal(hashes,0,'unmatched filenames, formats, and sizes do not read or hash the image');
  assert.equal(await ctx.reusableImageAsset(w,fresh),existing);
  assert.equal(hashes,2);
  assert.equal(await ctx.reusableImageAsset(w,{...fresh,data:new Blob(['xyz'])}),null);
  assert.equal(hashes,3,'the stored candidate digest is reused');
});

test('a slow wiki link cannot override newer note navigation', async () => {
  const slow={id:'slow'},next={id:'next'},w={};
  let resolveRead;
  const read=new Promise(resolve=>{resolveRead=resolve;});
  const calls=[];
  const ctx=vm.createContext({
    wsLazy:new WeakSet([slow]),wsNavRequest:0,currentPane:0,workspace:()=>w,
    wsLoadNote:()=>read, noteBy:id=>({slow,next})[id],
    openNote:(id,target)=>calls.push([id,target]),openWikiNote:(n,fragment,target)=>calls.push([n.id,target,fragment]),
    flash:message=>assert.fail(message)
  });
  vm.runInContext(section('const wsOriginalOpen=openNote;', 'const wsOriginalNoteMenu=noteMenu;'),ctx);
  const pending=ctx.openWikiNote(slow,'Heading');
  ctx.openNote(next.id,1);
  resolveRead();
  await pending;
  assert.deepEqual(calls,[['next',1]]);
  calls.length=0;
  const latest=ctx.openWikiNote(slow,'Heading');
  ctx.currentPane=1;
  await latest;
  assert.deepEqual(calls,[['slow',0,'Heading']],'the active request keeps its original target pane');
});

test('image radius accepts editable pixel values within a safe range', () => {
  const ctx=vm.createContext({});vm.runInContext(section('function imageRadiusValue(', 'function openImageRadiusDialog('),ctx);
  assert.equal(ctx.imageRadiusValue(5),5);assert.equal(ctx.imageRadiusValue('10'),10);assert.equal(ctx.imageRadiusValue(-3),0);assert.equal(ctx.imageRadiusValue(999),100);assert.match(html,/type="range" min="0" max="100" step="1"/);assert.match(html,/type="number" min="0" max="100"/);assert.match(html,/Border Radius…/);assert.match(html,/Image border radius/);assert.match(html,/imageBorderRadii/);assert.match(html,/image\.style\.borderRadius=/);assert.match(html,/image-radius-fields input\[type=range\]\{--radius-progress/);assert.match(html,/image-radius-preview\{height:244px/);assert.doesNotMatch(html,/\{text:'Border Radius…',icon:/);
});

test('fixed sidebar toggle preserves its frame while the inner panel contracts and expands', () => {
  assert.match(html,/id="sidebar-toggle-fixed"[^>]*data-action="sidebar"/);
  assert.match(html,/<aside id="sidebar"[\s\S]*?id="sidebar-toggle-fixed"[\s\S]*?<\/aside>/);
  assert.match(html,/\.sidebar-toggle-fixed\{[^}]*position:absolute[^}]*top:16px[^}]*right:12px/);
  assert.match(html,/#search-input\{width:calc\(100% - 38px\)/);
  assert.match(html,/\.ws-sidebar-toggle-panel\{fill:currentColor/);
  assert.match(html,/#sidebar\.sidebar-hidden \.ws-sidebar-toggle-panel\{transform:scaleX\(\.16\)/);
  assert.match(html,/#sidebar\.sidebar-hidden\{display:flex!important;width:0!important/);
  assert.match(html,/\.show-sidebar\.sidebar-reopen\{display:inline-flex!important\}/);
  // The reopen buttons follow the hidden state directly, so they vanish on the same frame as expanding.
  assert.match(html,/classList\.toggle\('sidebar-animating',target&&duration>0\)/);
  assert.match(html,/function syncSidebarReopenButtons\(\)\{[^}]*classList\.toggle\('sidebar-reopen',!!settings\(\)\.sidebarHidden\)/);
  assert.match(html,/syncWritingFocus\(\);document\.title='Workspace';animateCompletedTabSplit\(w\);syncSidebarReopenButtons\(\);/);
  assert.doesNotMatch(html,/music|YouTube|youtube/i);
});

test('narrowing the sidebar eases toward its minimum while widening stays freely resizable', () => {
  const ctx=vm.createContext({});
  vm.runInContext(section('const SIDEBAR_MIN_WIDTH=','$(\'#sidebar-resizer\').onpointerdown='),ctx);
  assert.equal(ctx.sidebarResizeWidth(300,true),300);
  assert.equal(ctx.sidebarResizeWidth(300,false),300);
  assert.equal(ctx.sidebarResizeWidth(160,true),200);
  assert.equal(ctx.sidebarResizeWidth(160,false),200);
  assert.equal(ctx.sidebarResizeWidth(600,true),480);
  assert.equal(ctx.sidebarResizeWidth(240,true),240,'the snap zone begins without a jump');
  const near=ctx.sidebarResizeWidth(230,true);
  assert.ok(near<230&&near>200,'narrowing inside the zone is pulled toward the minimum');
  let previous=240;
  for(let x=239;x>=190;x--){const width=ctx.sidebarResizeWidth(x,true);assert.ok(width<=previous+1e-9&&width>=200,x);previous=width;}
  assert.equal(ctx.sidebarResizeWidth(230,false),230,'widening inside the zone stays under direct pointer control');
  assert.equal(ctx.sidebarReleaseWidth(212,true),200,'releasing just above the minimum settles on it when narrowing');
  assert.equal(ctx.sidebarReleaseWidth(212,false),212,'releasing after widening keeps the chosen width');
  assert.equal(ctx.sidebarReleaseWidth(230,true),ctx.sidebarResizeWidth(230,true),'releasing further away keeps the magnetic target');
  const resizer=section('$(\'#sidebar-resizer\').onpointerdown=','// File-tree drops');
  assert.match(resizer,/settings\(\)\.sidebarWidth=sidebarResizeWidth\(x,direction<0\)/);
  assert.match(resizer,/settings\(\)\.sidebarWidth=sidebarReleaseWidth\(event\.clientX,direction<0\)/);
  assert.match(resizer,/removeEventListener\('pointercancel',end\)/);
});

test('the sidebar collapses and expands as one composited slide without restyling the document', () => {
  const motion=section('function setSidebarHidden(', 'function toggleSidebar(');
  assert.match(html,/#sidebar\.sidebar-transitioning\{[^}]*position:absolute[^}]*transition:none!important;will-change:transform/,'the sidebar becomes a fixed-width sliding layer during motion');
  assert.doesNotMatch(html,/body\.sidebar-(?:hidden|animating|transitioning)/,'sidebar state is scoped to the sidebar, never the document body');
  assert.match(motion,/const liveLeft=interrupted\?[^;]*getBoundingClientRect\(\)\.left[^;]*;[\s\S]*?clearTimeout\(sidebarMotionTimer\)/,'a mid-flight reversal continues from the live position');
  assert.match(motion,/sidebar\.animate\(\[\{transform:'translate3d\('\+liveLeft\+'px,0,0\)'\},\{transform:target\?'translate3d\('\+\(-side\)\+'px,0,0\)':'translate3d\(0,0,0\)'\}\],options\)\)/);
  assert.match(motion,/panes\.animate\(\[\{transform:'translate3d\('\+\(liveLeft\+side\)\+'px,0,0\)'\},\{transform:target\?'translate3d\(0,0,0\)':'translate3d\('\+side\+'px,0,0\)'\}\],options\)\)/);
  assert.match(motion,/duration=workspaceMotion\.matches\?280:0/);
  assert.match(motion,/easing:'cubic-bezier\(\.26,\.18,\.16,1\)'/);
  assert.match(html,/\.sidebar-toggle-fixed:active,\.show-sidebar:active\{transform:scale\(\.9\)\}/);
  assert.match(html,/\.ws-sidebar-toggle-panel\{[^}]*transition:transform 280ms cubic-bezier\(\.3,1\.35,\.5,1\)/,'the toggle icon settles with a slight spring');
});

test('today agenda popup sits outside the sidebar so its fixed panel is not clipped', () => {
  assert.doesNotMatch(html,/<aside id="sidebar"(?:(?!<\/aside>)[\s\S])*?id="today-agenda"/);
  assert.ok(html.indexOf('<section id="today-agenda"')>html.indexOf('</aside>'));
  assert.match(html,/\.today-agenda\{position:fixed;z-index:40/);
  assert.match(html,/#sidebar\{[^}]*overflow:hidden;contain:layout style/);
});

test('the Unscheduled tray keeps its label clear of the gutter and runs the day lines down into the time grid', () => {
  assert.match(html,/\.cal-unscheduled-label\{grid-column:1\/-1;grid-row:1;[^}]*text-align:left\}/,'the label spans its own row across the tray');
  assert.doesNotMatch(html,/\.cal-unscheduled-label\{[^}]*text-align:center\}/,'centered overflow no longer runs the label into the first day column');
  assert.match(html,/\.cal-unscheduled::before\{[^}]*grid-column:2\/-1;grid-row:1\/-1[^}]*background-size:calc\(100% \/ var\(--time-days\)\) 100%[^}]*clip-path:inset\(0 0 0 1px\)/,'day column lines span the full tray height and skip the gutter the label sits on');
  assert.match(html,/\.cal-unscheduled-day\{grid-row:2;border-left:1px solid var\(--line\)/,'day cells sit below the label row');
  assert.match(html,/\.cal-unscheduled-day:nth-of-type\(1\)\{grid-column:2;border-left:0\}/,'the first day starts after the gutter and has no line under the label');
  assert.match(html,/\.cal-unscheduled-day:nth-of-type\(7\)\{grid-column:8\}/,'the seven day cells fill the seven day columns in order');
});

test('quick task time syntax stays available without a permanent preview hint', () => {
  assert.ok(html.includes("const quickTaskPlaceholder='Task @ 09:15-13:40';"),'the placeholder shows the format without the trailing note');
  assert.ok(!html.includes("(time optional)'"),'the optional-time note is not repeated in the placeholder');
  assert.match(html,/todayAddInput.title=quickTaskHelp/);
  assert.match(html,/const hint=quickTaskPreview\(plan\);\s*preview.textContent=hint;\s*preview.hidden=!hint/);
});

test('Calendar follows the visible month or year while scrolling', () => {
  assert.match(html,/\.cal-now-line\{[^}]*border-top:1px dashed var\(--accent\)/);
  assert.doesNotMatch(html,/\.cal-now-line\{background:var\(--now\)/);
  assert.match(html,/function paintMonth\(v,centerKey\)/);
  assert.match(html,/for\(let offset=-10;offset<=10;offset\+\+\)/);
  assert.match(html,/dataset\.calPeriod=calendarKey\(first\)/);
  assert.match(html,/dataset\.calPeriod=year\+'-01-01'/);
  assert.match(html,/panelOffsetAt\(candidate,v\)>anchor/);
  assert.match(html,/heading\.textContent=title/);
  assert.match(html,/body\.addEventListener\('scroll'/);
});

test('calendar conflict clicks highlight peers and existing day drags preserve start time', () => {
  assert.match(html,/block\.classList\.toggle\('conflict',conflicts\.length>0\)/);
  assert.match(html,/conflict-peer/);
  assert.match(html,/targetKey=target\.dataset\.timeDate/);
  assert.match(html,/saveBlock\(key,task,targetKey,next\)/);
  assert.match(html,/beforeCursor: e\.cursor[\s\S]*afterCursor: t\.cursor/);
  assert.match(html,/s = e \? t\.afterCursor : t\.beforeCursor/);
});

test('segmented tracks only cover adjacent visible buttons on the same horizontal run', () => {
  const ctx=vm.createContext({});
  vm.runInContext(section('function workspaceHorizontalRuns(', 'function workspaceNavSelection('),ctx);
  const a={x:0,y:0,w:30,h:28},b={x:34,y:0,w:30,h:28},c={x:68,y:0,w:30,h:28};
  const d={x:0,y:32,w:30,h:28},e={x:34,y:32,w:30,h:28},f={x:150,y:32,w:30,h:28};
  assert.deepEqual(plain(ctx.workspaceHorizontalRuns([a,b,c,d,e,f])),[[a,b,c],[d,e]]);
  assert.deepEqual(plain(ctx.workspaceHorizontalRuns([a,null,b,c])),[[b,c]]);
  assert.deepEqual(plain(ctx.workspaceHorizontalRuns([a,d])),[]);
  assert.deepEqual(plain(ctx.workspaceHorizontalRuns([a])),[]);
  assert.deepEqual(plain(ctx.workspaceRunBounds([a,b,c],98,28)),{x:0,y:0,w:98,h:28});
  assert.equal(ctx.workspaceRunBounds([a,b,c],96,28),null);
  assert.equal(ctx.workspaceRunBounds([{x:-1,y:0,w:30,h:28},b],100,28),null);
  assert.equal(ctx.workspaceRunBounds([d,e],100,59),null);
});

test('side-nav highlight prioritizes real selection or interactive hover without changing control semantics', () => {
  const ctx=vm.createContext({});
  vm.runInContext(section('const wsSelectedSelector=', 'function installWorkspaceControls('),ctx);
  const row=(selectors=[],disabled=false)=>({disabled,matches:selector=>selector.split(',').some(s=>selectors.includes(s))});
  const current=row(['.current']),active=row(['.active']),hover=row(),focus=row(),disabled=row(['.active'],true);
  assert.equal(ctx.workspaceNavSelection([current,active,hover],false,hover,null),current);
  assert.equal(ctx.workspaceNavSelection([current,active,hover],true,hover,null),hover);
  assert.equal(ctx.workspaceNavSelection([current,active,hover],true,null,focus),active);
  assert.equal(ctx.workspaceNavSelection([hover,focus,disabled],true,disabled,focus),focus);
  assert.equal(ctx.workspaceNavSelection([hover,disabled],false,null,null),null);
});

test('single pane split targets activate early and symmetrically', () => {
  const ctx=vm.createContext({});
  vm.runInContext(section('function tabSplitSide(', 'function tabSplitAt('),ctx);
  const pane={left:0,right:1000,top:0,bottom:700,width:1000};
  const right={side:'right',left:542,right:992,top:83,bottom:692};
  assert.equal(ctx.tabSplitSide(pane,540,300,true),'right');
  assert.equal(ctx.tabSplitSide(pane,460,300,true),'left');
  assert.equal(ctx.tabSplitSide(pane,500,300,true),null);
  assert.equal(ctx.tabSplitSide(pane,700,300,false),null);
  assert.equal(ctx.tabSplitSide(pane,700,300,false,right),'right');
  assert.equal(ctx.tabSplitSide(pane,30,300,false,right),'left');
  assert.equal(ctx.tabSplitSide(pane,700,40,true,right),null);
});

test('tab split animation opens from the dragged edge and releases layout on completion', async () => {
  const from={},next={},w={panes:[from,next]},calls=[],classes=new Set();
  const element=()=>({style:{flexBasis:'50%'},animate(frames,options){calls.push({frames,options});return {finished:Promise.resolve(),cancel(){}};}});
  const root={classList:{add:x=>classes.add(x),remove:x=>classes.delete(x)}},views=new Map([[from,{el:element()}],[next,{el:element()}]]);
  const ctx=vm.createContext({workspaceMotion:{matches:true},innerWidth:1000,paneViews:views,$:selector=>selector==='#panes'?root:element(),document:{body:{classList:{contains:()=>false}}},w,from,next});
  vm.runInContext("let currentTabSplitAnimation=null,pendingTabSplitAnimation={w,from,next,side:'right'};"+section('function cancelTabSplitAnimation(', 'function dropTabToSplit('),ctx);
  ctx.animateCompletedTabSplit(w);
  assert.equal(classes.has('tab-split-animating'),true);
  assert.equal(calls[1].frames[0].clipPath,'inset(0 0 0 100%)');assert.equal(calls[1].frames[1].clipPath,'inset(0 0 0 0)');
  assert.equal(calls[1].options.duration,180);assert.equal('flexBasis' in calls[1].frames[0],false);
  await new Promise(resolve=>setImmediate(resolve));assert.equal(classes.has('tab-split-animating'),false);
  vm.runInContext("pendingTabSplitAnimation={w,from,next,side:'left'}",ctx);ctx.animateCompletedTabSplit(w);assert.equal(calls[4].frames[0].clipPath,'inset(0 100% 0 0)');
  await new Promise(resolve=>setImmediate(resolve));
  ctx.workspaceMotion.matches=false;vm.runInContext('pendingTabSplitAnimation={w,from,next}',ctx);ctx.animateCompletedTabSplit(w);assert.equal(calls.length,6);
});

test('menu split actions can create a pane on either side and retain the original focus', () => {
  const original={tabs:['a'],active:'a'},w={panes:[original],splitRatio:.5};
  const ctx=vm.createContext({w,original,workspace:()=>w,currentPane:0,activeNote:()=>({id:'a'}),pane:()=>w.panes[ctx.currentPane],paneViews:new Map(),renderPanes(){},changed(){},structuredClone,uid:()=> 'new',focusPane:index=>{ctx.currentPane=index;}});
  vm.runInContext("let pendingTabSplitAnimation=null;"+section('function splitPane(', 'function closeSplit('),ctx);
  const items=ctx.openSplitMenuItems('a');
  assert.deepEqual(plain(items.map(item=>item.text)),['Open in split left','Open in split right']);
  items[0].run();assert.equal(w.panes[1],original);assert.equal(ctx.currentPane,1);assert.equal(w.panes[0].active,'a');
  assert.equal(vm.runInContext('pendingTabSplitAnimation.side',ctx),'left');
  w.panes=[original];ctx.currentPane=0;ctx.openSplitMenuItems('a')[1].run();
  assert.equal(w.panes[0],original);assert.equal(ctx.currentPane,0);assert.equal(w.panes[1].active,'a');
  assert.equal(vm.runInContext('pendingTabSplitAnimation.side',ctx),'right');
});

test('sidebar files can open a left or right split, and split panes swap in place', () => {
  const notes=[{id:'a',title:'A'},{id:'b',title:'B'}],w={panes:[{tabs:['a'],pinned:[],active:'a',history:['a'],pos:0,fileViews:{x:1}}],splitRatio:.5};
  let rendered=0;
  const ctx=vm.createContext({workspace:()=>w,noteBy:id=>notes.find(n=>n.id===id),folderInTrash:()=>false,normalizePaneTabs:()=>{},clearSelections:()=>{},render:()=>rendered++,changed:()=>{},structuredClone});
  vm.runInContext('let pendingTabSplitAnimation=null;'+section('function openTreeFilesInSplit(', 'let treeFileSplitTarget='),ctx);
  assert.equal(ctx.openTreeFilesInSplit(['b'],{index:0,side:'right'}),true);
  assert.deepEqual(plain(w.panes.map(p=>p.tabs)),[['a'],['b']]);assert.equal(vm.runInContext('pendingTabSplitAnimation.side',ctx),'right');assert.equal(w.splitRatio,.5);
  w.panes=[{tabs:['a'],pinned:[],active:'a',history:['a'],pos:0},{tabs:['c'],pinned:[],active:'c',history:['c'],pos:0}];
  assert.equal(ctx.openTreeFilesInSplit(['b'],{index:0,side:'left'}),true);
  assert.deepEqual(plain(w.panes.map(p=>p.tabs)),[['a','b'],['c']]);
  const swap=vm.createContext({workspace:()=>w,render:()=>{},changed:()=>{},cancelTabSplitAnimation:()=>{}});vm.runInContext('let pendingTabSplitAnimation={};currentPane=1;'+section('function swapPanes(', 'function paneHistoryDestination('),swap);
  swap.swapPanes();assert.deepEqual(plain(w.panes.map(p=>p.tabs)),[['c'],['a','b']]);assert.equal(swap.currentPane,0);assert.equal(vm.runInContext('pendingTabSplitAnimation',swap),null);
  assert.match(html,/function trackTreeFileSplitTarget/);
  assert.match(html,/openTreeFilesInSplit\(ids,target\)/);
  assert.match(html,/function paneAtPoint\(x,y\)/);
  assert.match(html,/document\.addEventListener\('dragenter',trackTreeFileSplitTarget,true\)/);
  assert.match(html,/const target=treeFileSplitAt\(event\.clientX,event\.clientY\)\|\|treeFileSplitTarget/);
  assert.match(html,/function treeFileSplitAt\(x,y\)\{[^}]*panes\.length===1\)return tabSplitAt/);
  assert.match(html,/dropEffect='move';showTabSplitTarget\(target\)/);
  assert.match(html,/\{text:'Close to the left',disabled:!left\.length/);
  assert.match(html,/Swap panes/);
});

test('Alt-click opens note links in the other split without replacing the current note', () => {
  const notes=[{id:'a'},{id:'b'}],w={panes:[{tabs:['a'],active:'a'}]};let split=null,opened=null,cx=0;
  const ctx=vm.createContext({workspace:()=>w,noteBy:id=>notes.find(n=>n.id===id),quietNoteAvailable:()=>true,resolveWikiLink:()=>({note:null}),isMediaFile:()=>false,splitPane:(id,side)=>split={id,side},openNote:(id,pane)=>opened={id,pane},get currentPane(){return cx;}});
  vm.runInContext(section('function navigationNote(', 'function openNavigation('),ctx);
  assert.equal(ctx.openNavigationInSplit({id:'b'}),true);assert.deepEqual(split,{id:'b',side:'right'});
  w.panes.push({tabs:['c'],active:'c'});cx=0;assert.equal(ctx.openNavigationInSplit({id:'b'}),true);assert.deepEqual(opened,{id:'b',pane:1});
  assert.match(html,/if\(e\.altKey&&openNavigationInSplit\(nav\)\)return;/);
  assert.match(html,/Open link in split/);assert.match(html,/Open link in other split/);
});

test('file trees use the shared animated navigation pill in Files, Trash and Archive', () => {
  assert.match(html,/\['#tree','\.tree-row',true\]/);
  assert.match(html,/group\.id==='tree'/);
  assert.match(html,/#tree \.tree-row\.ws-nav-overlay\{background:transparent!important/);
  assert.match(html,/group\.matches\('#menu,#slash-menu,#tree'\)/);
});

test('image toolbar stays readable when images shrink and stays inside the pane', () => {
  assert.match(html,/\.media-tools\{width:max-content;[^}]*flex-wrap:wrap;/);
  assert.match(html,/\.media-tools button\{flex:0 0 auto;white-space:nowrap;overflow-wrap:normal;word-break:normal;min-width:max-content\}/);
  const ctx=vm.createContext({});vm.runInContext(section('function mediaToolbarLeft(', 'function positionMediaTools('),ctx);
  assert.equal(ctx.mediaToolbarLeft(300,100,220,240,900),-56);
  assert.equal(ctx.mediaToolbarLeft(800,100,220,240,900),-124);
  assert.equal(ctx.mediaToolbarLeft(300,500,220,240,900),276);
  assert.equal(ctx.mediaToolbarLeft(245,100,220,240,900),-1);
});

test('scratchpad movement is clamped to its home pane even when it is resized', () => {
  const ctx=vm.createContext({});vm.runInContext(section('function scratchpadPosition(', 'function wireScratchpadMove('),ctx);
  assert.deepEqual(plain(ctx.scratchpadPosition(-40,900,1000,700,680,480)),{x:0,y:220});
  assert.deepEqual(plain(ctx.scratchpadPosition(300,200,200,100,240,160)),{x:0,y:0});
  assert.deepEqual(plain(ctx.scratchpadPosition(100,90,1000,700,680,480)),{x:100,y:90});
});

test('Focus view controls both former app-wide effects and removes legacy preferences', () => {
  const prefs={focusMode:true,adaptiveInterface:true,paragraphSpotlight:true,stickyNoteHeadings:true};
  const classes=new Map(),ctx=vm.createContext({settings:()=>prefs,document:{body:{classList:{toggle:(key,value)=>classes.set(key,value)}}},writingFocusPane:null});
  vm.runInContext(section('function applyQuietDesignSettings(', 'function appearanceSettingsHTML('),ctx);
  ctx.applyQuietDesignSettings();
  assert.equal(classes.get('adaptive-interface'),false);
  assert.equal(classes.get('paragraph-spotlight'),false);
  assert.equal(classes.has('sticky-headings'),false);
  assert.equal('stickyNoteHeadings' in prefs,false);
  assert.equal('focusMode' in prefs,false);
  assert.equal('adaptiveInterface' in prefs,false);
  assert.equal('paragraphSpotlight' in prefs,false);
  ctx.writingFocusPane={};
  ctx.applyQuietDesignSettings();
  assert.equal(classes.get('adaptive-interface'),true);
  assert.equal(classes.get('paragraph-spotlight'),true);
});

test('rendered markdown tables keep native table layout and subtle cell borders', () => {
  assert.match(html,/\.editor table :is\(th,td\),\.canvas-markdown-content table :is\(th,td\)\{border:1px solid var\(--line\);background:transparent/);
  assert.match(html,/\.source-editor \.md-table-preview table\{width:auto;min-width:0;max-width:100%\}/);
  assert.match(html,/\.canvas-text-preview table\{display:table;/);
  const ctx=vm.createContext({});vm.runInContext(scripts.find(m=>m[1].includes('data-vendor="marked"'))[2],ctx);
  const markup=ctx.marked.parse('| Topic | Value |\n| :--- | ---: |\n| **A** | 12 |');assert.match(markup,/<thead>[\s\S]*<tbody>/);assert.match(markup,/<td[^>]*><strong>A<\/strong><\/td>/);assert.match(markup,/align="right"/);
});

test('image wrapping supports wider images, edge snapping and flexible offsets', () => {
  const ctx=vm.createContext({});vm.runInContext(section('function validImageTextWrap(', 'const IMAGE_ROW_LIMIT='),ctx);
  const left=ctx.imageWrapAt(1000,700,100),right=ctx.imageWrapAt(1000,200,600),edge=ctx.imageWrapAt(1000,700,200,true);
  assert.equal(left.width,.66);assert.equal(left.side,'left');assert.equal(right.side,'right');assert.ok(Math.abs(right.offset-.2)<1e-8);assert.equal(edge.offset,0);assert.equal(ctx.validImageTextWrap({side:'left',width:.7,offset:.19}),true);assert.equal(ctx.validImageTextWrap({side:'left',width:.7,offset:.21}),false);
  const small=ctx.imageWrapAt(300,500,0);assert.ok(300*small.width<=150);assert.match(ctx.imageTextWrapStyle(edge),/max\(12px, 0%\)/);assert.match(ctx.imageTextWrapStyle(edge),/18px/);
  assert.equal(ctx.imageWrapAt(1000,200,410,false,'left').side,'left');assert.equal(ctx.imageWrapAt(1000,200,470,false,'left').side,'right');
});

test('live wrap drag shows a real temporary image in text and commits only on drop', async () => {
  const classes=new Set(),handlers={},target={nodeType:1,isConnected:true,contains:()=>true,getBoundingClientRect:()=>({left:0,width:800,top:0,bottom:400}),normalize(){}},wrapper={style:{cssText:'width:25%'},isConnected:true,classList:{add:key=>classes.add(key),remove:(...keys)=>keys.forEach(key=>classes.delete(key)),toggle:(key,on)=>on?classes.add(key):classes.delete(key)}};let figure=null,commits=0,source='Original source',anchors=0;
  function element(tag){return {tag,style:{},dataset:{},children:[],append(el){this.children.push(el);},setAttribute(){},remove(){if(figure===this)figure=null;this.parentNode=null;this.isConnected=false;}};}
  const media={querySelector:q=>q==='img'?{src:'blob:test',naturalWidth:400,naturalHeight:200}:null,closest:()=>wrapper};
  const root={closest:()=>null,contains:()=>true,classList:{remove(){}},addEventListener:(event,fn)=>handlers[event]=fn,removeEventListener(){}};
  const engine={model:{},isReadOnly:()=>false,source:()=>source,imageWrapTarget:()=>target,imageWrapAnchor:()=>{anchors++;return 7;},sourceRange:()=>({startContainer:target,insertNode(el){figure=el;el.parentNode=target;el.isConnected=true;}}),wrapImage(_drag,block,wrap,_incoming,at){commits++;assert.equal(block,target);assert.equal(at,7);assert.ok(wrap.width>0);}};
  const ctx=vm.createContext({root,engine,drag:{engine,item:{media,block:target},width:200,height:100,grabOffset:50,source},getComputedStyle:()=>({lineHeight:'24px'}),document:{createElement:element,body:{append(){throw Error('No floating gray overlay should appear');}},addEventListener(){},removeEventListener(){}},window:{addEventListener(){},removeEventListener(){}},URL:{revokeObjectURL(){}}});
  vm.runInContext(section('function validImageTextWrap(', 'const IMAGE_ROW_LIMIT=')+section('let imageRowDrag=null;', 'function sourceImageRowHTML(')+'\nimageRowDrag=drag;wireImageRowInteractions(root,engine);',ctx);
  const event={target,clientX:120,clientY:70,shiftKey:false,dataTransfer:{items:[],dropEffect:''},preventDefault(){},stopImmediatePropagation(){}};
  handlers.dragover(event);assert.equal(figure.className,'image-wrap-preview');assert.equal(figure.dataset.mdPreview,'');assert.equal(figure.children[0].src,'blob:test');assert.equal(figure.children[0].style.aspectRatio,'2');assert.equal(commits,0);assert.equal(source,'Original source');
  const first=figure;assert.ok(classes.has('image-wrap-source-hidden'));event.clientX=620;handlers.dragover(event);assert.equal(figure,first);assert.equal(anchors,1);assert.match(figure.style.cssText,/--wrap-side:right/);assert.equal(commits,0);
  await handlers.drop(event);assert.equal(figure,null);assert.equal(commits,1);assert.equal(classes.size,0);assert.equal(wrapper.style.cssText,'width:25%');assert.match(html,/setDragImage\(ghost,0,0\)/);
});

test('marginalia leaves the document body and follows anchored text through edits and moves', () => {
  let id=0;const ctx=vm.createContext({uid:()=>String(++id)});vm.runInContext(section('function codeFenceLine(', 'function literalCodeFenceLength(')+section('function marginNotes(', 'function setSourceNote('),ctx);
  const source='Intro\n\n> [!margin] Remember this\n\nImportant paragraph\n\nEnd\n```md\n> [!margin] literal\n```';
  const migrated=ctx.migrateLegacyMarginalia(source);assert.equal(migrated.changed,true);assert.equal(migrated.notes.length,1);assert.equal(migrated.source,'Intro\n\nImportant paragraph\n\nEnd\n```md\n> [!margin] literal\n```');
  let text=migrated.source,notes=migrated.notes;assert.equal(text.slice(notes[0].from,notes[0].to),'Important paragraph');
  let next='Added section\n\n'+text;notes=ctx.rebaseMarginNotes(notes,text,next);text=next;assert.equal(text.slice(notes[0].from,notes[0].to),'Important paragraph');
  next=text.replace('Added section\n\nIntro\n\n','');notes=ctx.rebaseMarginNotes(notes,text,next);text=next;assert.equal(notes[0].from,0);assert.equal(text.slice(notes[0].from,notes[0].to),'Important paragraph');
  next=text.replace('Important paragraph\n\n','')+'\n\nImportant paragraph';notes=ctx.rebaseMarginNotes(notes,text,next);text=next;assert.equal(text.slice(notes[0].from,notes[0].to),'Important paragraph');
  next=text.replace('Important paragraph','');notes=ctx.rebaseMarginNotes(notes,text,next);assert.equal(notes[0].orphaned,true);assert.equal(notes[0].text,'Remember this');
  const pasted=next+'\nImportant paragraph',restored=ctx.rebaseMarginNotes(notes,next,pasted);assert.equal(restored[0].orphaned,false);assert.equal(pasted.slice(restored[0].from,restored[0].to),'Important paragraph');
  assert.match(ctx.markdownWithMarginalia(migrated.source,migrated.notes),/> \[!margin\] Remember this\n\nImportant paragraph/);
});

test('side rail annotations follow document coordinates without overlapping and search count can wrap', () => {
  const ctx=vm.createContext({});vm.runInContext(section('function marginaliaLayout(', 'function wireMarginaliaRail('),ctx);
  const result=ctx.marginaliaLayout([{y:110,from:5,height:35},{y:115,from:8,height:50},{y:240,from:12,height:25}]);assert.deepEqual(plain(result).map(r=>r.top),[110,155,240]);
  assert.match(html,/host\.append\(rail\)/);assert.match(html,/\.search-options\{flex-wrap:wrap;gap:6px 10px\}/);assert.match(html,/#search-count\{margin-left:auto;white-space:nowrap/);
});

test('empty folder cleanup never selects folders containing files, Trash or unselected children', () => {
  const ctx=vm.createContext({});vm.runInContext(section('function emptyFolderCandidates(', 'function createFolder('),ctx);
  const w={archiveFolder:'archive',notes:[{folder:'occupied',deleted:1}],folders:[{id:'parent',parent:null},{id:'child',parent:'parent'},{id:'other',parent:'parent'},{id:'occupied',parent:null},{id:'archive',parent:null},{id:'trashed',parent:'occupied',deleted:1}]};
  assert.deepEqual(plain(ctx.emptyFolderCandidates(w)).map(f=>f.id),['parent','child','other']);
  assert.deepEqual(plain(ctx.emptyFolderRoots(w,new Set(['parent','child']))),['child']);
  assert.deepEqual(plain(ctx.emptyFolderRoots(w,new Set(['parent','child','other','occupied','archive']))),['parent']);
});

test('file conflicts detect sibling and batch collisions and reserve unique case-insensitive names', () => {
  const ctx=vm.createContext({wikiKey:s=>String(s||'').toLowerCase()});vm.runInContext(section('function availableFileTitle(', 'function fileConflictDialog('),ctx);
  const existing={id:'old',title:'Study',folder:'to'},a={id:'a',title:'study',folder:'from'},b={id:'b',title:'Study',folder:'another'},c={id:'c',title:'fresh',folder:'from'},d={id:'d',title:'FRESH',folder:'another'},w={notes:[existing,a,b,c,d]};
  const rows=ctx.fileMoveConflicts(w,[a,b,c,d],'to');assert.deepEqual(plain(rows).map(r=>[r.file.id,r.existing?.id||null]),[['a','old'],['b','old'],['d',null]]);
  assert.equal(ctx.availableFileTitle('Study',new Set(['study','study (2)'])),'Study (3)');
  existing.deleted=1;assert.deepEqual(plain(ctx.fileMoveConflicts(w,[a,b],'to')).map(r=>[r.file.id,r.existing]),[['b',null]]);
});

test('move conflicts skip, rename and replace without losing incoming file identities', async () => {
  const old={id:'old',title:'Replace',folder:'to'},a={id:'a',title:'Replace',folder:'from'},b={id:'b',title:'Rename',folder:'from'},c={id:'c',title:'Skip',folder:'from'},w={notes:[old,a,b,c,{id:'old-b',title:'Rename',folder:'to'},{id:'old-c',title:'Skip',folder:'to'}],folders:[{id:'to'}],assets:{}};
  const ctx=vm.createContext({workspace:()=>w,wikiKey:s=>String(s||'').toLowerCase(),isMediaFile:()=>false,folderInTrash:()=>false,flushPendingNoteHTML:()=>{},prepareTrashLinkOwners:async()=>[],trashNotes:ids=>w.notes.filter(n=>ids.includes(n.id)).forEach(n=>n.deleted=1),captureWikiReferences:()=>[],maintainWikiReferences:()=>{},updateTitles:()=>{},clearSelections:()=>{},changed:()=>{},renderTree:()=>{},flash:()=>{}});
  vm.runInContext(section('function availableFileTitle(', 'function fileConflictDialog(')+section('async function moveFilesWithConflicts(', 'function moveDialog('),ctx);
  ctx.fileConflictDialog=async rows=>new Map(rows.map(r=>[r.file.id,{action:{a:'replace',b:'rename',c:'skip'}[r.file.id],existing:r.existing}]));
  assert.equal(await ctx.moveFilesWithConflicts(w,[a,b,c],'to'),true);assert.equal(old.deleted,1);assert.equal(a.folder,'to');assert.equal(a.title,'Replace');assert.equal(b.title,'Rename (2)');assert.equal(b.folder,'to');assert.equal(c.folder,'from');
});

test('closing a tab captures the current selection even when focus is on its close button', () => {
  let saved;const ctx=vm.createContext({sourceHash:source=>source,updateResumePosition:(_view,change)=>saved=change});vm.runInContext(section('function capturePanePosition(', 'function restorePanePosition('),ctx);
  ctx.capturePanePosition({engine:{isReadOnly:()=>false,source:()=>'source',selection:()=>({from:112,to:122})},scroll:{scrollTop:812,scrollLeft:17}});
  assert.deepEqual(plain(saved),{top:812,left:17,selection:{from:112,to:122},caret:122,sourceKey:'source'});
  assert.match(html,/if\(ids.includes\(p.active\)\)\{const view=paneViews.get\(p\);if\(view\)\{capturePanePosition\(view,true\);flushResumePositions\(\);\}\}/);
});

test('custom visual calendar start folds only unused early hours and preserves scheduled blocks', () => {
  const ctx=vm.createContext({settings:()=>({calendarDayStart:360}),validCalendarTimeBlock:r=>!!r&&r.start>=0&&r.end<=1440&&r.end>r.start});vm.runInContext(section('function calendarDayStart(', 'function mountCalendarTimeline('),ctx);
  assert.equal(ctx.calendarDayStart(),360);assert.equal(ctx.calendarDayStart(1440),null);
  const scale=ctx.calendarTimelineScale({start:480,end:1020},[{timeBlock:{start:120,end:180}}],false,360);
  assert.deepEqual(plain(scale.folded).map(r=>[r.start,r.end]),[[0,120],[180,360]]);
  assert.equal(scale.top(180)-scale.top(120),52);assert.ok(Math.abs(scale.minute(scale.top(540))-540)<1e-8);
  assert.equal(ctx.calendarTimelineScale({start:480,end:1020},[],false,null).folded.length,0);
});

test('task splitting preserves duration, color, original reminder and subtasks', () => {
  const key='2026-11-27',w={calendar:{days:{[key]:[{id:'a',text:'Study',depth:0,done:false,color:'blue',reminder:{at:123},timeBlock:{start:480,end:600}},{id:'child',text:'Review',depth:1},{id:'other',text:'Other',depth:0}]}}};
  const ctx=vm.createContext({structuredClone,calendarManageSnapshot:w=>structuredClone(w.calendar),calendarTasks:(key,w)=>structuredClone(w.calendar.days[key]),validCalendarTimeBlock:r=>!!r&&r.start>=0&&r.end<=1440&&r.end>r.start,writeCalendarDay:(key,tasks,w)=>w.calendar.days[key]=tasks,calendarSubtreeEnd:(tasks,i)=>i+1+(tasks[i+1]?.depth>tasks[i].depth?1:0)});
  vm.runInContext(section('function calendarSplitPlan(', 'function calendarSplitDialog('),ctx);
  const plan=ctx.calendarSplitPlan(w,key,'a',540,'second'),rows=plan.after.days[key];assert.deepEqual(rows.map(row=>row.id),['a','child','second','other']);assert.deepEqual(plain(rows[0].timeBlock),{start:480,end:540});assert.deepEqual(plain(rows[2].timeBlock),{start:540,end:600});assert.equal(rows[2].color,'blue');assert.equal(rows[2].reminder,undefined);assert.equal(rows[0].reminder.at,123);assert.equal(w.calendar.days[key][0].timeBlock.end,600);assert.equal(ctx.calendarSplitPlan(w,key,'a',600,'second'),null);
});

test('subtask steps stay collapsed under their parent until expanded and report progress', () => {
  const ctx=vm.createContext({});
  vm.runInContext(section('function calendarSubtreeEnd(','function moveUnfinishedCalendarTasks('),ctx);
  const w={},tasks=[{id:'p',depth:0,text:'Study linear algebra',done:false},{id:'a',depth:1,text:'Review eigenvectors'},{id:'b',depth:1,text:'Solve five problems',done:true},{id:'n',depth:0,text:'Next task'}];
  assert.deepEqual(plain(ctx.calendarStepStats(tasks,0)),{total:2,done:1});
  assert.deepEqual([...ctx.calendarHiddenSteps(tasks,w)],['a','b']);
  ctx.calendarStepState(w).add('p');
  assert.deepEqual([...ctx.calendarHiddenSteps(tasks,w)],[]);
  assert.equal(ctx.calendarStepExpanded(w,'p'),true);
  assert.deepEqual(plain(ctx.calendarStepStats(tasks,3)),{total:0,done:0});
});

test('workload warning compares planned blocks with the hours set aside for work', () => {
  const key='2026-11-27',weekend='2026-11-28';
  const ctx=vm.createContext({
    settings:()=>({capacity:{enabled:false,breakMinutes:30,bufferMinutes:5}}),
    workingHours:()=>({enabled:true,start:540,end:1020,days:[1,2,3,4,5]}),
    calendarDate:value=>new Date(value+'T12:00:00'),
    validCalendarTimeBlock:r=>!!r&&r.end>r.start,
    calendarTimeTasks:()=>[{timeBlock:{start:540,end:1020}}]
  });
  vm.runInContext(section('function capacitySettings(','function appendWorkloadWarning('),ctx);
  const full=ctx.calendarWorkload({},key);assert.equal(full.applicable,true);assert.equal(full.available,480);assert.equal(full.remaining,0);
  ctx.calendarTimeTasks=()=>[{timeBlock:{start:480,end:1020}}];
  const over=ctx.calendarWorkload({},key);assert.equal(over.remaining,-60);assert.equal(over.planned,540);
  ctx.calendarTimeTasks=()=>[{timeBlock:{start:540,end:1020}}];
  assert.equal(ctx.calendarWorkload({},weekend).applicable,false);
});

test('calendar cleanup keeps a selected parent and its steps together', () => {
  const tasks=[{id:'p',depth:0},{id:'a',depth:1},{id:'b',depth:1},{id:'n',depth:0}],ctx=vm.createContext({});
  vm.runInContext(section('function calendarManagePartition(','function calendarManageCleanupPlan('),ctx);
  const {kept,moving}=ctx.calendarManagePartition(tasks,new Set(['p']));
  assert.deepEqual(plain(kept.map(t=>t.id)),['n']);
  assert.deepEqual(plain(moving.map(t=>t.id)),['p','a','b']);
});

test('steps never carry their own time block, color or reminder', () => {
  const tasks=[{id:'p',text:'Study',depth:0},{id:'s',text:'Review',depth:1},{id:'n',text:'Next',depth:0}],day={blocks:{p:{start:540,end:600},s:{start:600,end:660}},reminders:{s:{at:1}},colors:{s:'#F1B5B8'}};
  const ctx=vm.createContext({readCalendarDayRecord:()=>({tasks:structuredClone(tasks)}),validTaskColor:c=>typeof c==='string',validCalendarTimeBlock:r=>!!r&&r.end>r.start,validTaskReminder:r=>!!r,structuredClone,copyTaskReminder:v=>v});
  vm.runInContext(section('function calendarDayTaskCopies(','const calendarOpenCountCache'),ctx);
  const rows=ctx.calendarDayTaskCopies(day);
  assert.deepEqual(plain(rows[0].timeBlock),{start:540,end:600});
  assert.equal(rows[1].timeBlock,undefined);assert.equal(rows[1].reminder,undefined);assert.equal(rows[1].color,undefined);
});

test('moving a parent task carries its steps into the destination day', () => {
  const from='2026-11-27',to='2026-11-28',w={calendar:{days:{[from]:[{id:'p',text:'Study',depth:0},{id:'c1',text:'Review',depth:1},{id:'c2',text:'Solve',depth:1},{id:'n',text:'Next',depth:0}],[to]:[{id:'x',text:'Existing',depth:0}]},repeats:[]}};
  const subtree=(tasks,index)=>{let end=index+1;while(end<tasks.length&&tasks[end].depth>tasks[index].depth)end++;return end;};
  const ctx=vm.createContext({structuredClone,validCalendarKey:k=>/^\d{4}-\d{2}-\d{2}$/.test(k),workspace:()=>w,calendarTasks:k=>structuredClone(w.calendar.days[k]||[]),calendarRepeats:()=>[],calendarSubtreeEnd:subtree,calendarBlockId:t=>t.rule?'repeat:'+t.id:t.id,uid:()=>'new',validCalendarTimeBlock:r=>!!r&&r.end>r.start,validTaskReminder:()=>false,copyTaskReminder:v=>v,writeCalendarDay:(k,tasks)=>{w.calendar.days[k]=tasks;},changed(){},refreshCalendarViews(){},flash(){},$:()=>({append(){},hidden:false}),calButton:()=>({text:'Undo'}),setTimeout:()=>0,calendarDate:()=>new Date()});
  vm.runInContext(section('function calendarMoveSnapshot(','function calendarMoveDialog('),ctx);
  assert.equal(ctx.calendarMoveTasks(w,from,to,new Set(['p'])),true);
  assert.deepEqual(plain(w.calendar.days[from].map(t=>t.id)),['n']);
  assert.deepEqual(plain(w.calendar.days[to].map(t=>[t.id,t.depth])),[['x',0],['p',0],['c1',1],['c2',1]]);
});

test('deleting a parent task takes its steps with it and undo restores both', () => {
  const key='2026-11-27',w={calendar:{days:{[key]:[{id:'p',text:'Study',depth:0},{id:'c1',text:'Review',depth:1},{id:'c2',text:'Solve',depth:1},{id:'n',text:'Next',depth:0}]}}};
  const toast={buttons:[],append(button){this.buttons.push(button);}};
  const subtree=(tasks,index)=>{let end=index+1;while(end<tasks.length&&tasks[end].depth>tasks[index].depth)end++;return end;};
  const ctx=vm.createContext({structuredClone,workspace:()=>w,calendarTasks:k=>structuredClone(w.calendar.days[k]),calendarSubtreeEnd:subtree,storeCalendarTasks:(k,tasks)=>{w.calendar.days[k]=tasks;},changed(){},refreshCalendarViews(){},flash(){},$:()=>toast,calButton:(text,run)=>({text,run}),setTimeout:()=>0});
  vm.runInContext(section('function deleteCalendarTask(','function addCalendarStep('),ctx);
  assert.equal(ctx.deleteCalendarTask(w,key,w.calendar.days[key][0]),true);
  assert.deepEqual(w.calendar.days[key].map(t=>t.id),['n']);
  toast.buttons.at(-1).run();
  assert.deepEqual(w.calendar.days[key].map(t=>t.id),['p','c1','c2','n']);
});

test('splitting a recurring block changes only its chosen occurrence', () => {
  const key='2026-11-27',task={id:'r',text:'Repeat',depth:0,rule:{id:'r'},timeBlock:{start:480,end:600}},w={calendar:{repeats:[{id:'r',schedule:{start:480,end:600}}],days:{}}};
  const ctx=vm.createContext({structuredClone,calendarManageSnapshot:w=>structuredClone(w.calendar),calendarTasks:()=>[],calendarTaskFor:()=>structuredClone(task),validCalendarTimeBlock:r=>!!r&&r.end>r.start,writeCalendarDay:(key,tasks,w)=>w.calendar.days[key]={tasks}});vm.runInContext(section('function calendarSplitPlan(', 'function calendarSplitDialog('),ctx);
  const plan=ctx.calendarSplitPlan(w,key,'repeat:r',540,'new');assert.deepEqual(plain(plan.after.days[key].blocks['repeat:r']),{start:480,end:540});assert.deepEqual(plain(plan.after.days[key].tasks[0].timeBlock),{start:540,end:600});assert.deepEqual(plan.after.repeats,w.calendar.repeats);assert.deepEqual(w.calendar.days,{});
});

test('Canvas culls distant connections but keeps edges that cross the current viewport', () => {
  const ctx=vm.createContext({});vm.runInContext(section('function canvasViewportBounds(', 'function mountCanvas('),ctx);
  const viewport=ctx.canvasViewportBounds({x:0,y:0,zoom:1},800,600,100),box=(x,y)=>({x,y,w:100,h:100});
  assert.equal(ctx.canvasConnectionNear(box(-1000,0),box(1000,0),viewport),true);
  assert.equal(ctx.canvasConnectionNear(box(900,900),box(1200,1000),viewport),false);
  assert.equal(ctx.canvasBoundsContain(ctx.canvasViewportBounds({x:0,y:0,zoom:1},800,600,400),viewport),true);
});

test('menus flip above anchors and clamp to narrow viewports', () => {
  const ctx=vm.createContext({});vm.runInContext(section('function menuViewportPosition(', 'let currentMenuAnchor='),ctx);
  assert.deepEqual(plain(ctx.menuViewportPosition({left:760,top:560,bottom:580},240,180,800,600)),{left:554,top:376});
  assert.deepEqual(plain(ctx.menuViewportPosition({left:0,top:0,bottom:20},180,120,200,200)),{left:6,top:24});
});

test('only the active checklist line hides its rendered checkbox on screen', () => {
  assert.match(html, /@media screen\s*\{\.source-editor \.md-task-line\.md-inline-active>input\[data-task-pos\]\{display:none\}\}/);
  assert.match(html, /<input data-md-preview contenteditable="false" type="checkbox" aria-label="Checklist item" data-task-pos=/);
});

test('checklist conversion preserves checked items, indentation and selection', () => {
  const ctx=editorHelpers(), source='Alpha\n  - [x] Beta\n3. Gamma';
  const result=ctx.noteListConversion(source,{from:0,to:source.length},'checklist');
  assert.equal(result.text,'- [ ] Alpha\n  - [x] Beta\n- [ ] Gamma');
  assert.equal(result.text.slice(result.selection.from,result.selection.to),'Alpha\n  - [x] Beta\n- [ ] Gamma');
});

test('list and block formatting toggles off when applied twice', () => {
  const ctx=editorHelpers();
  const convert=(source,kind)=>{const from=source.indexOf('word');return ctx.noteListConversion(source,{from,to:from+4},kind).text;};
  assert.equal(convert('word',false),'- word');
  assert.equal(convert('- word',false),'word');
  assert.equal(convert('word',true),'1. word');
  assert.equal(convert('1. word',true),'word');
  assert.equal(convert('word','checklist'),'- [ ] word');
  assert.equal(convert('- [ ] word','checklist'),'word');
  assert.equal(convert('- [x] word','checklist'),'word');
  assert.equal(ctx.clearNoteInlineMarkdown('plain **bold** and `code`'),'plain bold and code');
  assert.equal(ctx.clearNoteFormattingMarkdown('# Heading\n- item\n> quote'),'Heading\nitem\nquote');
});

test('archive moves folder subtrees and selected files in and out without deletion', () => {
  const w={folders:[{id:'parent',parent:null},{id:'child',parent:'parent'}],notes:[{id:'inside',folder:'child'},{id:'loose',folder:null}]};
  const ctx=vm.createContext({workspace:()=>w,workspaceIndex:()=>({foldersById:new Map(w.folders.map(f=>[f.id,f]))}),uid:()=> 'archive',invalidateWorkspaceIndex:()=>{},changed:()=>{},captureWikiReferences:()=>[],maintainWikiReferences:()=>{},folderInTrash:()=>false,noteBy:id=>w.notes.find(n=>n.id===id),quietSidebarFolders:new WeakMap(),clearSelections:()=>{},renderTree:()=>{}});
  vm.runInContext(section('function sidebarFocusStorageKey(', 'function activeSidebarFocus(')+section('function descendants(', "$('#archive-nav').onclick"),ctx);
  ctx.moveArchiveItems(['loose'],['parent','child'],true);
  assert.equal(w.archiveFolder,'archive');assert.equal(w.folders[0].parent,'archive');assert.equal(w.folders[1].parent,'parent');
  assert.equal(ctx.inArchive('child'),true);assert.equal(w.notes[1].folder,'archive');
  ctx.moveArchiveItems(['loose'],['parent'],false);
  assert.equal(ctx.inArchive('child'),false);assert.equal(w.notes[1].folder,null);assert.equal(w.notes[0].folder,'child');
});

test('cross-tree drags route Files, Archive and Trash payloads to the drop destination', async () => {
  const batch='batch1';
  const w={id:'w',archiveFolder:'archive',folders:[
    {id:'archive',name:'Archive',parent:null},
    {id:'archSub',name:'ArchSub',parent:'archive'},
    {id:'filesFolder',name:'FilesFolder',parent:null},
    {id:'ffChild',name:'Child',parent:'filesFolder'},
    {id:'trashFolder',name:'Old',parent:null,deleted:111,trashBatch:batch},
    {id:'trashChild',name:'Kid',parent:'trashFolder',deleted:111,trashBatch:batch},
  ],notes:[
    {id:'a',title:'A',folder:'archSub'},
    {id:'b',title:'B',folder:null},
    {id:'t',title:'T',folder:'filesFolder',deleted:222},
    {id:'inside',title:'Inside',folder:'trashChild',deleted:111,trashBatch:batch},
  ]};
  const trashedNotes=[],trashedFolders=[];
  const folderInTrash=id=>{const byId=new Map(w.folders.map(f=>[f.id,f]));let cur=id;const seen=new Set();while(cur&&!seen.has(cur)){seen.add(cur);const f=byId.get(cur);if(!f)return false;if(f.deleted)return true;cur=f.parent;}return false;};
  const ctx=vm.createContext({workspace:()=>w,workspaceIndex:()=>({foldersById:new Map(w.folders.map(f=>[f.id,f]))}),uid:()=> 'archive',invalidateWorkspaceIndex:()=>{},changed:()=>{},captureWikiReferences:()=>[],maintainWikiReferences:()=>{},folderInTrash,noteBy:id=>w.notes.find(n=>n.id===id),quietSidebarFolders:new WeakMap(),clearSelections:()=>{},renderTree:()=>{},render:()=>{},flash:()=>{},restoreTrashLinks:()=>{},deletionHistories:new Map(),confirmTrashRestore:(_w,_ids,commit)=>commit(),moveFilesWithConflicts:async (_w,files,dest)=>{for(const n of files)if(!n.deleted)n.folder=dest;return true;},trashNotes:ids=>trashedNotes.push([...ids]),trashWorkspaceFolders:ids=>trashedFolders.push([...ids]),quietIncomingLinks:async()=>({hits:[],incomplete:true}),wsLoadMany:async()=>{},wsLazy:new WeakSet(),isMediaFile:()=>false,isCanvasFile:()=>false,setTimeout,clearTimeout,dragFolder:null,dragIds:[],archiveMode:false,trashMode:false,flushPendingNoteHTML:()=>{},plainText:html=>String(html||'').replace(/<[^>]*>/g,' '),detachTrashLinks:()=>{},purgeTrashLinks:()=>{},favoriteItems:ww=>ww.favorites||[],sourceHistory:new Map(),notePositions:()=>new Map(),dirtyResumeWorkspaces:new Set(),flushResumePositions:()=>{},noteAssetIds:()=>new Set(),pdfEngine:{forget:async()=>{}},collapseEmptyPanes:()=>{}});
  vm.runInContext(section('function descendants(', "$('#archive-nav').onclick")+section('function restoreWorkspaceFolders(', 'function restoreTrashedNotes(')+section('function restoreTrashedNotes(', 'function confirmTrashRestore(')+section('let dragFromTrash=false', 'for(const [button,kind]'),ctx);
  await ctx.trashTreeDragPayload({ids:['a','t']});assert.deepEqual(trashedNotes,[['a']]);
  await ctx.trashTreeDragPayload({ids:[],folder:'filesFolder'});assert.deepEqual(trashedFolders,[['filesFolder']]);
  await ctx.moveTreeDragPayload({ids:[],folder:'archSub'},null);assert.equal(w.folders.find(f=>f.id==='archSub').parent,null);
  await ctx.moveTreeDragPayload({ids:['b'],folder:null},'archSub');assert.equal(w.notes.find(n=>n.id==='b').folder,'archSub');
  await ctx.moveTreeDragPayload({ids:['b'],folder:null},'archive');assert.equal(w.notes.find(n=>n.id==='b').folder,'archive');
  await ctx.moveTreeDragPayload({ids:['a'],folder:null},null);assert.equal(w.notes.find(n=>n.id==='a').folder,null);
  await ctx.moveTreeDragPayload({ids:['t'],folder:null},'filesFolder');const restored=w.notes.find(n=>n.id==='t');assert.equal(restored.deleted,0);assert.equal(restored.folder,'filesFolder');
  await ctx.moveTreeDragPayload({ids:[],folder:'trashFolder'},'archive');const old=w.folders.find(f=>f.id==='trashFolder');assert.equal(old.deleted,0);assert.equal(old.parent,'archive');assert.equal(w.folders.find(f=>f.id==='trashChild').deleted,0);assert.equal(w.notes.find(n=>n.id==='inside').deleted,0);
  assert.equal(await ctx.moveTreeDragPayload({ids:[],folder:'filesFolder'},'ffChild'),false);assert.equal(w.folders.find(f=>f.id==='filesFolder').parent,null);
  assert.equal(await ctx.moveTreeDragPayload({ids:[],folder:'archive'},null),false);
});

test('Files, Trash and Archive select distinct trees without toggling off', () => {
  assert.match(html, /<div id="search-box">/);
  assert.match(html, /<div class="search-tree-actions"[^>]*><button id="files-nav"[^>]*>Files<\/button><button id="trash-toggle"[^>]*>Trash<\/button><button id="archive-nav"[^>]*>Archive<\/button>/);
  const w={folders:[],notes:[]},controls=new Map();
  const ctx=vm.createContext({workspace:()=>w,workspaceIndex:()=>({foldersById:new Map(w.folders.map(f=>[f.id,f]))}),uid:()=> 'archive',invalidateWorkspaceIndex:()=>{},changed:()=>{},quietSidebarFolders:new WeakMap(),clearSelections:()=>{},renderTree:()=>{},$:selector=>{if(!controls.has(selector))controls.set(selector,{value:'',setAttribute(key,value){this[key]=value;}});return controls.get(selector);},searchMode:true,trashMode:false,query:'',activeFolder:null});
  vm.runInContext(section('function sidebarFocusStorageKey(', 'function activeSidebarFocus(')+section('let archiveMode=false,archiveWorkspace=null,', "$('#archive-nav').onclick"),ctx);
  ctx.showArchiveTree(true);ctx.syncArchiveMode();
  assert.equal(ctx.searchMode,true);assert.equal(ctx.activeFolder,'archive');assert.equal(controls.get('#archive-nav')['aria-pressed'],'true');
  ctx.toggleTrashTree();ctx.syncArchiveMode();
  assert.equal(controls.get('#archive-nav')['aria-pressed'],'false');assert.equal(ctx.activeFolder,null);
  ctx.toggleTrashTree();ctx.syncArchiveMode();
  assert.equal(ctx.activeFolder,null);assert.equal(ctx.trashMode,true);assert.equal(controls.get('#trash-toggle')['aria-pressed'],'true');
  ctx.showArchiveTree(true);ctx.syncArchiveMode();assert.equal(ctx.activeFolder,'archive');assert.equal(controls.get('#archive-nav')['aria-pressed'],'true');
  ctx.showArchiveTree(true);ctx.showArchiveTree(false);ctx.syncArchiveMode();
  assert.equal(ctx.searchMode,false);assert.equal(ctx.trashMode,false);assert.equal(ctx.activeFolder,null);assert.equal(controls.get('#files-nav')['aria-pressed'],'true');
});

test('all three tree buttons show the drag-over border', () => {
  assert.match(html, /#archive-nav\.drag-over,#files-nav\.drag-over,#trash-toggle\.drag-over\{outline:1px solid var\(--muted\);background:var\(--select\)\}/);
});

test('the sidebar edge glow sits on the border itself, like the scratchpad edges', () => {
  assert.match(html, /#sidebar:has\(#sidebar-resizer:hover\),body\.sidebar-resizing #sidebar\{border-right-color:var\(--muted\)\}/);
  assert.doesNotMatch(html, /#sidebar-resizer[^\{]*::after/);
  assert.match(html, /\.pane-divider:hover::after/);
});

test('polish pass: 12px text floor, readable faint text, grouped settings, single calendar add', () => {
  const smallFonts = [...html.matchAll(/font-size:([0-9.]+)px|font:[^;}]*?(?<![\d.])([0-9.]+)px/g)]
    .filter(m => !html.slice(html.lastIndexOf('}', m.index), m.index).includes('.katex'))
    .map(m => parseFloat(m[1] ?? m[2])).filter(size => size < 12);
  assert.deepEqual(smallFonts, []);
  assert.match(html, /--muted:#AAA8A0;--faint:#929089/);
  assert.doesNotMatch(html, /<h3 class="settings-group">Appearance<\/h3>/);
  assert.match(html, /\.section-toggle\{opacity:0\}/);
  assert.match(html, /\.section-anchor:hover \.section-toggle/);
  assert.match(html, /\.tree-row \.chevron\{opacity:0\}/);
  assert.match(html, /\.tree-row:hover \.chevron/);
  assert.match(html, /\.tree-row \.chevron,\.section-toggle\{transition:opacity 120ms ease-out\}/);
  assert.match(html, /scratchpad-resize-'\+side/);
  assert.match(html, /\.scratchpad:has\(\.scratchpad-resize-left:hover\)[^\{]*\{border-left-color:var\(--muted\)\}/);
  assert.match(html, /\.scratchpad:has\(\.scratchpad-resize-right:hover\)[^\{]*\{border-right-color:var\(--muted\)\}/);
  assert.match(html, /\.scratchpad:has\(\.scratchpad-resize-top:hover\)[^\{]*\{border-top-color:var\(--muted\)\}/);
  assert.match(html, /\.scratchpad:has\(\.scratchpad-resize-bottom:hover\)[^\{]*\{border-bottom-color:var\(--muted\)\}/);
  assert.doesNotMatch(html, /\.scratchpad-resize[^\{]*::after/);
  assert.match(html, /\.scratchpad-resize-left\{[^}]*cursor:ew-resize/);
  assert.match(html, /\.scratchpad-resize-top\{[^}]*cursor:ns-resize/);
  assert.doesNotMatch(html, /calButton\('\+ Task…'/);
});

test('unqualified wikilinks create notes beside their source notes', () => {
  const w={archiveFolder:'archive',folders:[{id:'archive',name:'Archive',parent:null},{id:'nested-archive',name:'Nested',parent:'archive'}],notes:[{id:'owner',folder:'nested-archive',title:'Source'}]},controls=new Map();
  const ctx=vm.createContext({workspace:()=>w,currentPane:0,parseWorkspaceSearch:value=>({text:value}),matchesSidebarScope:()=>false,flash:()=>{},calButton:(label,run)=>run,setSidebarHidden:()=>{},toastTimer:0,clearTimeout:()=>{},setTimeout:()=>0,treeEntries:[],searchMode:false,trashMode:false,query:'',sidebarSearchFolderId:()=>null,activeFolder:null,ensureFolderPath:path=>path,resolveWikiLink:file=>({link:{file},candidates:[]}),wikiPathParts:path=>path,uid:()=>String(w.notes.length),openNote:()=>{},changed:()=>{},refreshWikiViews:()=>{},quietSidebarFolders:new WeakMap(),clearSelections:()=>{},renderTree:()=>{},workspaceBatchDepth:0,wikiNavigationIndexes:new WeakMap(),activeSidebarFocus:()=>null,sidebarFolderClosed:()=>false,$:selector=>{if(!controls.has(selector))controls.set(selector,{value:'',append(action){this.action=action;},setAttribute(key,value){this[key]=value;}});return controls.get(selector);}});
  ctx.setSidebarFolderClosed=(folder,closed)=>{folder.closed=closed;};
  vm.runInContext(section('function sidebarFocusStorageKey(', 'function activeSidebarFocus(')+section('const workspaceIndexCache=', 'const plainTextCache=')+section('let archiveMode=false,archiveWorkspace=null,', "$('#archive-nav').onclick")+section('const treeNameCollator=', 'function treeWindowBounds('),ctx);
  vm.runInContext(section('function followWikiLink(', 'function wikiSuggestions('),ctx);
  ctx.followWikiLink('From archived note',w.notes[0]);
  ctx.syncArchiveMode();
  assert.equal(ctx.activeFolder,'nested-archive');
  ctx.query='filter excluding new note';
  ctx.followWikiLink('From archive view',null);
  assert.equal(ctx.query,'filter excluding new note');
  controls.get('#toast').action();
  assert.equal(ctx.query,'');
  const rootNotes=ctx.flattenedTreeEntries(w.notes).filter(entry=>entry.kind==='note'&&entry.depth===0);
  assert.deepEqual(plain(rootNotes.map(entry=>entry.item.title)),['From archive view']);
  ctx.followWikiLink('Specific folder/Explicit destination',null);
  ctx.showArchiveTree(false);
  ctx.followWikiLink('Ordinary note',null);
  assert.deepEqual(w.notes.slice(1).map(note=>note.folder),['nested-archive','archive','Specific folder',null]);
});

test('workspace search stays in the current tree until a file is explicitly revealed', () => {
  const w={archiveFolder:'archive',folders:[{id:'archive',parent:null},{id:'nested',parent:'archive',closed:true}],notes:[]};
  const input={value:'unrelated',setAttribute(){}};
  const ctx=vm.createContext({workspace:()=>w,query:'unrelated',trashMode:false,searchMode:true,activeFolder:null,quietSidebarFolders:new WeakMap(),workspaceBatchDepth:0,wikiNavigationIndexes:new WeakMap(),folderInTrash:()=>false,clearSelections:()=>{},renderTree:()=>{},$:()=>input,activeSidebarFocus:()=>null,setSidebarFolderClosed:(f,closed)=>{f.closed=closed;}});
  vm.runInContext(section('function sidebarFocusStorageKey(', 'function activeSidebarFocus(')+section('const workspaceIndexCache=', 'const plainTextCache=')+section('let archiveMode=false,archiveWorkspace=null,', "$('#archive-nav').onclick")+section('function sidebarSearchFolderId(', 'let treeEntries='),ctx);
  const archived={folder:'nested'},ordinary={folder:null};
  ctx.syncArchiveMode();assert.equal(ctx.matchesSidebarScope(archived,w),false);assert.equal(ctx.matchesSidebarScope(ordinary,w),true);assert.equal(ctx.matchesSidebarScope({deleted:1},w),false);
  ctx.revealCreatedFile(ordinary);assert.equal(ctx.query,'');assert.equal(input.value,'');assert.equal(ctx.matchesSidebarScope(archived,w),false);
  ctx.showArchiveTree(true);ctx.query='unrelated';ctx.revealCreatedFile(archived);assert.equal(ctx.query,'');assert.equal(ctx.activeFolder,'nested');assert.equal(w.folders[1].closed,false);assert.equal(ctx.matchesSidebarScope(ordinary,w),false);assert.equal(ctx.matchesSidebarScope(archived,w),true);
});

test('search scope follows the focused folder in Files, Archive and Trash', () => {
  const w={archiveFolder:'arch',folders:[{id:'arch',name:'Archive',parent:null},{id:'archsub',name:'ArchSub',parent:'arch'},{id:'one',name:'One',parent:null},{id:'nested',name:'Nested',parent:'one'},{id:'other',name:'Other',parent:null}],notes:[]};
  const input={value:'x',setAttribute(){}};
  const ctx=vm.createContext({workspace:()=>w,query:'x',trashMode:false,searchMode:true,activeFolder:null,quietSidebarFolders:new WeakMap(),workspaceIndexCache:new WeakMap(),folderInTrash:()=>false,localStorage:{getItem:()=>null,setItem(){},removeItem(){}},clearSelections:()=>{},renderTree:()=>{},changed:()=>{},$:()=>input,activeSidebarFocus:()=>null,setSidebarFolderClosed:(f,closed)=>{f.closed=closed;}});
  vm.runInContext(section('function sidebarFocusStorageKey(', 'function activeSidebarFocus(')+section('const workspaceIndexCache=', 'const plainTextCache=')+section('let archiveMode=false,archiveWorkspace=null,', "$('#archive-nav').onclick")+section('function sidebarSearchFolderId(', 'let treeEntries='),ctx);
  const inOne={folder:'one'},inNested={folder:'nested'},inOther={folder:'other'},inArchSub={folder:'archsub'};
  const focus=id=>{ctx.quietSidebarFolders.set(w,{id,closed:new Map(),top:0,active:null,origin:id});};
  ctx.syncArchiveMode();
  assert.equal(ctx.matchesSidebarScope(inOne,w),true);assert.equal(ctx.matchesSidebarScope(inArchSub,w),false);
  focus('one');
  assert.equal(ctx.matchesSidebarScope(inOne,w),true);assert.equal(ctx.matchesSidebarScope(inNested,w),true);assert.equal(ctx.matchesSidebarScope(inOther,w),false);assert.equal(ctx.matchesSidebarScope(inArchSub,w),false);
  ctx.query='';assert.equal(ctx.matchesSidebarScope(inOther,w),true);
  ctx.query='x';ctx.showArchiveTree(true);focus('archsub');
  assert.equal(ctx.matchesSidebarScope(inArchSub,w),true);assert.equal(ctx.matchesSidebarScope(inOne,w),false);assert.equal(ctx.matchesSidebarScope(inNested,w),false);
  ctx.toggleTrashTree();ctx.query='x';
  assert.equal(ctx.matchesSidebarScope({deleted:1,folder:'one'},w),true);assert.equal(ctx.matchesSidebarScope(inOne,w),false);
});

test('folder imports in Archive use the same destination in review and creation', () => {
  let count=0;
  const w={archiveFolder:'archive',folders:[{id:'archive',name:'Archive',parent:null},{id:'public',name:'Project',parent:null}],notes:[]};
  const ctx=vm.createContext({workspace:()=>w,workspaceBatchDepth:0,wikiNavigationIndexes:new WeakMap(),uid:()=>String(++count)});
  vm.runInContext(section('const workspaceIndexCache=', 'const plainTextCache=')+section('function ensureIndexedFolderPath(', '// Separate data, identities')+section('function archiveRoot(', 'function ensureArchive(')+section('function importRelativeFolder(', 'function remapHTML('),ctx);
  assert.equal(ctx.importDestinationPath('Project/Sub/note.md',w,'archive'),'Archive/Project/Sub');
  const target=ctx.importDestinationFolder('Project/Sub/note.md',w,'archive');
  assert.equal(ctx.indexedFolderPath(target,w),'Archive/Project/Sub');
  assert.equal(ctx.inArchive(target,w),true);
  assert.equal(ctx.importDestinationFolder('note.md',w,'archive'),'archive');
  assert.equal(ctx.importDestinationFolder('Project/note.md',w,null),'public');
  assert.equal(ctx.importDestinationPath('Project/Sub/note.md',w,'public'),'Project/Project/Sub');
  const nested=ctx.importDestinationFolder('Project/Sub/note.md',w,'public');
  assert.equal(ctx.indexedFolderPath(nested,w),'Project/Project/Sub');
});

test('creation defaults to the focused folder even after the row selection changes', () => {
  const w={folders:[{id:'f',parent:null},{id:'g',parent:'f'},{id:'trashed',deleted:1}],notes:[]};
  const ctx=vm.createContext({workspace:()=>w,workspaceBatchDepth:0,wikiNavigationIndexes:new WeakMap(),archiveMode:false,trashMode:false,query:'',activeFolder:null,folderInTrash:id=>id==='trashed'});
  vm.runInContext(section('const workspaceIndexCache=', 'const plainTextCache=')+section('function archiveRoot(', 'function ensureArchive(')+section('const quietSidebarFolders=new WeakMap();', 'function sidebarFolderClosed('),ctx);
  assert.equal(ctx.defaultCreationFolder(),null);
  ctx.activeFolder='g';assert.equal(ctx.defaultCreationFolder(),'g');
  vm.runInContext("quietSidebarFolders.set(workspace(),{id:'f',closed:new Map()})",ctx);
  assert.equal(ctx.defaultCreationFolder(),'f');
  ctx.activeFolder=null;assert.equal(ctx.defaultCreationFolder(),'f');
  vm.runInContext('quietSidebarFolders.delete(workspace())',ctx);
  ctx.activeFolder='trashed';assert.equal(ctx.defaultCreationFolder(),null);
  ctx.activeFolder='missing';assert.equal(ctx.defaultCreationFolder(),null);
});

test('folder focus works inside Archive and temporarily pauses while searching', () => {
  const w={archiveFolder:'a',folders:[{id:'a',parent:null},{id:'f',parent:'a'}],notes:[]};
  const ctx=vm.createContext({workspace:()=>w,workspaceBatchDepth:0,wikiNavigationIndexes:new WeakMap(),archiveMode:true,searchMode:true,trashMode:false,query:'',folderInTrash:()=>false});
  vm.runInContext(section('const workspaceIndexCache=', 'const plainTextCache=')+section('function archiveRoot(', 'function ensureArchive(')+section('const quietSidebarFolders=new WeakMap();', 'function sidebarFolderClosed('),ctx);
  vm.runInContext("quietSidebarFolders.set(workspace(),{id:'f',closed:new Map()})",ctx);
  assert.equal(ctx.activeSidebarFocus(w).id,'f');
  ctx.query='test';assert.equal(ctx.activeSidebarFocus(w),null);
  ctx.query='';assert.equal(ctx.activeSidebarFocus(w).id,'f');
  ctx.archiveMode=false;assert.equal(ctx.activeSidebarFocus(w),null);
});

test('folder focus and its independent folds survive refresh per workspace and clear on exit', () => {
  const storage=new Map(),localStorage={getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)};
  const original={id:'one',archiveFolder:'a',folders:[{id:'a',parent:null},{id:'f',parent:'a'},{id:'g',parent:'f',closed:false}],notes:[]};
  const makeContext=w=>{
    const ctx=vm.createContext({workspace:()=>w,localStorage,workspaceBatchDepth:0,wikiNavigationIndexes:new WeakMap(),trashMode:false,searchMode:false,query:'',activeFolder:null,folderInTrash:id=>w.folders.some(f=>f.id===id&&f.deleted),$:()=>({setAttribute(){}})});
    vm.runInContext(section('const workspaceIndexCache=', 'const plainTextCache=')+section('let archiveMode=false,archiveWorkspace=null,', "$('#archive-nav').onclick")+section('const quietSidebarFolders=new WeakMap();', 'function focusSidebarFolder('),ctx);
    return ctx;
  };
  let ctx=makeContext(original);
  ctx.saveSidebarFocus(original,{id:'f',closed:new Map(),top:42,active:'a',origin:'f'});
  ctx.syncArchiveMode();ctx.setSidebarFolderClosed(original.folders[2],true);
  assert.equal(original.folders[2].closed,false);
  const reloaded=structuredClone(original);ctx=makeContext(reloaded);ctx.syncArchiveMode();
  assert.equal(ctx.activeSidebarFocus().id,'f');assert.equal(ctx.activeFolder,'f');assert.equal(ctx.defaultCreationFolder(),'f');
  assert.equal(ctx.activeSidebarFocus().top,42);assert.equal(ctx.activeSidebarFocus().closed.get('g'),true);
  assert.equal(makeContext({...reloaded,id:'two'}).rememberedSidebarFocus({...reloaded,id:'two'}),null);
  ctx.clearSidebarFocus(reloaded);ctx=makeContext(structuredClone(reloaded));ctx.syncArchiveMode();assert.equal(ctx.activeSidebarFocus(),null);
  ctx.saveSidebarFocus(reloaded,{id:'missing',closed:new Map()});ctx=makeContext(structuredClone(reloaded));ctx.syncArchiveMode();assert.equal(ctx.activeSidebarFocus(),null);assert.equal(storage.size,0);
});

test('sidebar count follows the focused folder in Files and Archive', () => {
  const w={archiveFolder:'a',folders:[{id:'a',parent:null},{id:'f',parent:'a'},{id:'g',parent:'f'},{id:'other',parent:'a'},{id:'trashed',parent:'a',deleted:1}],notes:[{id:'n1',folder:'f'},{id:'n2',folder:'g'},{id:'n3',folder:'other'},{id:'n4',folder:'trashed'}]};
  const notes=w.notes.filter(note=>note.folder!=='trashed');
  const ctx=vm.createContext({workspace:()=>w,workspaceBatchDepth:0,wikiNavigationIndexes:new WeakMap(),archiveMode:true,searchMode:true,trashMode:false,query:'',folderInTrash:id=>id==='trashed'});
  vm.runInContext(section('const workspaceIndexCache=', 'const plainTextCache=')+section('function archiveRoot(', 'function ensureArchive(')+section('function descendants(', 'let archiveMode=false')+section('const quietSidebarFolders=', 'function sidebarFolderClosed('),ctx);
  assert.equal(ctx.sidebarCounts(notes),null);
  vm.runInContext("quietSidebarFolders.set(workspace(),{id:'f',closed:new Map()})",ctx);
  assert.deepEqual(plain(ctx.sidebarCounts(notes)),{files:2,items:3});
  ctx.query='find';assert.equal(ctx.activeSidebarFocus(w),null);assert.equal(ctx.sidebarCounts(notes),null);
});

test('sidebar counts use singular labels for one', () => {
  const ctx=vm.createContext({});
  vm.runInContext(section('function countLabel(', 'function sidebarCounts('),ctx);
  assert.equal(ctx.countLabel(0,'note','notes'),'0 notes');
  assert.equal(ctx.countLabel(1,'note','notes'),'1 note');
  assert.equal(ctx.countLabel(2,'note','notes'),'2 notes');
  assert.equal(ctx.countLabel(1,'item','items'),'1 item');
});

test('Archive browse count follows visible items like the Files tree', () => {
  assert.ok(html.includes("archiveBrowse=archiveMode&&!trashMode&&!query.trim()&&!sidebarSearchFolderId(w)"), 'browsing Archive without a search is recognised');
  assert.ok(html.includes("searchMode&&!archiveBrowse?(trashMode?countLabel(resultCount,'item','items'):countLabel(notesCount,'note','notes'))"), 'only searches and Trash keep the notes/results count');
  assert.ok(html.includes(":countLabel(itemsCount,'item','items')"), 'Archive browse shows the same visible item count as Files, so collapsing a folder lowers it');
});

test('button menus drop below the button and right-align when needed', () => {
  const ctx=vm.createContext({});
  vm.runInContext(section('function menuViewportPosition(', 'let currentMenuAnchor'),ctx);
  const position=ctx.menuViewportPosition({left:900,right:980,top:20,bottom:50,align:'right'},240,300,1000,800);
  assert.deepEqual(plain(position),{left:740,top:54});
});

test('tree file drags show move-to-pane drop targets when panes are already split', () => {
  const shown=[];
  const ctx=vm.createContext({workspace:()=>({panes:[{},{}]}),dragFolder:null,dragIds:['n'],
    treeFileSplitAt:()=>({el:{},index:1,side:'right'}),showTabSplitTarget:t=>shown.push(t)});
  vm.runInContext(section('let treeFileSplitTarget=null;', "document.addEventListener('dragenter'"),ctx);
  const event={clientX:10,clientY:10,preventDefault(){},dataTransfer:{}};
  assert.deepEqual(plain(ctx.trackTreeFileSplitTarget(event)),{el:{},index:1,side:'right'});
  assert.equal(shown.length,1);
  assert.equal(event.dataTransfer.dropEffect,'move');
  assert.equal(vm.runInContext('treeFileSplitTarget.index',ctx),1);
});

test('second drag to a split pane shows one whole-pane drop window, never two halves', () => {
  assert.match(html,/\.tab-split-target\[data-side=pane\]\{left:8px;right:8px;width:auto\}/);
  assert.match(html,/return \{el,index:\+el\.dataset\.pane,side:'pane'\};/);
  assert.match(html,/const hintSide=workspace\(\)\.panes\.length===1\?target\.side:'pane';/);
  assert.match(html,/for\(const other of \$\$\('\.tab-split-target',target\.el\)\)if\(other!==hint\)\{clearTimeout\(other\._splitHideTimer\);other\.remove\(\);\}/);
});

test('settings keeps preferences while import and workspace export live at their own anchors', () => {
  assert.doesNotMatch(html,/id="settings-shortcuts"/);
  assert.doesNotMatch(html,/settings-buttons/);
  assert.match(html,/id="settings-calendar"/);
  assert.doesNotMatch(html,/id="settings-import"/);
  assert.doesNotMatch(html,/id="settings-export"/);
  const start=html.indexOf('function settingsDialog('),storageAt=html.indexOf('storageHealthHTML()',start),markup=html.slice(start,storageAt);
  assert.ok(markup.indexOf('id="clear-remembered-states"')<markup.indexOf('id="settings-calendar"'),'Calendar sits higher up in the Workspace group, right after Clear remembered states');
  assert.ok(markup.includes('<div class="dialog-row"><button type="button" id="settings-calendar">Calendar Settings</button></div>'),'Calendar uses the same aligned dialog row as the settings above it');
  assert.doesNotMatch(markup,/Notes save automatically in this browser/);
  assert.ok(html.slice(start,storageAt+21).includes('+storageHealthHTML(),'),'Local storage is the last section in Settings');
});

test('split PDF views are independent and only single-pane PDF state is persisted', () => {
  const ctx=vm.createContext({isSpecialTab:()=>false,isNewTab:()=>false,readTabGroups:()=>[]});vm.runInContext(section('function persistentPane(','function openPasswordManager('),ctx);
  const pdf={id:'pdf',type:'pdf'},p={tabs:['pdf'],active:'pdf',history:['pdf'],pos:0,fileViews:{pdf:{page:7},other:{page:2},'canvas-pdf:c:i':{page:3}}},single={notes:[pdf],panes:[p]},split={notes:[pdf],panes:[p,{...p,fileViews:structuredClone(p.fileViews)}]};
  assert.equal(ctx.persistentPane(p,single).fileViews.pdf.page,7);
  assert.deepEqual(Object.keys(ctx.persistentPane(p,split).fileViews),['other']);
  split.panes[1].fileViews.pdf.page=9;assert.equal(p.fileViews.pdf.page,7);
  assert.match(html,/if\(workspace\(\)\.panes\.length>1\)for\(const id of closing\)if\(noteBy\(id\)\?\.type==='pdf'\)delete p\.fileViews/);
  assert.match(html,/pdfControl\('compare','Compare PDF in split'/);
});

test('table sizing changes just one dimension at a time and supports equal sizing', () => {
  const ctx=vm.createContext({});
  vm.runInContext(section('function tableDimension(', 'function serializeMarkdownTable('),ctx);
  assert.deepEqual(plain(ctx.resizeTableDimension([40,80,120],1,500,'column')),[40,580,120]);
  assert.deepEqual(plain(ctx.resizeTableDimension([40,80,120],1,-500,'column')),[40,24,120]);
  assert.deepEqual(plain(ctx.resizeTableDimension([null,24,48],2,-500,'row')),[null,24,20]);
  assert.deepEqual(plain(ctx.equalTableDimensions([30,60,90],'column')),[60,60,60]);
  assert.deepEqual(plain(ctx.equalTableDimensions([20,40,60],'row')),[40,40,40]);
  assert.match(html,/data-table-equal/);
  assert.match(html,/align\[colIndex\]=operation\.slice\(6\)/);
});

test('callout checklists render interactive controls with correct source positions', () => {
  const ctx=vm.createContext({indentCols:s=>s.length,esc:s=>s,marker:s=>'<span>'+s+'</span>',inlineSource:s=>s});
  vm.runInContext(section('function quotedListHTML(', 'function editorBlockHTML(')+section('function noteChecklistEntry(', 'function noteChecklistAt('),ctx);
  const task=ctx.quotedListHTML('- [x] Completed',12);
  assert.match(task,/type="checkbox"/);assert.match(task,/data-task-pos="15"/);assert.match(task,/checked/);
  assert.match(ctx.quotedListHTML('  2. Item',0),/data-bullet="2\."/);
  const entry=ctx.noteChecklistEntry({start:10,source:'> - [x] Completed',after:'',token:{type:'blockquote',callout:'body',quotePrefix:'> '}},0);
  assert.equal(entry.offset,15);assert.equal(entry.done,true);
  assert.equal(ctx.quotedListHTML('Paragraph',0),null);
});

test('heading deletion removes only the heading when expanded and its subtree when folded', () => {
  const ctx=vm.createContext({});
  vm.runInContext(section('function headingDeletionRange(', 'function headingDeleteSelection(')+section('function remapHeadingFoldPositions(', 'function headingFoldPlan('),ctx);
  const lines=['# One','Body','## Child','Child body','# Two','Keep'],blocks=[];
  let start=0;for(const line of lines){blocks.push({start,source:line,after:'\n',token:{type:line.startsWith('#')?'heading':'paragraph'}});start+=line.length+1;}
  const source=lines.join('\n')+'\n',folds=new Map([[0,blocks[4].start]]);
  const selection={from:2,to:5};
  const remove=range=>source.slice(0,range.from)+source.slice(range.to);
  assert.equal(remove(ctx.headingDeletionRange(blocks,selection,new Map())), 'Body\n## Child\nChild body\n# Two\nKeep\n');
  assert.equal(remove(ctx.headingDeletionRange(blocks,selection,folds)), '# Two\nKeep\n');
  assert.deepEqual(plain(ctx.headingDeletionRange(blocks,{from:3,to:5},folds)),{from:3,to:5});
  const anchors=[{start:0,end:5},{start:blocks[4].start,end:blocks[4].start+5}];
  assert.deepEqual([...ctx.remapHeadingFoldPositions(anchors,{start:4,removed:'e',inserted:''})],[0,blocks[4].start-1]);
  assert.deepEqual([...ctx.remapHeadingFoldPositions(anchors,{start:0,removed:source.slice(0,blocks[4].start),inserted:''})],[0]);
});

test('broken link scan finds missing targets, ambiguous names, missing anchors and direct links', async () => {
  const owner={id:'owner',title:'Owner',source:'[[Missing]] [[Good#Gone]] [[Good#^lost]] [[Duplicate]] [[Good]] [old](note:deleted) `[[literal]]`'};
  const target={id:'good',title:'Good'},deleted={id:'deleted',deleted:1},w={notes:[owner,target,deleted]};
  const ctx=vm.createContext({workspace:()=>w,quietNoteAvailable:n=>!!n&&!n.deleted,resolveWikiLink:raw=>({note:raw.startsWith('Good')?target:null,candidates:raw==='Duplicate'?[{},{}]:[],link:{fragment:raw.split('#')[1]||''}}),wikiAnchor:()=>null,flushPendingNoteHTML:()=>{},isMediaFile:()=>false,isCanvasFile:()=>false,wsLazy:new WeakMap(),wsRef:new WeakMap(),wsLoadNote:async n=>n,sourceForNote:n=>n.source||'',wikiNotePath:n=>n.title,wikiDisplay:s=>s,workspaceIndex:()=>({byId:new Map(w.notes.map(n=>[n.id,n]))}),yieldToUI:async()=>{},uid:()=> 'probe'});
  vm.runInContext(scripts.find(m=>m[1].includes('data-vendor="marked"'))[2],ctx);
  vm.runInContext(section('function wikiScan(', 'function wikiContent(')+section('function quietDirectLinks(', '// Keep removed link tokens')+section('function trashDirectSpans(', 'function trashLinkSpans(')+section('function brokenWikiReason(', 'function checkPdfHeaderBytes('),ctx);
  vm.runInContext("function wikiContent(n){return wikiScan(n.source||'')}",ctx);
  const {rows,failures}=await ctx.scanBrokenNoteLinks(w);
  assert.equal(failures,0);
  assert.deepEqual(plain(rows.map(row=>[row.raw,row.reason])),[['[[Missing]]','Note not found'],['[[Good#Gone]]','Heading not found'],['[[Good#^lost]]','Block not found'],['[[Duplicate]]','Ambiguous note link'],['[old](note:deleted)','Note not found']]);
  for(const row of rows)assert.equal(owner.source.slice(row.from,row.to),row.raw);
});

function trashLinkHelpers() {
  let id=0;
  const ctx=vm.createContext({uid:()=>String(++id),resolveWikiLink:raw=>({note:{id:raw.split(/[|#]/)[0]}}),wikiDisplay:raw=>raw});
  vm.runInContext(scripts.find(m=>m[1].includes('data-vendor="marked"'))[2],ctx);
  vm.runInContext(section('function wikiScan(', 'function wikiContent(')+section('function trashLinkRows(', 'const quietLegacyLinks='),ctx);
  return ctx;
}

test('trash removes exact incoming wiki and direct links, not literals or unrelated links', () => {
  const ctx=trashLinkHelpers(),source='See [[a#Heading|alias]], [label](note:a) and [old](#note-a). [[b]]\n`[[a]] [label](note:a)`\n```\n[[a]]\n```\n[ref][x]\n\n[x]: note:a';
  const rows=[],ids=new Set(['a']),spans=ctx.trashLinkSpans(source,{id:'owner'},ids);
  assert.deepEqual(plain(spans).map(s=>source.slice(s.start,s.end)),['[[a#Heading|alias]]','[label](note:a)','[old](#note-a)','[ref][x]']);
  const cleaned=ctx.detachTrashLinkTokens(source,rows,spans,'owner');
  assert.equal(cleaned,'See ,  and . [[b]]\n`[[a]] [label](note:a)`\n```\n[[a]]\n```\n\n[x]: note:a');
  assert.equal(ctx.reattachTrashLinkTokens(cleaned,rows,ids),source);assert.equal(rows.length,0);
});

test('a deleted file link alone on a line removes the line, while other content keeps it', () => {
  const ctx=trashLinkHelpers(),ids=new Set(['a']);
  const run=source=>{const rows=[],spans=ctx.trashLinkSpans(source,{id:'owner'},ids);const cleaned=ctx.detachTrashLinkTokens(source,rows,spans,'owner');return {cleaned,restored:ctx.reattachTrashLinkTokens(cleaned,rows,ids)};};
  assert.equal(run('keep [[a]] here\n[[a]]\nnext').cleaned,'keep  here\nnext','only the line holding just the link goes');
  assert.equal(run('before\n  [[a]]  \nafter').cleaned,'before\nafter','surrounding whitespace goes with the line');
  assert.equal(run('[[a]]\nnext').cleaned,'next','a link on the first line takes its newline');
  assert.equal(run('text\n[[a]]').cleaned,'text','the last line goes without leaving a trailing empty line');
  assert.equal(run('x [[a]] y').cleaned,'x  y','a line with other content only loses the link');
  for(const source of ['keep [[a]] here\n[[a]]\nnext','before\n  [[a]]  \nafter','[[a]]\nnext','text\n[[a]]','x [[a]] y'])
    assert.equal(run(source).restored,source,'undo restores the exact source');
});

test('trash links survive serialization, edits and partial restores in either order', () => {
  const ctx=trashLinkHelpers(),source='one [[a]][[b]][[a]] two [[b]] end',owner={id:'owner'},a=new Set(['a']),b=new Set(['b']);
  for(const batches of [[a,b],[b,a],[new Set(['a','b'])]]){
    let rows=[],cleaned=source;
    for(const ids of batches)cleaned=ctx.detachTrashLinkTokens(cleaned,rows,ctx.trashLinkSpans(cleaned,owner,ids),'owner');
    rows=JSON.parse(JSON.stringify(rows));assert.equal(cleaned,'one  two  end');
    const edited='New '+cleaned+'!';ctx.rebaseTrashLinkPositions(rows,cleaned,edited);cleaned=edited;
    for(const order of [[a,b],[b,a]]){const copy=structuredClone(rows);let text=cleaned;for(const ids of order)text=ctx.reattachTrashLinkTokens(text,copy,ids);assert.equal(text,'New '+source+'!');assert.equal(copy.length,0);}
    const w={trashLinks:structuredClone(rows)};ctx.purgeTrashLinks(w,a);assert.ok(w.trashLinks.every(row=>row.target==='b'));
  }
});

test('file deletion undo, redo and Trash recovery update source and persistent link records together', () => {
  const ctx=trashLinkHelpers(),original='Before [[a#Section|reference]] and [direct](note:a) after.',owner={id:'owner',source:original},target={id:'a',source:'target'},w={id:'w',notes:[owner,target],folders:[],panes:[{tabs:['owner','a'],active:'a'}]};
  const deletionHistories=new Map(),selected=new Set(),selectedFolders=new Set();
  Object.assign(ctx,{trashFocusTarget:()=>null,focusAfterTrash:()=>{},flashTrashUndo:()=>{}});
  Object.assign(ctx,{workspace:()=>w,noteBy:id=>w.notes.find(n=>n.id===id),sourceForNote:n=>n.source,setSourceNote:(n,s)=>n.source=s,sourceHistory:new Map(),sourceEditors:new WeakMap(),$$:()=>[],$:()=>({focus(){}}),changed:()=>{},render:()=>{},flash:()=>{},invalidateWorkspaceIndex:()=>{},folderInTrash:()=>false,clearSelections:()=>{selected.clear();selectedFolders.clear();},collapseEmptyPanes:()=>{},structuredClone,deletionHistories,selected,selectedFolders,currentPane:0,activeFolder:null,anchorId:null,confirmTrashRestore:(_w,_ids,commit)=>commit()});
  ctx.workspaceFileTimelines=new WeakMap();
  vm.runInContext(section('let fileHistoryOrder=', 'function recordFileImports(')+section('function trashNotes(', 'function isEditableTarget(')+section('function restoreTrashedNotes(', 'function confirmTrashRestore('),ctx);
  ctx.trashNotes(['a'],true,[owner]);assert.ok(target.deleted);assert.equal(owner.source,'Before  and  after.');assert.equal(w.trashLinks.length,2);
  assert.equal(ctx.undoNoteDeletionPrepared(false),true);assert.equal(target.deleted,0);assert.equal(owner.source,original);assert.equal(w.trashLinks.length,0);
  assert.equal(ctx.undoNoteDeletionPrepared(true,[owner]),true);assert.ok(target.deleted);assert.equal(owner.source,'Before  and  after.');
  const before=owner.source;owner.source='New '+before;ctx.rebaseTrashLinkPositions(w.trashLinks,before,owner.source);w.trashLinks=JSON.parse(JSON.stringify(w.trashLinks));
  ctx.restoreTrashedNotes(['a'],true);assert.equal(target.deleted,0);assert.equal(owner.source,'New '+original);assert.equal(w.trashLinks.length,0);
});

test('empty files bypass Trash and only populated files can be restored', async () => {
  const w={id:'w',notes:[{id:'empty-note',title:'Empty',html:''},{id:'empty-canvas',type:'canvas',canvas:{items:[]}},{id:'full',html:'<p>Text</p>'}],folders:[],panes:[]};
  const treeEntries=[],deletionHistories=new Map(),selected=new Set(),selectedFolders=new Set(),toasts=[];
  let prepared,detached;
  const ctx=vm.createContext({workspace:()=>w,noteBy:id=>w.notes.find(note=>note.id===id),treeEntries,deletionHistories,selected,selectedFolders,currentPane:0,activeFolder:null,anchorId:null,
    wsLoadMany:async()=>{},purgeFilesForever:(_w,removed)=>{_w.notes=_w.notes.filter(n=>!removed.has(n.id));},
    quietTrashChecks:new WeakSet(),flushPendingNoteHTML(){},prepareTrashLinkOwners:async(_w,ids)=>{prepared=[...ids];return [];},detachTrashLinks:(_w,ids)=>{detached=[...ids];},
    clearSelections(){},collapseEmptyPanes(){},changed(){},render(){},flash(){},invalidateWorkspaceIndex(){},restoreTrashLinks(){},
    structuredClone,toastTimer:0,clearTimeout(){},setTimeout(){return 0;},calButton:(text,run)=>({text,run}),$:()=>({append:button=>toasts.push(button),focus(){}})
  });
  ctx.workspaceFileTimelines=new WeakMap();
  vm.runInContext(section('let fileHistoryOrder=', 'function recordFileImports(')+section('function emptyWorkspaceFile(', 'function isEditableTarget('),ctx);
  const ids=w.notes.map(note=>note.id);
  await ctx.trashNotes(ids);
  assert.deepEqual(prepared,ids);assert.deepEqual(detached,['full']);
  assert.deepEqual(w.notes.map(n=>n.id),['full']);
  assert.ok(w.notes.every(note=>note.deleted));assert.equal(toasts.at(-1).text,'Undo');
  assert.equal(ctx.undoNoteDeletionPrepared(false),true);assert.ok(w.notes.every(note=>!note.deleted));
});


function editorHelpers() {
  const context = vm.createContext({});
  vm.runInContext(section('function codeFenceLine(', 'function literalCodeFenceLength(') +
    section('function mapNotePositionThroughEdits(', 'const sourceParser='), context);
  return context;
}
function difference(before, after) {
  let start = 0, end = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return { start, removed: before.slice(start, before.length - end), inserted: after.slice(start, after.length - end) };
}

test('renumbering follows edited lists, preserves nesting and unrelated literal content', () => {
  const ctx = editorHelpers();
  const renumber = (a,b) => ctx.renumberEditedNoteLists(a,b,{from:b.length,to:b.length},difference(a,b)).source;
  assert.equal(renumber('1. A\n2. B\n3. C','1. A\n3. C'),'1. A\n2. C');
  assert.equal(renumber('1. A\n2. B','2. B'),'1. B');
  assert.equal(renumber('1. A\n2. B','1. A\n2. New\n2. B'),'1. A\n2. New\n3. B');
  assert.equal(renumber('1. A\n  1. B\n  2. C\n2. D','1. A\n  2. C\n2. D'),'1. A\n  1. C\n2. D');
  assert.equal(renumber('1. A\n\n2. B','1. A\n\n2. New\n3. B'),'1. A\n\n2. New\n3. B');
  assert.equal(renumber('9. custom\n10. list\n\nOther','9. CUSTOM\n10. LIST\n\nOther'),'9. CUSTOM\n10. LIST\n\nOther');
  assert.equal(renumber('```\n5. data\n```','```\n5. data\n9. data\n```'),'```\n5. data\n9. data\n```');
  assert.equal(renumber('$$\n5. data\n$$','$$\n5. data\n9. data\n$$'),'$$\n5. data\n9. data\n$$');
});

test('case conversion and selection formatting states distinguish active, mixed, and inactive', () => {
  const ctx = editorHelpers();
  const pieces = [{text:'hELLO '},{text:'wORLD. aNOTHER'}];
  assert.deepEqual(plain(ctx.noteCaseTransform(pieces,'sentence')).map(x=>x.text), ['Hello ','world. Another']);
  assert.deepEqual(plain(ctx.noteCaseTransform(pieces,'title')).map(x=>x.text), ['Hello ','World. Another']);
  assert.equal(ctx.noteCaseTransform([{text:'Straße'}],'upper')[0].text,'STRASSE');
  const node = selectors => ({parentElement:{closest:q=>selectors[q]||null}});
  const first = {text:'one',node:node({'strong,b':{},'mark[data-highlight]':{dataset:{highlight:'#F1B5B8'}}})};
  const second = {text:'two',node:node({})};
  assert.equal(ctx.selectionFormatStates([first]).bold,'true');
  assert.equal(ctx.selectionFormatStates([first,second]).bold,'mixed');
  assert.equal(ctx.selectionFormatStates([second]).bold,'false');
  assert.equal(ctx.selectionFormatStates([first]).color,'#F1B5B8');
  assert.equal(ctx.selectionFormatStates([first,second]).color,'');
});

test('superscript/subscript render and preserve normal nested inline formatting', () => {
  const ctx = vm.createContext({console, esc: s=>s, workspace:()=>({assets:{}}), sourceImageRowHTML:()=>false, sourceMediaHTML:()=>'', sourceWikiHTML:()=>'', sourceMathHTML:()=>''});
  vm.runInContext(scripts.find(m=>m[1].includes('data-vendor="marked"'))[2],ctx);
  vm.runInContext(html.match(/const TAB_GROUP_COLORS=\[[^;]+;/)[0]+section('function validNoteHighlight(', 'function normalizeIndentedMarkdown(')+'\nthis.parse=s=>sourceParser.parse(s);',ctx);
  assert.match(ctx.parse('H<sub>2</sub>O and x<sup>**2**</sup>'), /H<sub>2<\/sub>O and x<sup><strong>2<\/strong><\/sup>/);
  const pieces=[{text:'H',kind:'text'},{text:'2',kind:'text'},{text:'O',kind:'text'}];
  const sub=ctx.paintNoteHighlightPieces(pieces,1,2,'sub',true);
  assert.equal(sub.source,'H<sub>2</sub>O');
  assert.equal(sub.source.slice(sub.from,sub.to),'2');
  const existing=[{text:'H',kind:'text'},{text:'<sub>',kind:'highlight-marker'},{text:'23',kind:'text',color:'sub'},{text:'</sub>',kind:'highlight-marker'},{text:'O',kind:'text'}];
  assert.equal(ctx.paintNoteHighlightPieces(existing,6,7,'sup',true).source,'H<sup>2</sup><sub>3</sub>O');
  assert.equal(ctx.paintNoteHighlightPieces(existing,6,8,'',true).source,'H23O');
});

test('batch time shift is atomic, respects locked blocks, and preserves recurrence and spacing', () => {
  const w={calendar:{days:{'2026-11-27':{tasks:[{id:'a',text:'A',timeBlock:{start:540,end:600}},{id:'b',text:'B',timeBlock:{start:660,end:690}},{id:'c',text:'C',timeBlock:{start:720,end:780,locked:true}}],blocks:{},reminders:{a:{at:123}}}},repeats:[{id:'r',schedule:'unchanged'}]}};
  const date='2026-11-27',copy=structuredClone(w);
  const ctx=vm.createContext({structuredClone,calendarManageSnapshot:w=>structuredClone(w.calendar),calendarManageRowId:(key,t)=>JSON.stringify([key,t.id]),calendarBlockId:t=>t.rule?'repeat:'+t.id:t.id,validCalendarTimeBlock:r=>!!r&&Number.isInteger(r.start)&&Number.isInteger(r.end)&&r.start>=0&&r.end<=1440&&r.end>r.start,calendarTasks:(key,w)=>structuredClone(w.calendar.days[key]?.tasks||[]),writeCalendarDay:(key,tasks,w)=>{w.calendar.days[key].tasks=tasks;},calendarTimeTasks:(key,w)=>[...(w.calendar.days[key]?.tasks||[]),{id:'r',text:'Repeat',rule:{id:'r'},timeBlock:w.calendar.days[key]?.blocks['repeat:r']||{start:900,end:930}}],calendarTaskFor:(keyW,key,id)=>[...(keyW.calendar.days[key]?.tasks||[]),{id:'r',text:'Repeat',rule:{id:'r'},timeBlock:keyW.calendar.days[key]?.blocks['repeat:r']||{start:900,end:930}}].find(t=>(t.rule?'repeat:'+t.id:t.id)===id)});
  vm.runInContext(section('function calendarShiftPlan(', 'function calendarShiftDialog('),ctx);
  const selected=[{key:date,id:'a'},{key:date,id:'b'},{key:date,id:'repeat:r'}];
  const plan=ctx.calendarShiftPlan(w,selected,60);
  assert.equal(plan.error,undefined);assert.equal(plan.rows.length,3);
  assert.equal(plan.after.days[date].tasks[0].timeBlock.start,600);assert.equal(plan.after.days[date].tasks[1].timeBlock.start,720);
  assert.equal(plan.after.days[date].tasks[1].timeBlock.start-plan.after.days[date].tasks[0].timeBlock.start,120);
  assert.equal(plan.after.days[date].blocks['repeat:r'].start,960);
  assert.equal(plan.after.repeats[0].schedule,'unchanged');assert.equal(plan.after.days[date].reminders.a.at,123);
  assert.ok(plan.conflicts>0);assert.deepEqual(w,copy);
  assert.ok(ctx.calendarShiftPlan(w,[{key:date,id:'c'}],60).error);
  assert.ok(ctx.calendarShiftPlan(w,selected,-600).error);
  assert.equal(ctx.calendarShiftPlan(w,selected,60,true).rows.length,3);assert.deepEqual(w,copy);
});

test('folder copy names avoid sibling collisions and copied wiki references point to copies', () => {
  const target={id:'old',title:'Study'},owner={id:'original'};
  const ctx=vm.createContext({wikiKey:s=>s.toLowerCase(),wikiScan:s=>({spans:[...s.matchAll(/\[\[([^\]]+)\]\]/g)].map(m=>({start:m.index,end:m.index+m[0].length,raw:m[1]}))}),parseWikiLink:raw=>{const [destination,alias]=raw.split('|'),[file,fragment]=destination.split('#');return{file,fragment,suffix:fragment?'#'+fragment:'',alias};},resolveWikiLink:()=>({note:target}),wikiDisplay:s=>s,wikiNotePath:()=> 'Folder/Study'});
  vm.runInContext(section('function duplicateFolderName(', 'async function duplicateWorkspaceFolder('),ctx);
  assert.equal(ctx.duplicateFolderName('Study',['Study','Study copy','study copy 2']),'Study copy 3');
  assert.equal(ctx.duplicateFolderWikiSource('[[Study]]',owner,{old:'new'},new Map([['old','Folder copy/Study']])),'[Study](note:new)');
  assert.equal(ctx.duplicateFolderWikiSource('[[Study#Intro|Go]]',owner,{old:'new'},new Map([['old','Folder copy/Study']])),'[[Folder copy/Study#Intro|Go]]');
});

test('folder-scoped search follows folder identities and nested descendants', () => {
  const folders=[{id:'one',name:'Same',parent:null},{id:'nested',name:'Child',parent:'one'},{id:'two',name:'Same',parent:null}],w={folders,notes:[]};
  const ctx=vm.createContext({workspace:()=>w,sidebarSearchFolder:{workspace:w,id:'one'},workspaceIndex:()=>({foldersById:new Map(folders.map(f=>[f.id,f]))}),folderInTrash:()=>false});
  vm.runInContext(section('function sidebarSearchFolderId(', 'function startSidebarFolderSearch('),ctx);
  assert.equal(ctx.sidebarSearchFolderId(w),'one');
  assert.equal(ctx.noteInSidebarSearchFolder({folder:'one'},w,'one'),true);
  assert.equal(ctx.noteInSidebarSearchFolder({folder:'nested'},w,'one'),true);
  assert.equal(ctx.noteInSidebarSearchFolder({folder:'two'},w,'one'),false);
  assert.equal(ctx.noteInSidebarSearchFolder({folder:null},w,'one'),false);
  assert.equal(ctx.sidebarSearchFolderId({folders:[]}),null);
});

test('collapse all closes only folders in the active Files or Archive tree', () => {
  const folders=[{id:'regular',closed:false},{id:'archive',closed:false},{id:'archived',closed:false}],w={folders};let renders=0,saves=0;
  const ctx=vm.createContext({workspace:()=>w,trashMode:false,archiveMode:false,activeSidebarFocus:()=>null,inArchive:id=>id!=='regular',setSidebarFolderClosed:(f,value)=>f.closed=value,changed:()=>saves++,renderTree:()=>renders++});
  vm.runInContext(section('function collapseSidebarFolders(', 'function filesMenu('),ctx);
  ctx.collapseSidebarFolders();assert.deepEqual(folders.map(f=>f.closed),[true,false,false]);assert.equal(saves,1);assert.equal(renders,1);
  ctx.archiveMode=true;ctx.collapseSidebarFolders();assert.deepEqual(folders.map(f=>f.closed),[true,true,true]);
});

test('plain-text clipboard paste retains selection and rejects stale edits', async () => {
  let content='unchanged',pasted=null,message='';
  const engine={root:{isConnected:true},isReadOnly:()=>false,source:()=>content,pastePlain:(text,selection)=>{pasted={text,selection};}};
  const ctx=vm.createContext({navigator:{clipboard:{readText:async()=>'*text*'}},flash:value=>{message=value;}});
  vm.runInContext(section('async function pastePlainFromClipboard(', "document.addEventListener('contextmenu',e=>{\n if(e.defaultPrevented)return;const documentBody="),ctx);
  await ctx.pastePlainFromClipboard(engine,{from:2,to:4},content);assert.deepEqual(pasted,{text:'*text*',selection:{from:2,to:4}});
  pasted=null;content='changed';await ctx.pastePlainFromClipboard(engine,{from:2,to:4},'unchanged');assert.equal(pasted,null);assert.match(message,/changed/);
  ctx.navigator.clipboard.readText=async()=>{throw Error('denied');};await ctx.pastePlainFromClipboard(engine,{from:0,to:0},content);assert.match(message,/Clipboard access is unavailable/);
});

test('mixed Canvas selections toggle compatible card flags in one undoable change', () => {
  const image={id:'image',type:'image',frameless:false},note={id:'note',type:'text',frameless:true},pdf={id:'pdf',type:'pdf',frameless:false};
  const n={canvas:{items:[image,note,pdf]}},w={},frames=[];
  const ctx=vm.createContext({recordCanvasChange:(canvas,apply,before,after)=>frames.push({apply,before,after}),commitCanvas:()=>{}});
  vm.runInContext(section('function changeCanvasLayout(', 'function changeCanvasEdges('),ctx);
  const eligible=[image,note];assert.equal(ctx.canvasSelectionFlagState(eligible,'frameless'),'mixed');
  assert.equal(ctx.setCanvasSelectionFlag(w,n,eligible,'frameless'),true);
  assert.deepEqual([image.frameless,note.frameless,pdf.frameless],[true,true,false]);assert.equal(frames.length,1);
  assert.equal(frames[0].apply(frames[0].before),true);assert.deepEqual([image.frameless,note.frameless,pdf.frameless],[false,true,false]);
  assert.equal(frames[0].apply(frames[0].after),true);assert.deepEqual([image.frameless,note.frameless,pdf.frameless],[true,true,false]);
  ctx.setCanvasSelectionFlag(w,n,eligible,'frameless');assert.deepEqual([image.frameless,note.frameless,pdf.frameless],[false,false,false]);
});

test('Canvas selection flag changes reject removed cards without partial updates', () => {
  const note={type:'text'},image={type:'image'},n={canvas:{items:[note]}};let recorded=0;
  const ctx=vm.createContext({recordCanvasChange:()=>recorded++,commitCanvas:()=>{}});
  vm.runInContext(section('function changeCanvasLayout(', 'function changeCanvasEdges('),ctx);
  assert.equal(ctx.setCanvasSelectionFlag({},n,[note,image],'frameless'),false);assert.equal(note.frameless,undefined);assert.equal(recorded,0);
});

test('arrow escapes insert literal source and survive subsequent typing and paste', () => {
  const ctx=vm.createContext({WeakMap});
  vm.runInContext(section('function arrowInputEdit(', "document.addEventListener('beforeinput'"),ctx);
  const apply=(before,inserted,state={})=>{const e=ctx.arrowInputEdit(before,inserted,before.length,before.length,state);return before.slice(0,e.from)+e.text;};
  const type=text=>{const state={};return [...text].reduce((before,ch)=>apply(before,ch,state),'');};
  assert.equal(type('/<- /-> /<-> followed by text'),'<- -> <-> followed by text');
  assert.equal(type('before /-> after'),'before -> after');
  assert.equal(type('<- -> <->'),'← → ↔');
  assert.equal(apply('','/<- /-> /<->'),'<- -> <->');
  assert.equal(apply('-> after','x'),'-> afterx');
  assert.equal(type('//->'),'/->');
  assert.equal(type('/<->/->/<->'),'<->-><->');
  assert.equal(type('/<-> text <->'),'<-> text ↔');
});

test('name search matches out-of-order terms, ranks exact titles first and ignores bodies', () => {
  const ctx=vm.createContext({WeakMap,Map,Intl,wsLazy:new WeakSet()});
  vm.runInContext(section('function parseWorkspaceSearch(', 'function sidebarSearchFolderId(').replace(/const searchTermCache=new Map\(\);/,'var searchTermCache=new Map();'),ctx);
  const fuzzy={title:'Quadaratic notes',html:'<p>equations</p>'},title={title:'Quadratic equations',html:'<p>Notes</p>'},both={title:'Quadratic equations review',html:'<p>Notes</p>'},bodyOnly={title:'Plain title',html:'<p>quadratic equations in the body</p>'};
  const get=(term,n)=>ctx.searchMatchScore(n,term);
  assert.equal(get('qudratic',fuzzy)?.score>0,true);
  assert.equal(get('equations quadratic',title)?.score>0,true);
  assert.equal(get('quadratic equations',bodyOnly),null);
  assert.equal(get('zzzz',fuzzy),null);
  assert.equal(get('tag:school qqqqqqqzz',fuzzy),null);
  assert.ok(get('quadratic equations',both).score<get('quadratic equations',title).score);
  assert.doesNotMatch(html, /searchMatchScore\(n,needle,(n\.)?html\)|wsOriginalRenderTree/);
  assert.match(html, /Search file names or combine filters/);
});

test('search results show plain rows with no excerpts or preview panel', () => {
  assert.doesNotMatch(html, /search-excerpt|search-preview|searchPassage|rememberSearchPassage|searchPreview|Preview results/);
  assert.doesNotMatch(html, /rowHeight=excerpts\?58:32/);
  assert.match(html, /const searchResults=searchMode&&!!query\.trim\(\),rowHeight=coarseFileRows\.matches\?44:32;/);
  assert.match(html, /\$\('#search-input'\)\.addEventListener\('keydown'/);
});

test('exports always leave Workspace metadata out of Markdown and HTML files', () => {
  const dialog = section('function exportDialog(ids)', 'async function readableHTML(');
  assert.doesNotMatch(dialog, /Remove metadata|export-clean/);
  assert.match(dialog, /await exportNotes\(notes,data\.get\('format'\)\);/);
  const notes = section('async function exportNotes(notes,type', '// A small ZIP writer');
  assert.doesNotMatch(notes, /workspace-note-id|removeMetadata/);
  assert.match(notes, /text='# '\+n\.title\+'\\n\\n'\+await exportSourceMarkdown\(n,attachmentPaths,relativePrefix\);/);
  assert.match(notes, /await readableHTML\(n\)/);
  assert.match(html, /function stripExportMetadata\(root\)\{/);
  assert.match(html, / stripExportMetadata\(root\);\n/);
  // Stripped exports must still render margin notes and callouts.
  assert.match(html, /blockquote\.margin-note/);
  assert.match(html, /\.workspace-callout\.untitled:not\(\[open\]\)>summary::after/);
});

test('dialog dropdowns use the same spaced chevron as the rest of the app', () => {
  assert.match(html, /dialog select\{appearance:none;-webkit-appearance:none;padding-right:36px;line-height:1\.4;background-image:url\("data:image\/svg\+xml,[^"]+"\);background-repeat:no-repeat;background-position:right 12px center;background-size:12px\}/);
});

test('the shared calendar editor preserves saved metadata, nested steps, and recurring exceptions', () => {
  const key='2026-11-27',w={calendar:{version:1,days:{},repeats:[]}};
  let n=0,changes=0;
  const ctx=vm.createContext({workspace:()=>w,uid:()=>`new-${++n}`,TAB_GROUP_COLORS:[['Sky','#B4D3F7']],activeTaskReminder:null,changed:()=>changes++,refreshCalendarViews(){},checkTaskReminders(){}});
  vm.runInContext([
    section('function calendarKey(', 'function calendarState('),
    section('function parseCalendarTasks(', 'function calendarColorMenu('),
    section('function writeCalendarDay(', 'function refreshCalendarViews('),
    section('function calendarSubtreeEnd(', 'function moveUnfinishedCalendarTasks('),
    section('function validCalendarTimeBlock(', 'function storeCalendarTimeBlock('),
    section('function validTaskReminder(', 'function reminderDateValue('),
    section('const calendarDayReadCache=', 'function deleteCalendarTask('),
    section('function calendarRepeatPaused(', 'function calendarManageSnapshot('),
    section('function repeatTimeBlock(', 'function repeatScheduleFields('),
    section('function calendarEditorTimeMode(', 'function calendarTaskEditor(')
  ].join('\n'),ctx);
  const oldReminder={at:1800000000000,firedAt:1800000000001};
  const block={start:480,end:540,locked:true};
  ctx.writeCalendarDay(key,[{id:'p',text:'Study',depth:0,done:false,timeBlock:block,reminder:oldReminder,color:'#B4D3F7'},{id:'c',text:'Read',depth:1,done:false},{id:'g',text:'Proof',depth:2,done:false},{id:'s',text:'Sibling',depth:0,done:false}],w);
  const task=id=>ctx.calendarTaskFor(w,key,id);
  const original=plain(w.calendar);ctx.calendarApplyTaskEditor(w,key,task('p'),{});
  assert.deepEqual(plain(w.calendar),original,'opening and saving an unchanged task preserves undo fingerprints');assert.equal(changes,0);
  ctx.calendarApplyTaskEditor(w,key,task('p'),{text:'Study physics',steps:[['g',true]],additions:['Exercises']});
  assert.equal(task('p').text,'Study physics');assert.deepEqual(plain(task('p').timeBlock),block);assert.deepEqual(plain(task('p').reminder),oldReminder);assert.equal(task('p').color,'#B4D3F7');
  assert.deepEqual(plain(ctx.calendarTasks(key,w).map(t=>[t.text,t.depth,t.done])),[['Study physics',0,false],['Read',1,false],['Proof',2,true],['Exercises',1,false],['Sibling',0,false]]);
  const reminder={at:1900000000000};ctx.calendarApplyTaskEditor(w,key,task('p'),{reminder});assert.deepEqual(plain(task('p').reminder),reminder);
  ctx.calendarApplyTaskEditor(w,key,task('p'),{time:null,reminder:null});assert.equal(task('p').timeBlock,undefined);assert.equal(task('p').reminder,undefined);
  const created=ctx.calendarApplyTaskEditor(w,key,null,{text:'New task',done:false,time:null,additions:['One step']});assert.equal(created.text,'New task');assert.equal(created.timeBlock,undefined);

  const rule={id:'r',text:'Practice',start:key,frequency:'daily',states:{},schedule:{mode:'same',range:{start:600,end:660}},occurrences:{},pauses:[]};w.calendar.repeats.push(rule);
  assert.equal(ctx.calendarEditorTimeMode(w,key,task('repeat:r')),'inherit');
  ctx.calendarApplyTaskEditor(w,key,task('repeat:r'),{text:'Special practice',done:true});
  assert.equal(task('repeat:r').text,'Special practice');assert.equal(task('repeat:r').done,true);assert.equal(rule.text,'Practice');assert.equal(w.calendar.days[key].blocks['repeat:r'],undefined,'unrelated edits do not turn inherited times into overrides');
  assert.equal(ctx.calendarTaskFor(w,'2026-11-28','repeat:r').text,'Practice');
  ctx.calendarApplyTaskEditor(w,key,task('repeat:r'),{time:null});assert.equal(ctx.calendarEditorTimeMode(w,key,task('repeat:r')),'flexible');assert.equal(w.calendar.days[key].blocks['repeat:r'],null);
  ctx.calendarApplyTaskEditor(w,key,task('repeat:r'),{time:'inherit',text:'Practice'});assert.equal(ctx.calendarEditorTimeMode(w,key,task('repeat:r')),'inherit');assert.deepEqual(plain(task('repeat:r').timeBlock),rule.schedule.range);assert.equal(rule.occurrences[key],undefined);
});

test('Canvas import preserves image corners and finite connection bends', () => {
  let nextId=0;
  const ctx=vm.createContext({uid:()=>String(++nextId),normalizeCanvasLocations:()=>[],remapSourceMetadata:n=>n});
  vm.runInContext(section('function imageRadiusValue(', 'function openImageRadiusDialog(')+section('function importCanvasItems(', 'function importCanvasFile('),ctx);
  const image={id:'a',type:'image',x:0,y:0,asset:'original',borderRadius:37};
  const text={id:'b',type:'text',x:100,y:200,text:'Card'};
  const edge={from:'a',to:'b',via:{x:20.5,y:-30},fromAnchor:{side:'right',t:.5}};
  const load=(items,edges)=>ctx.importCanvasModel({canvas:{items,edges}},{original:'mapped'},{mapped:{mime:'image/png'}});
  const canvas=load([image,text],[edge]);
  assert.equal(canvas.items[0].borderRadius,37);
  assert.deepEqual(plain(canvas.edges[0].via),edge.via);
  assert.equal(canvas.edges[0].from,canvas.items[0].id);
  assert.deepEqual(plain(canvas.edges[0].fromAnchor),edge.fromAnchor);
  const invalid=load([{...image,borderRadius:700},text],[{...edge,via:{x:'20.5',y:-30}}]);
  assert.equal(invalid.items[0].borderRadius,100);
  assert.equal(invalid.edges[0].via,undefined);
  assert.equal(load([image,text],[{from:'a',to:'b'}]).edges[0].via,undefined);
});

test('Canvas copy translates connection bends with the copied cards', () => {
  let nextId=0;
  const ctx=vm.createContext({uid:()=>String(++nextId),structuredClone});
  vm.runInContext(section('function cloneCanvasSelection(', 'function insertCanvasCopies('),ctx);
  const via={x:20,y:-30};
  const snapshot={assets:new Map(),groups:[],items:[{id:'a',type:'image',x:0,y:0},{id:'b',type:'image',x:10,y:20},{id:'c',type:'image',x:100,y:100}],
    edges:[{id:'ab',from:'a',to:'b',via},{id:'bc',from:'b',to:'c'}]};
  // Clipboard paste/dedicated duplicate use the same clone operation with a board-space offset.
  const clone=ctx.cloneCanvasSelection({},snapshot,100,200);
  assert.deepEqual(plain(clone.edges[0].via),{x:120,y:170});
  assert.deepEqual(plain(clone.items.map(({x,y})=>[x,y])),[[100,200],[110,220],[200,300]]);
  assert.equal(clone.edges[0].from,clone.items[0].id);
  assert.equal(clone.edges[1].via,undefined);
  assert.deepEqual(via,{x:20,y:-30});
});

test('fuzzy matching stays within its gap budget and handles Unicode', () => {
  const ctx=vm.createContext({});
  vm.runInContext(section('function searchFuzzy(', 'function searchTermMatch('),ctx);
  assert.deepEqual(plain(ctx.searchFuzzy('abc','a___bc a_bc a_bc')),{first:7,last:10,gap:1});
  assert.equal(ctx.searchFuzzy('abc','a________bc'),null);
  assert.deepEqual(plain(ctx.searchFuzzy('𐐨b','x𐐨_b')),{first:1,last:4,gap:1});
  // An adversarial miss with the final letter present must not scan an
  // unbounded suffix from each occurrence of the first letter.
  const text='a'.repeat(400000)+'------z';let probes=0;
  const bounded={indexOf:(...args)=>text.indexOf(...args),lastIndexOf:(...args)=>text.lastIndexOf(...args),
    startsWith:(...args)=>{probes++;return text.startsWith(...args);}};
  assert.equal(ctx.searchFuzzy('az',bounded),null);
  assert.ok(probes<=3*400000);
});

test('search ranks matches using their measured name scores', () => {
  const ctx=vm.createContext({searchMode:true,query:'needle',trashMode:false,
    searchMatchScore:()=>assert.fail('ranked matches must not be rescored')});
  vm.runInContext(section('const treeNameCollator=', 'function treeWindowBounds('),ctx);
  const weak={id:'weak',title:'Alpha'},strong={id:'strong',title:'Zulu'};
  const ranked=ctx.flattenedTreeEntries([weak,strong],{},true,new Map([[weak,2],[strong,45]]));
  assert.deepEqual(plain(ranked.map(row=>row.item.id)),['strong','weak']);
});

test('adaptive compact controls preserve primary actions and build labeled overflow menus', () => {
  const ctx=vm.createContext({wsOverflowMenuAnchor:null,setTimeout});
  vm.runInContext(
    section('const wsAdaptiveConfigs=[', 'const wsScopeSelector=')+
    section('function adaptiveOverflowMenuItems(', 'function installWorkspaceControls('),
    ctx
  );
  const matches=new Set([...vm.runInContext('wsAdaptiveConfigs',ctx)].map(c=>c.match));
  for(const required of ['.pane-top','.pdf-reader .file-toolbar','.file-reader:not(.pdf-reader) .file-toolbar','.media .pdf-toolbar','.cal-toolbar','.vault-heading','.canvas-heading','.canvas-nav','.content-tools']){
    assert.ok(matches.has(required),`Missing adaptive config for ${required}`);
  }
  let clicked=false,seenAnchor=null;
  const overflowBtn={id:'overflow'},toggleEl={
    disabled:false,textContent:'',getAttribute:name=>name==='aria-pressed'?'true':name==='title'?'Facing pages · V':null,
    hasAttribute:name=>name==='aria-pressed',click(){clicked=true;seenAnchor=ctx.wsOverflowMenuAnchor;}
  };
  const infoEl={textContent:'125%',disabled:false,getAttribute:()=>null,hasAttribute:()=>false};
  const disabledEl={disabled:true,textContent:'Remove PDF',getAttribute:()=>null,hasAttribute:()=>false,click(){}};
  const items=ctx.adaptiveOverflowMenuItems([
    {spec:{selector:'.file-zoom-label',priority:6,info:true,prefix:'Zoom: '},el:infoEl},
    {spec:{selector:'[data-viewer="facing"]',priority:9,label:'Facing pages',icon:'book'},el:toggleEl},
    {spec:{selector:'[data-media-action="remove"]',priority:1,label:'Remove PDF',danger:true},el:disabledEl}
  ],overflowBtn);
  assert.equal(items.length,5);
  assert.deepEqual(plain(items[0]),{label:'Zoom: 125%'});
  assert.equal(items[1],'-');
  assert.equal(items[2].text,'Facing pages');
  assert.equal(items[2].icon,'book');
  assert.equal(items[2].checked(),true);
  assert.equal(items[3],'-');
  assert.equal(items[4].disabled,true);
  assert.equal(items[4].danger,true);
  items[2].run();
  assert.equal(clicked,true);
  assert.equal(seenAnchor,overflowBtn);
});

test('Clean up Workspace auto-clean leaves broken links for review, deletes unused attachments, trashes empty folders, and audits/relinks assets', async () => {
  const trashMoves=[],forgotten=[];
  const pngValid=new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0x00,0x00,0x00,0x0d]);
  const pdfValid=new TextEncoder().encode('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF');
  const w={
    id:'w1',archiveFolder:'arch',wallpaper:'corrupt-wall',
    folders:[
      {id:'arch',name:'Archive',parent:null,closed:false},
      {id:'empty-top',name:'Empty',parent:null,closed:false},
      {id:'empty-sub',name:'Sub',parent:'empty-top',closed:false},
      {id:'keep',name:'HasNotes',parent:null,closed:false}
    ],
    assets:{
      'ok-img':{id:'ok-img',name:'ok.png',mime:'image/png',data:new Blob([pngValid],{type:'image/png'}),size:pngValid.length},
      'unused-img':{id:'unused-img',name:'unused.png',mime:'image/png',data:new Blob([pngValid],{type:'image/png'}),size:pngValid.length},
      'corrupt-wall':{id:'corrupt-wall',name:'bad.png',mime:'image/png',data:new Blob([new Uint8Array([1,2,3,4,5])],{type:'image/png'}),size:5},
      'bad-pdf':{id:'bad-pdf',name:'broken.pdf',mime:'application/pdf',data:new Blob([new TextEncoder().encode('not a pdf')],{type:'application/pdf'}),size:9}
    },
    trashLinks:[{owner:'n1',target:'gone',at:28,text:'[[Removed]]'}],
    notes:[
      {id:'n1',title:'Main',folder:'keep',source:'Keep [[Target]] and [[Missing]] and [Old](note:dead) and ![](cnvx:missing-pic)',html:'<div data-asset="missing-pic"></div>',imageWidths:{'cnvx:missing-pic':320},updated:1},
      {id:'Target',title:'Target',folder:'keep',source:'# Hello\n![](cnvx:ok-img)',html:'<div data-asset="ok-img"></div>',updated:1},
      {id:'c1',title:'Board',type:'canvas',folder:'keep',canvas:{items:[
        {id:'card-img',type:'image',asset:'missing-pic',x:0,y:0,caption:'Hero'},
        {id:'card-pdf',type:'pdf',asset:'bad-pdf',x:100,y:0,title:'Spec'},
        {id:'card-text',type:'text',text:'See ![pic](cnvx:missing-pic)',x:200,y:0}
      ]},updated:1},
      {id:'m1',title:'Doc',type:'pdf',asset:'bad-pdf',folder:'keep',updated:1}
    ]
  };
  const setSourceNote=(n,s)=>{
    n.source=s;
    const refs=[...String(s||'').matchAll(/(?:cnvx|asset):([\w-]+)/gi)].map(m=>'<div data-asset="'+m[1]+'"></div>').join('');
    n.html=refs;
  };
  const sandbox={
    Blob,TextDecoder,TextEncoder,Uint8Array,RegExp,Math,Map,Set,Array,Object,JSON,Error,Date,Promise,
    sourceParser:null,
    workspace:()=>w,
    changed:()=>{},
    invalidateWorkspaceIndex:()=>{},
    folderInTrash:()=>false,
    inArchive:(id)=>id==='arch',
    wikiNotePath:n=>n.title,
    noteAssetIds:note=>{
      if(note.type==='canvas')return new Set(note.canvas.items.flatMap(it=>[...sandbox.canvasItemAssetIds(it)]));
      const ids=new Set(note.asset?[note.asset]:[]);
      for(const m of String(note.html||'').matchAll(/data-asset="([^"]+)"/g))ids.add(m[1]);
      return ids;
    },
    canvasItemAssetIds:item=>{
      const ids=new Set(item.asset?[item.asset]:[]);
      if(item.type==='text'&&typeof item.text==='string')for(const m of item.text.matchAll(/(?:cnvx|asset):([\w-]+)/gi))ids.add(m[1]);
      return ids;
    },
    sourceForNote:n=>n.source||'',
    setSourceNote,
    writeTrashLinkSource:(ws,owner,src)=>{setSourceNote(owner,src);},
    isMediaFile:n=>n.type==='image'||n.type==='pdf',
    isCanvasFile:n=>n.type==='canvas',
    quietNoteAvailable:(n)=>!!n&&!n.deleted,
    workspaceIndex:ws=>({byId:new Map(ws.notes.map(n=>[n.id,n])),foldersById:new Map(ws.folders.map(f=>[f.id,f]))}),
    brokenWikiRows:(owner,ws,spans)=>spans.flatMap(s=>s.raw==='Missing'?[{owner,from:s.start,to:s.end,raw:'[['+s.raw+']]',reason:'Note not found'}]:[]),
    wikiContent:n=>({spans:[...String(n.source||'').matchAll(/\[\[([^\]]+)\]\]/g)].map(m=>({start:m.index,end:m.index+m[0].length,raw:m[1]})),headings:[],blocks:[]}),
    quietDirectLinks:src=>[...String(src||'').matchAll(/note:([\w-]+)/gi)].map(m=>m[1]),
    trashDirectSpans:(src,missing)=>[...String(src||'').matchAll(/\[[^\]]+\]\(note:([\w-]+)\)/gi)].filter(m=>missing.has(m[1])).map(m=>({start:m.index,end:m.index+m[0].length,target:m[1]})),
    rebaseTrashLinkPositions:(rows,before,after)=>{const delta=after.length-before.length;for(const r of rows)if(r.at>20)r.at+=delta;},
    trashLinkRows:ws=>ws.trashLinks||[],
    scanBrokenNoteLinks:async ws=>{
      const rows=[];
      for(const n of ws.notes)if(!n.type){
        rows.push(...sandbox.brokenWikiRows(n,ws,sandbox.wikiContent(n).spans));
        for(const s of sandbox.trashDirectSpans(n.source,new Set(['dead'])))rows.push({owner:n,from:s.start,to:s.end,raw:n.source.slice(s.start,s.end),reason:'Note not found'});
      }
      return {rows,failures:0};
    },
    pdfEngine:{forget:id=>forgotten.push(id)},
    trashWorkspaceFolders:(roots,silent)=>{trashMoves.push({roots,silent});for(const id of roots)for(const f of w.folders)if(f.id===id||f.parent===id)f.deleted=Date.now();},
    attachmentBlob:async a=>a.data,
    validateAsset:a=>!!a&&typeof a.name==='string'&&a.data instanceof Blob,
    assetKind:a=>a.mime==='application/pdf'||/\.pdf$/i.test(a.name||'')?'pdf':a.mime?.startsWith('image/')||/\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(a.name||'')?'image':null,
    readAssetForFile:async f=>({id:'relinked-'+f.name.replace(/\W+/g,''),name:f.name,mime:f.mime,data:f.blob,size:f.blob.size}),
    reusableImageAsset:async()=>null,
    rewriteMarkdownDestinations:(src,edits)=>{let out=src;for(const e of [...edits].sort((a,b)=>b.start-a.start))out=out.slice(0,e.start)+e.text+out.slice(e.start+e.length);return out;},
    validImageTextWrap:()=>true,
    validImageRowLayout:()=>true,
    imageRowKey:refs=>JSON.stringify(refs),
    refreshWorkspaceWallpaper:()=>{},
    structuredClone
  };
  const ctx=vm.createContext(sandbox);
  const normalizeCode=section('function rewriteMarkdownReferences(', 'function normalizeSourceEmbeds(');
  const folderCode=section('function attachmentIndexNeedsRefresh(', 'function attachmentSizeLabel(')+section('function emptyFolderCandidates(', 'function createFolder(');
  const cleanupCode=section('function checkPdfHeaderBytes(', 'function cleanUpWorkspaceDialog(');
  vm.runInContext(
    'function normalizeIndentedMarkdown(s){return s;}' +
    'const sourceParser={lexer:s=>s,walkTokens(src,fn){for(const m of String(src).matchAll(/(?:cnvx|asset):[\\w-]+/gi))fn({type:\"image\",href:m[0]});}};' +
    normalizeCode + folderCode + cleanupCode,
    ctx
  );

  const integrityBefore=await ctx.scanAttachmentIntegrity(w,()=>true,{verifyPdf:async(_a,b)=>{if(!ctx.checkPdfHeaderBytes(b))throw Error('Invalid PDF');}});
  const issuesById=new Map(integrityBefore.rows.map(r=>[r.assetId,r]));
  assert.equal(issuesById.get('missing-pic')?.status,'missing');
  assert.equal(issuesById.get('corrupt-wall')?.status,'unreadable');
  assert.equal(issuesById.get('bad-pdf')?.status,'unreadable');
  assert.equal(issuesById.has('ok-img'),false);
  assert.ok(issuesById.get('missing-pic').refs.some(r=>r.kind==='note'&&r.note.id==='n1'));
  assert.ok(issuesById.get('missing-pic').refs.some(r=>r.kind==='canvas'&&r.itemId==='card-img'&&r.label.includes('Image card: Hero')));
  assert.ok(issuesById.get('missing-pic').refs.some(r=>r.kind==='canvas'&&r.itemId==='card-text'&&r.label.includes('Card: See ![pic](cnvx:missing-pic)')));
  assert.ok(issuesById.get('corrupt-wall').refs.some(r=>r.kind==='wallpaper'));

  const cleanResult=await ctx.autoCleanWorkspace(w);
  assert.equal(cleanResult.brokenLinksFound,2);
  assert.equal(cleanResult.brokenLinksNeedingReview,2);
  assert.equal(cleanResult.brokenLinksRemoved,0);
  assert.equal(cleanResult.unusedAttachmentsRemoved,1);
  assert.equal(cleanResult.foldersMoved,2);
  assert.equal(w.notes[0].source,'Keep [[Target]] and [[Missing]] and [Old](note:dead) and ![](cnvx:missing-pic)','auto-clean must not delete broken links');
  assert.equal(w.assets['unused-img'],undefined);
  assert.ok(forgotten.includes('unused-img'));
  assert.deepEqual(plain(trashMoves),[{roots:['empty-top'],silent:true}]);

  await assert.rejects(()=>ctx.relinkWorkspaceAsset(w,'corrupt-wall',{name:'spec.pdf',mime:'application/pdf',blob:new Blob([pdfValid],{type:'application/pdf'})}),/image/i);
  const relinkPng=await ctx.relinkWorkspaceAsset(w,'missing-pic',{name:'fixed.png',mime:'image/png',blob:new Blob([pngValid],{type:'image/png'})});
  assert.equal(relinkPng.newId,'relinked-fixedpng');
  assert.match(w.notes[0].source,/cnvx:relinked-fixedpng/);
  assert.equal(w.notes[0].imageWidths['cnvx:relinked-fixedpng'],320);
  assert.equal(w.notes[2].canvas.items[0].asset,'relinked-fixedpng');
  assert.equal(w.notes[2].canvas.items[2].text,'See ![pic](cnvx:relinked-fixedpng)');

  const relinkPdf=await ctx.relinkWorkspaceAsset(w,'bad-pdf',{name:'repaired.pdf',mime:'application/pdf',blob:new Blob([pdfValid],{type:'application/pdf'})});
  assert.equal(w.notes[3].asset,relinkPdf.newId);
  assert.equal(w.assets['bad-pdf'],undefined);
  const relinkWall=await ctx.relinkWorkspaceAsset(w,'corrupt-wall',{name:'wall.png',mime:'image/png',blob:new Blob([pngValid],{type:'image/png'})});
  assert.equal(w.wallpaper,relinkWall.newId);

  const integrityAfter=await ctx.scanAttachmentIntegrity(w,()=>true,{verifyPdf:async(_a,b)=>{if(!ctx.checkPdfHeaderBytes(b))throw Error('Invalid PDF');}});
  assert.equal(integrityAfter.rows.length,0);
});

test('PDF selected-page export parses ranges, slices lossless PDF pages, and renders fallback PDFs', async () => {
  const ctx=vm.createContext({Uint8Array,Map,Set,Array,Object,Number,String,Error,Math,RegExp});
  vm.runInContext(section('function formatPdfPageSelection(', 'function exportPdfPagesDialog('),ctx);

  assert.equal(ctx.formatPdfPageSelection([4,2,1,2,7,8]),'1-2, 4, 7-8');
  assert.deepEqual(plain(ctx.parsePdfPageSelection('1-3, 5, 7–8',10)),[1,2,3,5,7,8]);
  assert.deepEqual(plain(ctx.parsePdfPageSelection('5, 1-2',5)),[5,1,2]);
  assert.throws(()=>ctx.parsePdfPageSelection('',5),/Enter at least one/);
  assert.throws(()=>ctx.parsePdfPageSelection('4-2',5),/start page/);
  assert.throws(()=>ctx.parsePdfPageSelection('6',5),/out of range/);
  assert.throws(()=>ctx.parsePdfPageSelection('abc',5),/Invalid page/);
  assert.equal(ctx.suggestedPdfExportName({name:'Paper.pdf'},[2,3,4],8),'Paper-pages-2-4.pdf');
  assert.equal(ctx.sanitizePdfDownloadName('My Excerpt'), 'My Excerpt.pdf');
  assert.equal(ctx.sanitizePdfDownloadName('a/b:c.PDF'), 'a_b_c.pdf');

  // Build a valid 3-page classic PDF with inherited MediaBox/Resources and indirect stream lengths.
  function make3PagePdf(){
    const enc=s=>Uint8Array.from(s,c=>c.charCodeAt(0)&0xff);
    const parts=[enc('%PDF-1.4\n')],offs=[];let pos=parts[0].length;
    const add=s=>{offs.push(pos);const b=enc(s+'\n');parts.push(b);pos+=b.length;};
    add('1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj');
    add('2 0 obj << /Type /Pages /Count 3 /Kids [3 0 R 4 0 R 5 0 R] /MediaBox [0 0 200 200] /Resources << /Font << /F1 9 0 R >> >> >> endobj');
    add('3 0 obj << /Type /Page /Parent 2 0 R /Contents 6 0 R >> endobj');
    add('4 0 obj << /Type /Page /Parent 2 0 R /Contents 7 0 R >> endobj');
    add('5 0 obj << /Type /Page /Parent 2 0 R /Contents 8 0 R >> endobj');
    const c1='BT /F1 12 Tf 10 100 Td (PAGE ONE) Tj ET';
    const c2='BT /F1 12 Tf 10 100 Td (PAGE TWO) Tj ET';
    const c3='BT /F1 12 Tf 10 100 Td (PAGE THREE) Tj ET';
    add('6 0 obj << /Length 10 0 R >>\nstream\n'+c1+'\nendstream\nendobj');
    add('7 0 obj << /Length '+c2.length+' >>\nstream\n'+c2+'\nendstream\nendobj');
    add('8 0 obj << /Length '+c3.length+' >>\nstream\n'+c3+'\nendstream\nendobj');
    add('9 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj');
    add('10 0 obj '+c1.length+' endobj');
    const xrefPos=pos;
    let x='xref\n0 '+(offs.length+1)+'\n0000000000 65535 f \n';
    for(const o of offs)x+=String(o).padStart(10,'0')+' 00000 n \n';
    x+='trailer << /Size '+(offs.length+1)+' /Root 1 0 R >>\nstartxref\n'+xrefPos+'\n%%EOF';
    parts.push(enc(x));
    const total=parts.reduce((s,b)=>s+b.length,0),out=new Uint8Array(total);
    let at=0;for(const b of parts){out.set(b,at);at+=b.length;}
    return out;
  }

  const src=make3PagePdf();
  const sliced=ctx.extractClassicPdfPages(src,[1,3]);
  assert.ok(sliced instanceof Uint8Array);
  const slicedText=Buffer.from(sliced).toString('latin1');
  assert.match(slicedText,/^%PDF-1\.4/);
  assert.match(slicedText,/\/Count 2/);
  assert.match(slicedText,/\/MediaBox \[0 0 200 200\]/);
  assert.equal(slicedText.includes('PAGE ONE'),true);
  assert.equal(slicedText.includes('PAGE THREE'),true);
  assert.equal(slicedText.includes('PAGE TWO'),false);

  // When classic slicer returns null (e.g. rotated export or object stream), fallback builds multi-page DCTDecode PDF
  assert.equal(ctx.extractClassicPdfPages(new TextEncoder().encode('%PDF-1.5\n1 0 obj<< /Type /XRef >>endobj'),[1]),null);
  const fakeDoc={pdf:{getPage:async n=>({rotate:0,getViewport:({scale})=>({width:300*scale,height:400*scale})})}};
  const fallback=await ctx.exportSelectedPdfPages(null,fakeDoc,[1,2],90,{
    sourceBytes:src,
    renderPageToJpeg:async(_p,n)=>({jpgBytes:new Uint8Array([0xff,0xd8,0xff,n]),width:600,height:800})
  });
  const fbText=Buffer.from(fallback).toString('latin1');
  assert.match(fbText,/\/Count 2/);
  assert.match(fbText,/\/Filter \/DCTDecode/);
});

test('editor and layout hot paths avoid redundant DOM rewrites and forced style recalcs', () => {
  const ctx = vm.createContext({
    icon: name => `<svg data-i="${name}"></svg>`,
    esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'),
  });
  vm.runInContext(
    section('function sectionLabel(e) {', '\nfunction decorateNoteSections(') +
    section('function paintCodeFold(block,folded){', 'function decorateCodeFolds(){') +
    section('function isEditorMarkerHidden(block, marker) {', 'function editorDOMPoint('),
    ctx
  );

  // paintCodeFold skips rewriting innerHTML/attributes when folded state + language signature are unchanged
  let htmlWrites = 0, attrWrites = 0;
  let inner = '';
  const attrs = {};
  const button = {
    dataset: { language: 'js' },
    get innerHTML() { return inner; },
    set innerHTML(v) { htmlWrites++; inner = v; },
    setAttribute(k, v) { attrWrites++; attrs[k] = v; },
  };
  const cls = new Set();
  const block = {
    querySelector: sel => sel === ':scope > .code-toolbar > .code-fold' ? button : null,
    classList: {
      contains: c => cls.has(c),
      toggle: (c, on) => on ? cls.add(c) : cls.delete(c),
    },
  };
  ctx.paintCodeFold(block, true);
  assert.equal(htmlWrites, 1);
  assert.equal(cls.has('code-folded'), true);
  assert.equal(attrs['aria-expanded'], 'false');
  ctx.paintCodeFold(block, true);
  assert.equal(htmlWrites, 1);
  assert.equal(attrWrites, 3);
  button.dataset.language = 'py';
  ctx.paintCodeFold(block, true);
  assert.equal(htmlWrites, 2);
  ctx.paintCodeFold(block, false);
  assert.equal(htmlWrites, 3);
  assert.equal(cls.has('code-folded'), false);

  // sectionLabel walks the DOM without cloneNode while skipping markers and preview badges
  const mkText = v => ({ nodeType: 3, nodeValue: v, nextSibling: null });
  const linkChild = (parent, children) => {
    parent.firstChild = children[0] || null;
    for (let i = 0; i < children.length - 1; i++) children[i].nextSibling = children[i + 1];
    if (children.length) children[children.length - 1].nextSibling = null;
    return parent;
  };
  const mkEl = (tag, classes = [], attrsMap = {}, children = []) => {
    const el = {
      nodeType: 1, tagName: tag, nextSibling: null,
      classList: { contains: c => classes.includes(c) },
      hasAttribute: a => Object.hasOwn(attrsMap, a),
      dataset: attrsMap.dataset || {},
      alt: attrsMap.alt || '',
      get textContent() { return children.map(c => c.nodeValue || c.textContent || '').join(''); },
      querySelector: sel => sel === 'img' ? attrsMap.previewImg || null : null,
    };
    return linkChild(el, children);
  };
  const heading = mkEl('H2', ['editor-block', 'md-heading'], {}, [
    mkEl('BUTTON', ['section-toggle'], {}, [mkText('ignored')]),
    mkEl('SPAN', ['md-marker'], {}, [mkText('## ')]),
    mkText('Theorem '),
    mkEl('SPAN', ['md-inline'], {}, [
      mkEl('SPAN', ['md-marker'], {}, [mkText('**')]),
      mkText('One'),
      mkEl('SPAN', ['md-marker'], {}, [mkText('**')]),
    ]),
    mkText(' '),
    mkEl('SPAN', [], { 'data-md-preview': '' }, [mkText('x')]),
    mkEl('SPAN', ['math-widget'], { dataset: { tex: 'x^2' } }, []),
  ]);
  assert.equal(ctx.sectionLabel(heading), 'Theorem One $x^2$');

  // isEditorMarkerHidden evaluates marker visibility without getComputedStyle
  const mkBlockNode = (classes = []) => ({
    classList: { contains: c => classes.includes(c) },
  });
  const activeHeading = mkBlockNode(['md-active']);
  const inactiveHeading = mkBlockNode([]);
  const makeMarker = (text, parent, inline) => ({
    firstChild: text ? { nodeType: 3 } : null,
    parentElement: parent,
    closest: sel => sel === '.md-inline' ? inline : null,
  });
  assert.equal(ctx.isEditorMarkerHidden(activeHeading, makeMarker('## ', activeHeading, null)), false);
  assert.equal(ctx.isEditorMarkerHidden(inactiveHeading, makeMarker('## ', inactiveHeading, null)), true);
  assert.equal(ctx.isEditorMarkerHidden(activeHeading, makeMarker('', activeHeading, null)), true);
  const activeInline = mkBlockNode(['md-inline', 'md-inline-active']);
  const inactiveInline = mkBlockNode(['md-inline']);
  assert.equal(ctx.isEditorMarkerHidden(activeHeading, makeMarker('**', activeInline, activeInline)), false);
  assert.equal(ctx.isEditorMarkerHidden(activeHeading, makeMarker('**', inactiveInline, inactiveInline)), true);
  const hlParent = mkBlockNode(['md-highlight']);
  assert.equal(ctx.isEditorMarkerHidden(activeHeading, makeMarker('==', hlParent, null)), true);

  // Structural performance guards stay intact in Workspace.html
  assert.ok(html.includes('.canvas-grid-glow'), 'Canvas pointer glow should live on its sibling glow layer');
  assert.ok(html.includes('#panes.split .pane::after'), 'Inactive split pane dimming should composite via opacity scrim');
  assert.ok(!html.includes('filter:brightness(.75)'), 'Avoid slow pane brightness CSS filter transitions');
  assert.ok(html.includes('setBaseAndExtent('), 'setEditorSelection should update selection with setBaseAndExtent');
  assert.ok(html.includes('scroll-fade-top') && html.includes('scroll-fade-bottom'), 'wireScrollFade should toggle static mask classes');
  assert.ok(section('function incrementalBlocks(', 'function renderEditor(').includes('0 === o && t.start >= n.start + indentLen'), 'incrementalBlocks should allow start-of-block single-block updates at block 0');
});

test('double-click canvas notes centre on the cursor and blur in, and deletion stays instant', () => {
  const addText = section('function addText(', 'async function canvasUploadPreviewSize');
  assert.ok(addText.includes('x:centered?point.x-width/2:point.x'), 'centred notes should offset by half the card width');
  assert.ok(addText.includes('y:centered?point.y-height/2:point.y'), 'centred notes should offset by half the card height');
  assert.ok(addText.includes("canvasCardWidth(undefined,'text')"), 'centring should use the default text card width');
  assert.ok(addText.includes('height=120'), 'centring should use the empty note card height');
  assert.ok(addText.includes("card.classList.add('is-entering')"), 'new double-click notes should blur in');
  assert.ok(html.includes('addText(pointAt(event.clientX,event.clientY),true)'), 'double-click should centre the new note on the cursor');
  assert.ok(html.includes('addText({x:camera.x,y:camera.y})'), 'keyboard creation keeps its previous placement');
  const enter = html.match(/\.canvas-card\.is-entering\{[^}]+\}/)?.[0] || '';
  assert.ok(enter.includes('animation:canvas-card-in'), 'entering cards should use the blur-in animation');
  const keyframes = html.match(/@keyframes canvas-card-in\{[^}]+\}/)?.[0] || '';
  assert.ok(keyframes.includes('opacity:0'), 'the creation animation should fade in from transparent');
  assert.ok(keyframes.includes('filter:blur(6px)'), 'the creation animation should blur in');
  assert.ok(!keyframes.includes('scale') && !keyframes.includes('transform'), 'the creation animation must not scale or move');
  const deletion = section('function deleteSelection(){', 'function canUseCanvasClipboard');
  assert.ok(!deletion.includes('is-entering') && !deletion.includes('.animate('), 'deleting a canvas element should not animate');
  assert.ok(!html.includes('@keyframes canvas-card-out'), 'there should be no canvas exit animation');
});

test('canvas corner draggers sit a little farther out diagonally on every card', () => {
  const resize = html.match(/\.canvas-resize\{position:absolute;[^}]+\}/)?.[0] || '';
  assert.ok(resize.includes('right:-12px'), 'the corner dragger should sit 12px out on the right');
  assert.ok(resize.includes('bottom:-12px'), 'the corner dragger should sit 12px out at the bottom');
  assert.ok(!resize.includes('right:-8px') && !resize.includes('bottom:-8px'), 'the old closer dragger position should be gone');
  const corner = html.match(/\.canvas-resize::after\{[^}]+\}/)?.[0] || '';
  assert.ok(corner.includes('right:4px') && corner.includes('bottom:4px') && corner.includes('width:8px') && corner.includes('height:8px'), 'the L-shaped corner itself should stay the same size, only farther away');
});

test('canvas resize dimensions sit at the card bottom-left, away from the corner handle and cursor', () => {
  const dimensions = section('function showDimensions(', 'function paintSpotlight');
  assert.ok(dimensions.includes('r.left-s.left'), 'the dimensions tip should align with the card left edge');
  assert.ok(!dimensions.includes('r.right-s.left-dimensionTip.offsetWidth'), 'the dimensions tip should no longer sit under the bottom-right handle');
  assert.ok(dimensions.includes('r.bottom-s.top+8'), 'the dimensions tip should stay just below the card');
});

test('the sidebar File options menu no longer offers Open image or PDF', () => {
  const menu = section('function filesMenu(', 'function emptyFolderCandidates(');
  assert.ok(!menu.includes('Open image or PDF'), 'Open image or PDF should be removed from the sidebar menu');
  assert.ok(!menu.includes("chooseMedia('viewer')"), 'the sidebar menu should no longer open the media viewer picker');
  assert.ok(menu.includes('Import files…') && menu.includes('Import folder…'), 'import options should stay in the sidebar menu');
  assert.ok(menu.includes("{text:'Collapse all folders',icon:'folder',run:collapseSidebarFolders},\n  {text:'Clean up Workspace',icon:'trash',run:cleanUpWorkspaceDialog}"), 'Clean up Workspace sits in the sidebar menu right below Collapse all folders');
  assert.ok(!menu.includes("{label:'Files'}") && !menu.includes("{label:'Help'}") && !menu.includes("'-'"), 'the Files and Help headings and the rule between the sections should be gone');
  assert.ok(menu.includes("run:()=>exportDialog([...selected])},\n  {text:'Keyboard shortcuts'"), 'Keyboard shortcuts sits directly below Export selected files, with nothing between them');
  assert.ok(section('function workspaceDialog(', 'function resetRememberedPane(').includes('Export workspace'), 'workspace export belongs at the workspace switcher');
  const switcher=section('function workspaceDialog(', 'function resetRememberedPane(');
  assert.ok(!switcher.includes('Workspace actions') && !switcher.includes('<details') && !switcher.includes('cleanup-workspace'), 'the workspace switcher shows its action buttons by default, with no toggle and no Clean up button');
  assert.deepEqual([...switcher.matchAll(/id="(rename-workspace|export-workspace|delete-workspace)"/g)].map(m=>m[1]),['rename-workspace','export-workspace'],'Only Rename and Export remain as workspace actions');
  assert.ok(!switcher.includes('Delete workspace…') && !switcher.includes("$('#delete-workspace')"), 'the standalone Delete workspace button is gone; each row keeps its own trash can');
  assert.ok(!html.includes('workspace-delete-action'), 'the Delete workspace button is no longer pushed onto its own right-aligned row');
  assert.ok(switcher.includes("'workspaces-dialog'") && html.includes('dialog.workspaces-dialog{width:min(560px,calc(100vw - 32px))}'), 'the switcher dialog is wide enough for Rename and Export on one row');
  assert.ok(html.includes('dialog.workspaces-dialog .buttons{flex-wrap:wrap;justify-content:center;margin-top:16px;padding-top:0;border-top:0}'), 'Import/New row stays centered with no divider or oversized gap');
  assert.ok(html.includes('dialog.workspaces-dialog .buttons button{flex:0 1 180px;white-space:nowrap}') && html.includes('.workspace-actions{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-top:16px}') && html.includes('.workspace-actions button{flex:0 1 180px;min-height:32px;padding:8px;border:1px solid var(--line);white-space:nowrap}'), 'both action rows use the same shorter centered buttons');
  assert.ok(html.includes('.workspace-list button.current{background:transparent}'), 'the selected workspace row has no fill');
  assert.ok(html.includes('.workspace-row .workspace-delete{width:28px;height:28px;padding:4px;flex-shrink:0;border:0;opacity:0;transition:opacity .12s ease,color .12s ease}.workspace-row:hover .workspace-delete,.workspace-row .workspace-delete:focus-visible{opacity:1}.workspace-row .workspace-delete:hover{color:var(--danger)}'), 'each row trash can appears on hover, stays keyboard-visible, and keeps its danger hover color');
  assert.ok(html.includes('insertMedia(files,editor)'), 'inserting an image or PDF into a note should keep working');
});

test('code left behind by removed features and never-called helpers is gone', () => {
  for (const name of ['openUploadedFiles', 'mediaIntent', 'foldAllHeadings', 'headingFoldState', 'wsCaptureOriginal', 'brokenLinksDialog', 'calendarDaySignature', 'emptyFoldersDialog', 'filteredNotes', 'matchesWorkspaceText', 'pasteIntoEditor', 'replacedNoteSource', 'serializeEditor', 'showSlash', 'unusedAttachmentsDialog', 'nightIntensity']) {
    assert.ok(!html.includes(name), `${name} should be removed`);
  }
  assert.ok(!html.includes('delete n.tags'), 'the removed Tags field should not be mentioned');
  assert.ok(html.includes('function chooseMedia()'), 'choosing media to insert should keep working');
  assert.ok(html.includes('insertMedia(files,editor)'), 'inserting chosen media should keep working');
  assert.ok(html.includes('applyNoteSectionVisibility'), 'individual section folding should keep working');
  assert.ok(html.includes('function cleanUpWorkspaceDialog'), 'the unified Clean up Workspace dialog should keep working');
  assert.ok(html.includes('captureWikiReferences=function()'), 'wiki reference maintenance should keep working');
});

test('all tooltips fade in and out quickly with no hover delay', () => {
  const tipCss = html.match(/\.workspace-tooltip\{[^}]+\}/)?.[0] || '';
  assert.ok(tipCss.includes('opacity:0'), 'tooltips should start transparent so they can fade in');
  assert.ok(html.includes('.workspace-tooltip.is-visible{opacity:1}'), 'tooltips should fade in to full opacity when shown');
  assert.ok(html.includes('.workspace-tooltip{transition:opacity 90ms ease-out}'), 'tooltip fade should be quick');
  assert.ok(!html.includes('.workspace-tooltip:not([hidden]){animation:workspace-view-in'), 'the old one-way fade-in animation should be gone');
  const quiet = section('function installQuietInterface(){', 'let sidebarMotionTimer');
  assert.ok(!quiet.includes('setTimeout(show'), 'tooltips should show with no hover delay');
  assert.ok(!quiet.includes('480') && !quiet.includes('keyboard?250'), 'the old tooltip delays should be gone');
  assert.ok(quiet.includes("tooltip.classList.remove('is-visible')") && quiet.includes('hideTimer=setTimeout(finish,95)'), 'tooltips should fade out quickly when the hover stops');
  assert.ok(quiet.includes("requestAnimationFrame(()=>{if(target===owner)tooltip.classList.add('is-visible')"), 'tooltips should fade in on the next frame');
  assert.ok(!quiet.includes('[data-wiki-name]'), 'wiki link hints should use the same fading tooltip instead of the slow native one');
  assert.ok(quiet.includes('#tree .tree-row') && quiet.includes('.vault-tree .tree-row') && quiet.includes('.favorite-row') && quiet.includes('.tree-sticky-path'), 'file tree rows, their 3-dot menus and folder jump buttons should have no tooltips');
  assert.ok(quiet.includes('#files-menu-btn') && !html.includes('data-action="files-menu" title="File options"'), 'the sidebar main 3-dot File options button should have no tooltip');
  assert.ok(!html.includes('title="New note · N"') && html.includes('aria-label="New note" id="new-note-btn"') && !html.includes('id="new-note-btn" title=') && !html.includes('data-action="new-note" title=') && quiet.includes('#new-note-btn'), 'the + button should have no tooltip (including the aria-label fallback for icon-only buttons), but keeps its screen-reader label');
  assert.ok(!html.includes('⌘ N') && !html.includes('Ctrl/⌘ N'), 'no New note shortcut label should claim Cmd/Ctrl N');
  assert.ok(!html.includes('\'" title="Change icon">') && !html.includes("pin.title='Pinned to top'") && !html.includes("button.title='Jump to '"), 'file and folder rows should carry no built-in tooltip titles');
  assert.ok(!html.includes("open.title=name+' · Drag to reorder'") && !html.includes("remove.title='Remove from Favorites'"), 'favorite files should carry no built-in tooltip titles');
  assert.ok(!html.includes('title="Folder options"') && !html.includes('title="Password options"') && !html.includes('title="Copy a field"'), 'password tree rows should carry no built-in tooltip titles');
  const trashCss = html.match(/\.trash-deadline-tooltip\{[^}]+\}/)?.[0] || '';
  assert.ok(trashCss.includes('opacity:0') && html.includes('.trash-deadline-tooltip{transition:opacity 90ms ease-out}'), 'the Trash warning tooltip should fade like every other tooltip');
  assert.ok(html.includes('function hideTrashTooltip()') && html.includes('},95);else trashTooltip.hidden=true'), 'the Trash warning tooltip should fade out when the hover stops');
  assert.ok(quiet.includes("node.closest('.note-reading .editor,.note-reading .note-title')"), 'Read Mode content never gets the app tooltip');
  assert.ok(quiet.includes('silentTitles=chain.map') && quiet.includes("for(const el of chain)el.setAttribute('title','')"), 'Read Mode hover also strips the native title (including nested titles) so no delayed browser tooltip can appear');
  assert.ok(quiet.includes("for(const {el,title} of silentTitles)"), 'stripped Read Mode titles are restored when the hover ends');
});

test('routine imports skip review, while conflicts, encrypted files and backups keep it', async () => {
  let existing=[],dialogs=[];
  const element=()=>({children:[],textContent:'',append(...items){this.children.push(...items);},setAttribute(){}});
  const sandbox={
    visibleNotes:()=>existing,
    indexedFolderPath:()=>'',
    importDestinationPath:()=>'',
    defaultCreationFolder:()=>'',
    calElement:(tag,cls,text)=>{const el=element();el.textContent=text||'';return el;},
    $:()=>element(),
    Option:function(text,value){this.text=text;this.value=value??text;},
    showDialog:(title,body,submit)=>{dialogs.push({title,body,submit});return {open:true,addEventListener(){},close(){this.open=false;}};}
  };
  const ctx=vm.createContext(sandbox);
  vm.runInContext(section('async function reviewImportFiles(', 'async function commitReviewedImport('),ctx);
  const review=files=>{
    let settled=false;
    const promise=ctx.reviewImportFiles(files,{items:[]},file=>file.name,file=>Promise.resolve(file.text||''),'');
    promise.then(()=>settled=true,()=>settled=true);
    const opened=(async()=>{for(let i=0;i<50&&!dialogs.length&&!settled;i++)await new Promise(resolve=>setImmediate(resolve));})();
    return {promise,opened};
  };
  const md=(name,title)=>({name,text:'# '+title+'\nBody'});
  // Ordinary files with free names import immediately: no dialog at all.
  existing=[];dialogs=[];
  const routine=[md('one.md','One'),md('two.md','Two')];
  const routinePlan=await review(routine).promise;
  assert.equal(dialogs.length,0,'routine import should not open review');
  assert.deepEqual(routine.map(file=>routinePlan.get(file).action),['keep','keep']);
  assert.ok(Array.isArray(routinePlan.replacements));
  // A name that already exists in the destination keeps its review.
  existing=[{id:'old',title:'One',folder:null}];dialogs=[];
  const conflictFile=md('one.md','One'),conflict=review([conflictFile]);await conflict.opened;
  assert.equal(dialogs.length,1);assert.match(dialogs[0].body,/need review/);
  dialogs[0].submit();const conflictPlan=await conflict.promise;
  assert.equal(conflictPlan.get(conflictFile).action,'rename');
  // Two files fighting for the same new name also keep review.
  existing=[];dialogs=[];
  const dupA=md('a.md','Same'),dupB=md('b.md','Same'),duplicate=review([dupA,dupB]);await duplicate.opened;
  assert.equal(dialogs.length,1,'duplicate names within one import should be reviewed');
  dialogs[0].submit();await duplicate.promise;
  // Encrypted files and workspace backups always keep review.
  for(const [name,format] of [['Secret.notespace','workspace-encrypted'],['Backup.notespace','workspace-notes']]){
    existing=[];dialogs=[];
    const special={name,text:JSON.stringify({format})},specialReview=review([special]);await specialReview.opened;
    assert.equal(dialogs.length,1,format+' should be reviewed');
    dialogs[0].submit();const specialPlan=await specialReview.promise;
    assert.equal(specialPlan.get(special).separate,true);
  }
});

test('duplicating a file uses the folder copy naming rule, numbers repeats and announces the new name', () => {
  let nextId=0;const flashes=[];
  const w={notes:[
    {id:'src',title:'Study',folder:'f1'},
    {id:'copy1',title:'Study copy',folder:'f1'},
    {id:'copy2',title:'study copy 2',folder:'f1'},
    {id:'elsewhere',title:'Study copy 3',folder:'f2'},
    {id:'trashed',title:'Study copy 3',folder:'f1',deleted:123},
    {id:'alpha',title:'Alpha',folder:'f1'}
  ]};
  const ctx=vm.createContext({
    workspace:()=>w,noteBy:id=>w.notes.find(note=>note.id===id),uid:()=>'new-'+(++nextId),
    treeEntries:[],selected:new Set(),clearSelections(){ctx.selected.clear();},
    wikiKey:value=>String(value||'').trim().toLowerCase(),structuredClone,Date,
    changed:()=>{},renderTree:()=>{},flash:message=>flashes.push(message),
    inArchive:()=>false,isCanvasFile:()=>false,isMediaFile:()=>false,favoriteAction:()=>({text:'Favorite'}),
    moveArchiveItems:()=>{},cropImageDialog:()=>{},bulkRenameDialog:()=>{},renameNote:()=>{},moveDialog:()=>{},
    fileIconDialog:()=>{},exportDialog:()=>{},openNote:()=>{},flushPendingNoteHTML:()=>{},trashNotes:()=>{},setTimeout
  });
  vm.runInContext(section('function duplicateFolderName(', 'async function duplicateWorkspaceFolder(')+section('function fileActionItems(', 'function noteMenu('),ctx);
  const duplicateItem=(note,ids)=>ctx.fileActionItems(note,ids,'sidebar').find(item=>item.text==='Duplicate');
  // First repeat avoids copy/copy 2 in the same folder (the f2 and trashed Study copy 3 do not count).
  duplicateItem(w.notes[0],[w.notes[0].id]).run();
  assert.equal(w.notes.at(-1).title,'Study copy 3');
  assert.deepEqual([...ctx.selected],[w.notes.at(-1).id]);
  assert.deepEqual(flashes.at(-1),'Duplicated as Study copy 3.');
  // Duplicating again never reuses a name already shown.
  duplicateItem(w.notes[0],[w.notes[0].id]).run();
  assert.equal(w.notes.at(-1).title,'Study copy 4');
  // Duplicating a copy follows the same rule, and a batch names every result.
  const firstCopy=w.notes.find(note=>note.id==='copy1');
  duplicateItem(firstCopy,[firstCopy.id,w.notes.find(note=>note.id==='alpha').id]).run();
  assert.deepEqual(w.notes.slice(-2).map(note=>note.title),['Study copy copy','Alpha copy']);
  assert.match(flashes.at(-1),/Duplicated 2 files: Study copy copy, Alpha copy\./);
  assert.ok(!html.includes("src.title+' copy'"),'file duplication should not append copy blindly');
});

test('checklist scheduling reveals duration and its presets only after a start time is entered', () => {
  const timeInput={value:'',listeners:{},addEventListener(event,run){this.listeners[event]=run;}};
  const durationField={hidden:false},durationPresets={hidden:false};
  const elements={'#note-task-time':timeInput,'#note-task-duration-field':durationField,'.duration-presets':durationPresets,'#dialog':{close(){}}};
  let body='',submit=null;const stored=[],flashes=[];
  const w={};
  const ctx=vm.createContext({
    workspace:()=>w,esc:value=>value,calendarKey:()=>'2026-12-12',validCalendarKey:()=>true,
    calendarParseClock:()=>540,validCalendarTimeBlock:range=>range.end<=1440,
    calendarTasks:()=>[],storeCalendarTasks:(date,tasks)=>stored.push({date,tasks}),uid:()=>'task-1',
    flash:message=>flashes.push(message),$:(selector)=>elements[selector]||{},
    showDialog:(title,html,run)=>{body=html;submit=run;return {};}
  });
  vm.runInContext(section('function scheduleNoteChecklist(', 'function imageExtension('),ctx);
  ctx.scheduleNoteChecklist('Call Sam');
  assert.match(body,/id="note-task-duration-field"[^>]* hidden>/,'duration should start hidden');
  assert.match(body,/id="note-task-time"[^>]*>/,'start time should still be offered');
  assert.equal(durationField.hidden,true);assert.equal(durationPresets.hidden,true);
  timeInput.value='09:00';timeInput.listeners.input();
  assert.equal(durationField.hidden,false,'entering a start time should reveal duration');
  assert.equal(durationPresets.hidden,false,'duration presets should reveal with duration');
  timeInput.value='';timeInput.listeners.change();
  assert.equal(durationField.hidden,true,'clearing the start time should hide duration again');
  assert.equal(durationPresets.hidden,true);
  // Date-only scheduling still works with no time block.
  submit(new Map([['date','2026-12-12'],['text','Call Sam'],['start',''],['duration','60']]));
  assert.equal(stored.at(-1).tasks[0].text,'Call Sam');assert.equal(stored.at(-1).tasks[0].timeBlock,undefined);
  // Precise scheduling still works once a start time is present.
  submit(new Map([['date','2026-12-12'],['text','Call Sam'],['start','09:00'],['duration','60']]));
  assert.deepEqual(plain(stored.at(-1).tasks[0].timeBlock),{start:540,end:600});
});

test('restoring a trashed file is one action: fitting links return, unsafe links stay for review, and Undo reverses it', async () => {
  const ctx=trashLinkHelpers();
  const settle=async()=>{for(let i=0;i<5;i++)await new Promise(resolve=>setTimeout(resolve,0));};
  const owner={id:'owner',title:'Owner',source:'Before [[a]] after.'},target={id:'a',title:'A',source:'target'},w={id:'w',notes:[owner,target],folders:[],panes:[]};
  const deletionHistories=new Map(),selected=new Set(),selectedFolders=new Set(),flashes=[],dialogs=[];
  let confirmCalls=0;
  const toastEl={children:[],hidden:true,append(el){this.children.push(el);},focus(){}};
  Object.assign(ctx,{
    workspace:()=>w,noteBy:id=>w.notes.find(note=>note.id===id),sourceForNote:note=>note.source,setSourceNote:(note,source)=>note.source=source,
    sourceHistory:new Map(),sourceEditors:new WeakMap(),quietTrashChecks:new WeakSet(),wsLazy:new WeakSet(),wsLoadMany:async()=>{},
    flushPendingNoteHTML:()=>{},collapseEmptyPanes:()=>{},structuredClone,deletionHistories,selected,selectedFolders,
    currentPane:0,activeFolder:null,anchorId:null,toastTimer:0,calButton:(text,run,cls)=>({text,run,cls}),
    confirmAction:()=>{confirmCalls++;},flash:message=>flashes.push(message),invalidateWorkspaceIndex:()=>{},folderInTrash:()=>false,
    clearSelections:()=>{selected.clear();selectedFolders.clear();},changed:()=>{},render:()=>{},
    setTimeout,wikiNotePath:note=>note.title,esc:value=>String(value),showDialog:(title,body)=>{dialogs.push({title,body});return {close(){}};},
    $:selector=>selector==='#toast'?toastEl:{focus(){},append(){},close(){},hidden:true}
  });
  Object.assign(ctx,{treeEntries:[],clearTimeout});ctx.$$=()=>[];
  ctx.workspaceFileTimelines=new WeakMap();
  vm.runInContext(section('let fileHistoryOrder=', 'function recordFileImports(')+section('async function moveToTrash(', 'function isEditableTarget(')+section('function restoreWorkspaceFolders(', 'function confirmTrashRestore(')+section('function confirmTrashRestore(', 'function restoreTrashSelection('),ctx);

  // Safe case: the owner was edited at the front and its link position rebased along.
  ctx.trashNotes(['a'],true,[owner]);
  assert.ok(target.deleted);assert.equal(owner.source,'Before  after.');
  const edited='New '+owner.source;ctx.rebaseTrashLinkPositions(w.trashLinks,owner.source,edited);owner.source=edited;
  ctx.restoreTrashedNotes(['a']);await settle();
  assert.equal(confirmCalls,0,'restore should need no confirmation prompt');
  assert.equal(target.deleted,0);assert.equal(owner.source,'New Before [[a]] after.');assert.equal(w.trashLinks.length,0);
  assert.match(flashes.at(-1),/1 file restored\. 1 link restored\./);
  const undoButton=toastEl.children.at(-1);
  assert.equal(undoButton.text,'Undo');
  undoButton.run();
  assert.ok(target.deleted,'Undo should move the file back to Trash');assert.equal(owner.source,'New Before  after.');assert.equal(w.trashLinks.length,1);
  clearTimeout(ctx.toastTimer);

  // Unsafe case: the stored position no longer exists in the edited owner.
  const owner2={id:'owner2',title:'Second',source:'Keep [[b]] end'},target2={id:'b',title:'B',source:'bee'},ghostTarget={id:'c',title:'C',source:'cee',deleted:123};
  w.notes.push(owner2,target2,ghostTarget);w.trashLinks=[{owner:'ghost',target:'c',at:0,text:'[[c]]'}];
  ctx.trashNotes(['b'],true,[owner2]);assert.equal(owner2.source,'Keep  end');
  owner2.source='Hi';
  dialogs.length=0;flashes.length=0;
  ctx.restoreTrashedNotes(['b']);await settle();
  assert.equal(target2.deleted,0,'the file itself should still restore in one action');
  assert.equal(owner2.source,'Hi','an unsafe link should not be forced into the edited note');
  assert.ok(w.trashLinks.some(row=>row.target==='b'),'the unsafe link record should be kept for review');
  assert.match(flashes.at(-1),/1 link could not be restored and needs review/);
  assert.equal(dialogs.length,1);assert.equal(dialogs[0].title,'Links not restored');assert.match(dialogs[0].body,/\[\[b\]\]/);

  // A link whose original note is missing is also kept and named.
  dialogs.length=0;flashes.length=0;
  ctx.restoreTrashedNotes(['c']);await settle();
  assert.equal(ghostTarget.deleted,0);
  assert.ok(w.trashLinks.some(row=>row.target==='c'&&row.owner==='ghost'));
  assert.match(dialogs.at(-1).body,/original note not found/);
  clearTimeout(ctx.toastTimer);
});

test('auto-clean detects broken links without deleting them, and the dialog sends them to review', () => {
  const auto=section('async function autoCleanWorkspace(', 'function cleanUpWorkspaceDialog(');
  assert.ok(!auto.includes('deleteBrokenNoteLinks('),'auto-clean should not delete broken links');
  assert.ok(auto.includes('brokenLinksFound') && auto.includes('brokenLinksNeedingReview'));
  const dialog=section('function cleanUpWorkspaceDialog(', 'function sidebarFocusStorageKey(');
  assert.ok(dialog.includes('never deleted automatically'));
  assert.ok(dialog.includes('not deleted. Review them in Broken links below.'));
  assert.ok(!dialog.includes('Deletes broken links, unused attachments'));
  assert.ok(dialog.includes("data-clean-action=\"links\"") && dialog.includes('Delete selected'),'manual reviewed deletion of broken links should stay available');
});

test('the note editor menu no longer offers View / edit Markdown', () => {
  assert.ok(!html.includes('View / edit Markdown'));
  assert.ok(!html.includes('function sourceDialog('),'the dialog only that menu item opened should be gone with it');
  const note={id:'n1',title:'Note'},pane={active:'n1'};
  let items=null;
  const ctx=vm.createContext({
    workspace:()=>({panes:[pane]}),noteBy:()=>note,paneViews:new Map(),currentPane:0,
    flushPendingNoteHTML:()=>{},activeSourceEditor:()=>({isReadOnly:()=>false}),
    isCanvasFile:()=>false,isMediaFile:()=>false,openNoteFind:()=>{},
    canvasGuidesMenuItem:()=>({text:'Guides'}),canvasFramelessMenuItem:()=>({text:'Frameless'}),canvasSelectionMenuItem:()=>({text:'Selection'}),
    fileActionItems:()=>[{text:'Export note...'}],menuAt:(entries)=>{items=entries;}
  });
  vm.runInContext(section('function documentMenu(', 'let paneHoverCloseTimer=0;'),ctx);
  ctx.documentMenu({},0);
  const texts=items.filter(item=>typeof item==='object').map(item=>item.text);
  assert.ok(!texts.includes('View / edit Markdown'));
  assert.ok(texts.includes('Find and replace\u2026'),'find in the editor menu should keep working');
});

test('every time input gets the custom app-styled picker and keeps its value for existing code', () => {
  class FakeEl{
    constructor(tag){this.tagName=String(tag).toUpperCase();this.children=[];this.dataset={};this.attributes={};this.listeners={};this.className='';this.value='';this.hidden=false;this.textContent='';this.tabIndex=0;this.dispatched=[];this.parentNode=null;
      const classes=new Set();this.classList={add:name=>classes.add(name),contains:name=>classes.has(name)};}
    append(...kids){for(const kid of kids){kid.parentNode=this;this.children.push(kid);}}
    prepend(kid){kid.parentNode=this;this.children.unshift(kid);}
    addEventListener(event,run){(this.listeners[event] ||= []).push(run);}
    removeEventListener(){}
    setAttribute(name,value){this.attributes[name]=value;}
    getAttribute(name){return this.attributes[name] ?? null;}
    dispatchEvent(event){this.dispatched.push(event.type);return true;}
    focus(){this.focused=true;}
    after(sibling){const siblings=this.parentNode.children;siblings.splice(siblings.indexOf(this)+1,0,sibling);sibling.parentNode=this.parentNode;}
    contains(node){return node===this||this.children.some(child=>child.contains?.(node));}
    click(){for(const run of this.listeners.click||[])run();}
  }
  const makeInput=attrs=>{const input=new FakeEl('input');Object.assign(input,attrs);input.attributes['aria-label']=attrs.label||'';return input;};
  const wire=inputs=>{
    const ctx=vm.createContext({
      document:{createElement:tag=>new FakeEl(tag),addEventListener(){},removeEventListener(){}},
      Option:function(text,value){this.text=text;this.value=value??text;},
      Event:function(type){this.type=type;}
    });
    vm.runInContext(section('function wireCustomTimePickers(', 'function wireDurationPresets('),ctx);
    const root=new FakeEl('div');root.querySelectorAll=()=>inputs;for(const input of inputs)root.append(input);
    ctx.wireCustomTimePickers(root);
    return inputs.map(input=>{
      const wrap=input.parentNode===root?root.children.find(child=>child.className==='ws-time-picker'):null;
      const picker=wrap||input.afterPicker;
      return {input,wrap:root.children.find(child=>child.className==='ws-time-picker'),panel:root.children.find(child=>child.className==='ws-time-picker')?.children.find(child=>child.className==='ws-time-panel')};
    });
  };
  const partsOf=picker=>{
    const [button,panel]=picker.wrap.children.filter(child=>child!==picker.input);
    const [fields,actions]=panel.children;
    return {button,panel,hour:fields.children[0],minute:fields.children[1],meridiem:fields.children[2],actions,buttonLabel:button.children[0]};
  };

  // A required time with a value: picker shows it, setting a new time writes the hidden value holder.
  const required=makeInput({value:'09:00',step:'60',name:'start',required:true});
  const [first]=wire([required]);const firstParts=partsOf(first);
  assert.ok(required.classList.contains('ws-time-value'));
  assert.equal(firstParts.buttonLabel.textContent,'9:00 AM');assert.equal(firstParts.panel.hidden,true);
  assert.ok(!firstParts.actions.children.some(button=>button.textContent==='Clear'),'required times should have no Clear');
  firstParts.button.click();
  assert.equal(firstParts.panel.hidden,false);assert.equal(firstParts.hour.value,'9');assert.equal(firstParts.minute.value,'0');assert.equal(firstParts.meridiem.value,'AM');
  firstParts.hour.value='12';firstParts.minute.value='30';firstParts.meridiem.value='PM';
  firstParts.actions.children.find(button=>button.textContent==='Set time').click();
  assert.equal(required.value,'12:30');assert.equal(firstParts.buttonLabel.textContent,'12:30 PM');
  assert.deepEqual(required.dispatched,['input','change'],'existing listeners should hear the change');

  // An optional 15-minute-step time: quarter-hour choices only, and it can be cleared.
  const optional=makeInput({value:'',step:'900',name:'start',required:false});
  const [second]=wire([optional]);const secondParts=partsOf(second);
  assert.equal(secondParts.buttonLabel.textContent,'Not set');
  secondParts.button.click();
  assert.deepEqual(secondParts.minute.children.map(option=>option.value),['0','15','30','45']);
  secondParts.hour.value='9';secondParts.minute.value='15';secondParts.meridiem.value='AM';
  secondParts.actions.children.find(button=>button.textContent==='Set time').click();
  assert.equal(optional.value,'09:15');
  secondParts.button.click();
  secondParts.actions.children.find(button=>button.textContent==='Clear').click();
  assert.equal(optional.value,'');assert.equal(secondParts.buttonLabel.textContent,'Not set');

  // Midnight at the end of the day displays as 12:00 AM.
  const midnight=makeInput({value:'24:00',step:'60',name:'end',required:true});
  const [third]=wire([midnight]);const thirdParts=partsOf(third);
  assert.equal(thirdParts.buttonLabel.textContent,'12:00 AM');
  thirdParts.button.click();assert.equal(thirdParts.hour.value,'12');assert.equal(thirdParts.meridiem.value,'AM');

  // Wiring covers every dialog the app opens, the rehearsal rows, and Calendar settings still has its three time fields.
  assert.ok(section('function showDialog(', 'function askName(').includes('wireCustomTimePickers(d);'));
  assert.ok(html.includes('wireCustomTimePickers(row);'),'day-plan rehearsal rows should be wired too');
  assert.equal((section("const d=showDialog('Calendar settings',", 'function calendarUpdateOptions(').match(/type="time"/g)||[]).length,3);
  assert.match(html,/\.ws-time-panel\{[^}]*background:var\(--side\)/,'the picker panel should use the app surface colour');
  assert.match(html,/\.ws-time-value\{[^}]*opacity:0/,'the native picker surface should be hidden');
});

test('Canvas card previews show working heading and list toggles with the editor fold keys', () => {
  const decorate=section('function decorateCanvasTextSections(', 'function syncCard(');
  assert.match(decorate,/content\.querySelectorAll\('h1,h2,h3,h4,h5,h6,p,li'\)/);
  assert.match(decorate,/add\(el,targets,'heading',depth,canvasSectionLabel\(el\)\)/,'a heading folds following siblings until a heading of the same or higher level');
  assert.match(decorate,/add\(el,\[\.\.\.el\.children\]\.filter\(child=>\/\^\(UL\|OL\)\$\/\.test\(child\.tagName\)\)/,'a list item with a nested list folds that nested list');
  assert.match(decorate,/el\.parentElement\?\.tagName!=='LI'/,'a loose-list paragraph is covered by its item, not double counted');
  assert.match(decorate,/const next=el\.nextElementSibling;\s*if\(next&&\/\^\(UL\|OL\)\$\/\.test\(next\.tagName\)\)add\(el,\[next\],'list',0/,'a paragraph before a list folds that list');
  assert.ok(decorate.indexOf("for(const list of content.querySelectorAll('ul,ol'))")>decorate.indexOf("add(el,[next],'list',0"),'first-item list toggles are counted after the main pass, like the editor extra pass');
  assert.match(decorate,/list\.parentElement\?\.tagName==='LI'\)continue/,'only top-level lists get a first-item toggle hiding the remaining rows');
  assert.match(decorate,/JSON\.stringify\(\[kind,depth,label\]\)/,'keys use the same [kind, depth, label] shape as editor foldedSections');
  assert.match(decorate,/new Set\(item\.formatting\?\.\s*foldedSections\|\|\[\]\)/,'saved folds are applied to the preview');
  assert.match(decorate,/section\.targets\.forEach\(target=>target\.classList\.add\('section-hidden'\)\)/);
  assert.match(decorate,/model\.foldedSections=\[\.\.\.next\];saveCanvasTextModel\(item,model\);/,'clicking a preview toggle persists through the canvas text model');
  assert.ok(section('function syncCard(', 'function renderItems(').includes('decorateCanvasTextSections(content,item);'),'the detailed preview decorates after rendering');
  assert.match(html,/\.canvas-text-preview h3\{font-size:1\.12em\}/);
  assert.match(html,/\.canvas-text-preview h4,\.canvas-text-preview h5,\.canvas-text-preview h6\{font-size:1em\}/);
  assert.match(html,/\.canvas-markdown-content\.canvas-has-sections\{padding-left:20px\}/,'toggles get a gutter inside the card');
});

test('Home has no New note button and Scratchpad takes its place', () => {
  const home=section('function mountHome(', 'function newCanvas(');
  assert.ok(!home.includes('home-new-note') && !home.includes("calButton('New note'"), 'the Home New note button is gone');
  assert.ok(home.includes('scratchRegion.append(scratch);') && home.includes('wallpaperRegion.append(fullscreen,wallpaperButton);'), 'Scratchpad is the first Home action where New note used to be');
  assert.ok(!html.includes('home-new-note'), 'no dead Home New note styles or hooks remain');
  assert.ok(html.includes("['Create a note from Home','N']"), 'shortcut help no longer points at the removed button');
});

test('creation menu shows the actual N, F and C keys, and the + button has no tooltip', () => {
  const creation=section('function showCreationOptions({focusItem=true}={}){', 'creationButton.onclick');
  assert.ok(creation.includes("{text:'New note',icon:'plus',shortcut:'N'"), 'New note shows its N key');
  assert.ok(creation.includes("{text:'New folder',icon:'folderPlus',shortcut:'F'"), 'New folder shows its F key');
  assert.ok(creation.includes("{text:'New canvas',icon:'graph',shortcut:'C'"), 'New canvas shows its C key');
  assert.ok(!html.includes('id="new-note-btn" title=') && html.includes('aria-label="New note" id="new-note-btn"'), 'the + button carries no title tooltip');
  assert.ok(html.includes("named+'|(?<=·\\\\s)[A-Z0-9]'"), 'the tooltip renderer turns the separator key into a key chip like Keyboard shortcuts');
});

test('menus, buttons and text fields show no shared focus ring or glow', () => {
  assert.ok(html.includes(':focus-visible{outline:none}'), 'focus outlines are reset app-wide so browser default rings cannot appear');
  assert.ok(!html.includes('--focus-glow'), 'the shared focus glow token and every use are gone');
  for (const rule of [
    ':is(button,input,select,textarea,[tabindex]):focus-visible{outline:none;border-color:var(--accent)',
    ':is(#menu,#dialog,#toast,#save-warning,#reminder-toast) :is(button,select,a):focus-visible{',
    '#dialog button:focus-visible{outline:',
    '.inline-name:focus-visible,#name-field:focus-visible',
    '.vault-field .vault-input-row:focus-within{border-color:var(--accent);box-shadow',
    '.menu .tab-group-color:hover,.tab-group-color:hover{background:var(--swatch);filter:none;box-shadow:0 0 0 3px',
    'button.ws-segment-button:not(:disabled):focus-visible{outline:',
    '.ws-nav-row.ws-nav-current:focus-visible{outline:',
    '#tree .tree-row:focus-visible{outline:',
    '.note-find-row :is(input,button):focus-visible{outline:',
    '.image-row-tools button:focus-visible{outline:',
    '.pdf-control:focus-visible,.pdf-thumbnail:focus-visible{outline:',
    '.cal-navigation button:focus-visible,.cal-modes button:focus-visible',
    '#selection-toolbar .format-toolbar-row button:focus-visible,#format-menu-panel button:focus-visible',
    '.canvas-floating-bar button:focus-visible{outline:',
    '.canvas-card[data-selected=true]{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px'
  ]) assert.ok(!html.includes(rule), rule.slice(0,72)+' is removed');
  assert.ok(html.includes('@media(forced-colors:active){:is(#menu,#dialog,#toast,#save-warning,#reminder-toast) :focus-visible{outline:2px solid Highlight}}'), 'forced-colors mode keeps a system focus outline for accessibility');
});

test('the View menu no longer offers Hide sidebar', () => {
  const view=section('function paneMenu(anchor,index,options){', 'function noteInsertMenu(');
  assert.ok(!view.includes('Hide sidebar') && !view.includes('Show sidebar') && !view.includes('toggleSidebar'), 'Hide/Show sidebar is gone from the View dropdown');
  assert.ok(!view.includes("{label:'View'}") && view.includes('const entries=[];'), 'the View heading is gone from the dropdown');
  assert.ok(!view.includes("entries.push('-',{label:'Layout'})") && view.includes("entries.push({label:'Layout'});"), 'no horizontal rule sits before Layout; the Layout heading follows the view options directly');
  assert.ok(html.includes('function toggleSidebar(){setSidebarHidden(!settings().sidebarHidden);}'), 'sidebar toggling itself still works from its button and shortcut');
  assert.ok(!html.includes(">View'+icon('down')") && html.includes("aria-label=\"View options\" data-pane-hover-menu>'+icon('down')+'</button>"), 'the pane button keeps only its chevron, with no View text');
  assert.ok(!html.includes("button.firstChild.textContent=mode==='standard'") && html.includes("button.setAttribute('aria-label','View options · '+name);"), 'no mode or View text is written into the chevron-only button; the mode remains in its accessible label');
});

test('.pass export and import treat the password as optional, like workspaces', () => {
  const exportFn=section('function protectedExport(', 'function unlockImport(');
  assert.ok(exportFn.includes("const optional=['workspace','passwords'].includes(kind)"), 'both export kinds share the optional-password path');
  assert.ok(exportFn.includes("kind==='workspace'?'Export workspace':'Export passwords'"), 'the dialog is titled for passwords too');
  assert.ok(exportFn.includes('A blank password leaves all exported passwords unencrypted. You will need the password to import an encrypted .pass file.'), 'the .pass dialog explains the blank-password choice');
  assert.ok(exportFn.includes("const unencrypted=optional&&!password&&!confirmation;"), 'a blank password exports plainly for both kinds');
  assert.ok(exportFn.includes("!window.confirm('This file includes passwords without encryption. Anyone with the file can read them. Export without encryption?')"), 'the plaintext-password warning calls the browser confirm dialog instead of a shadowed local variable');
  assert.ok(!exportFn.includes("confirm=String(values.get('confirm')||'')"), 'the confirmation field value does not shadow the confirm function');
  assert.ok(exportFn.includes("if(password.length<8){error.textContent='Use at least 8 characters.';return;}"), 'a chosen password still needs 8 characters and matching confirmation');
  const importFn=section('async function importFiles(', '/* In-note find/replace');
  assert.ok(importFn.includes("if(data.format==='workspace-passwords'){passwordCount+=importPasswordFile(data);continue;}"), 'a plain .pass file imports directly with no password prompt');
  assert.ok(importFn.includes("if(data.format==='workspace-encrypted'){data=await unlockImport(data,f.name);"), 'only an encrypted .pass file asks for its password, like an encrypted workspace');
  assert.ok(html.includes("'Saved locally · export password optional'") && !html.includes('exports encrypted'), 'the vault note no longer claims exports are always encrypted');
});

test('the + button opens its menu on hover, creates nothing itself, and has no chevron', () => {
  assert.ok(!html.includes('id="create-options"') && !html.includes('Creation options'), 'the chevron button is gone');
  assert.ok(html.includes('id="new-note-btn" aria-haspopup="menu" aria-controls="menu" aria-expanded="false"'), 'the + button carries the menu semantics instead');
  const creation=section('const creationButton=', 'function canvasGuidesMenuItem(');
  assert.ok(creation.includes("creationButton.addEventListener('pointerenter'"), 'hovering + opens the menu');
  assert.ok(creation.includes('showCreationOptions({focusItem:false})'), 'a hover opening does not steal keyboard focus into the menu');
  assert.ok(creation.includes("$('#menu').addEventListener('pointerenter'") && creation.includes('cancelCreationClose()'), 'moving into the dropdown keeps it open');
  assert.ok(creation.includes("$('#menu').addEventListener('pointerleave'") && creation.includes('closeCreationMenuSoon()'), 'leaving the dropdown closes it');
  assert.ok(creation.includes("if(event.pointerType==='touch')return;"), 'touch taps still use the click toggle instead of hover');
  assert.ok(creation.includes("if(creationMenuIsOpen()){cancelCreationClose();closeMenu();}"), 'clicking + toggles the menu rather than creating a note');
  assert.ok(!creation.includes('creationButton.onclick=showCreationOptions'), 'the old click-to-open wiring is replaced');
  assert.ok(html.includes('function menuAt(items,anchor,restored=null,options={})') && html.includes('options.focus!==false&&currentMenuModel===model'), 'menus can open without auto-focusing, for hover');
  assert.match(html,/#menu\.creation-menu:not\(\[hidden\]\)\{animation:workspace-creation-in/);
  assert.match(html,/@keyframes workspace-creation-in\{from\{opacity:\.55;transform:translateY\(-3px\) scale\(\.98\)\}\}/);
  assert.match(html,/#menu\.creation-menu\.is-closing\{opacity:0;transform:translateY\(-2px\) scale\(\.99\);transition:opacity 120ms/);
});

test('file tree hover and selection highlights are darkened, scoped to the tree', () => {
  const quiet=[
    '#tree .tree-row:hover{background:color-mix(in srgb,var(--hover) 78%,#000)}',
    '#tree .tree-row.selected,#tree .tree-row.drag-over{background:color-mix(in srgb,var(--select) 78%,#000)}',
    '#tree .ws-nav-pill{background:color-mix(in srgb,var(--ws-nav-raised) 78%,#000)}',
    'body #tree .ws-nav-pill{background:color-mix(in srgb,var(--file-row-selection) 78%,#000)}',
    '#tree .tree-row.ws-nav-overlay.selected:not(.ws-nav-current){background:color-mix(in srgb,var(--select) 78%,#000)!important}',
    'body #tree .note-row.ws-nav-overlay.selected:not(.ws-nav-current){background:color-mix(in srgb,var(--file-row-multiselection) 78%,#000)!important}'
  ];
  for(const rule of quiet)assert.ok(html.includes(rule), 'tree highlight should use the darkened mix: '+rule);
  assert.ok(html.includes('--hover:#292927') && html.includes('--select:#34332F') && html.includes('--file-row-selection:#35332e'), 'the global hover and selection colours are unchanged outside the tree');
  assert.ok(html.includes('.tree-row:hover{background:var(--hover);color:var(--text)}'), 'the shared tree-row hover rule is unchanged; only the #tree-scoped rules darken it');
});

test('View menu checkboxes keep the menu open while the option is applied', () => {
  const menu=section('function paneMenu(anchor,index,options){', 'function noteInsertMenu(');
  for(const mode of ['write','read','standard','focus'])
    assert.ok(menu.includes("setPaneViewMode('"+mode+"',true)"), mode+' keeps the View menu open from its checkbox');
  const setMode=section('function setPaneViewMode(', 'function syncWritingFocus(');
  assert.ok(setMode.includes('function setPaneViewMode(mode,keepMenu=false)') && setMode.includes('if(!keepMenu)closeMenu()'), 'view mode changes only close the menu when not asked to keep it');
  assert.ok(setMode.includes("toggleNoteReading(mode==='read',keepMenu)"), 'reading changes inherit the keep-open choice');
  const focus=section('function toggleWritingFocus(', 'document.addEventListener(\'keydown\',e=>{\n if($(\'#dialog\').open)return;');
  assert.ok(focus.includes('function toggleWritingFocus(enabled=!writingFocusPane,keepMenu=false)') && focus.includes('if(!keepMenu)closeMenu()'), 'focus mode changes only close the menu when not asked to keep it');
  const reading=section('function toggleNoteReading(', 'let writingFocusPane');
  assert.ok(reading.includes('keepMenu=false') && reading.includes('if(!keepMenu)closeMenu()') && reading.includes('toggleWritingFocus(false,keepMenu)'), 'read/write toggles only close the menu when not asked to keep it');
  assert.ok(html.includes("if((e.metaKey||e.ctrlKey)&&e.shiftKey&&e.key==='Enter'){e.preventDefault();e.stopPropagation();toggleWritingFocus();}"), 'the keyboard focus shortcut still uses the default closing behaviour');
  assert.ok(html.includes("if(!e.target.closest('#menu')&&!(currentMenuButton&&e.target.closest('button')===currentMenuButton))closeMenu()"), 'clicking away from the menu and its button still dismisses it');
});

test('the storage bar ends match: sub-visible segments are not rendered after the last visible one', () => {
  const mount=section('function mountStorageBreakdown(', 'async function showStorageHealth(');
  assert.ok(mount.includes('const minVisibleBytes=total*2/Math.max(bar.clientWidth||450,100);'), 'segments under about 2px wide at the bar width are skipped');
  assert.ok(mount.includes('if(!row.bytes||row.bytes<minVisibleBytes)continue;'), 'a zero-width trailing segment cannot leave the visible end square');
  assert.ok(html.includes('.storage-segment:first-child{border-top-left-radius:inherit;border-bottom-left-radius:inherit}') && html.includes('.storage-segment:last-child{border-top-right-radius:inherit;border-bottom-right-radius:inherit}'), 'the first and last visible segments mirror each other with inherited end radii');
  assert.ok(html.includes('.storage-segment:last-child{border-right:0}'), 'the last visible segment carries no divider line at the right end');
  assert.ok(!/\.title\s*=/.test(mount), 'storage segments carry no native tooltip');
  assert.ok(html.includes(".storage-bar,#tree .tree-row"), 'the storage bar is excluded from the shared hover tooltip');
});

test('storage segments share one neutral gray top glow with no bottom shadow', () => {
  const css=html.slice(html.indexOf('.storage-breakdown{'),html.indexOf('.storage-detail{',html.indexOf('.storage-breakdown{')));
  assert.ok(css.includes('.storage-segment{--storage-glow:#FFFFFF;'), 'all segments share one glow colour');
  assert.ok(css.includes('background:color-mix(in srgb,#808080 30%,transparent);'), 'every segment rests on the same flat neutral gray fill');
  assert.ok(css.includes('.storage-segment::after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:.38;transition:opacity 380ms var(--motion-ease);background:linear-gradient(to bottom,color-mix(in srgb,var(--storage-glow) 22%,transparent) 0%,color-mix(in srgb,var(--storage-glow) 8%,transparent) 24%,transparent 55%)}'), 'the glow fades from the top and stops before the bottom so it leaves no dark shadow');
  assert.ok(!css.includes('data-category='), 'no category gets its own colour');
  assert.ok(!css.includes('--storage-glow-bottom') && !css.includes('--storage-glow-top'), 'there is no separate bottom tone');
  const colors=[...css.matchAll(/#([0-9a-fA-F]{6})\b/g)].map(m=>m[1].toUpperCase());
  assert.ok(colors.length>=3 && colors.every(c=>c.slice(0,2)===c.slice(2,4)&&c.slice(2,4)===c.slice(4,6)), 'every colour in the storage bar is grayscale');
  assert.ok(css.includes('#dialog .storage-segment:is(:hover,:focus-visible){background:color-mix(in srgb,#A6A6A6 34%,transparent);outline:none;box-shadow:none}'), 'hover and keyboard focus brighten the gray fill without a border ring');
  assert.ok(css.includes('#dialog .storage-segment:is(:hover,:focus-visible)::after{opacity:1}'), 'the lit state fades the glow in to full strength');
  assert.ok(css.includes('@media(prefers-reduced-motion:reduce){.storage-segment,.storage-segment::after{transition:none!important}}'), 'reduced motion keeps the glow without fading');
  assert.ok(!css.includes('outline:1px solid var(--muted)'), 'segments carry no outline glow');
});

test('text selection is neutral gray with softly rounded corners', () => {
  assert.ok(html.includes('::selection{background:transparent;color:#FFFFFF}.selection-mark{position:fixed;left:0;top:0;z-index:31;pointer-events:none;background:#242424;border-radius:4px;mix-blend-mode:lighten}'), 'native selection is transparent and ordinary selections use rounded gray overlays');
  assert.ok(html.includes('@media(forced-colors:active){::selection{background:Highlight;color:HighlightText}.selection-mark{display:none}}'), 'high contrast mode falls back to the system selection colours');
  const overlay=section('function clearSelectionMarks(', '\ninit().then(checkTaskReminders)');
  assert.ok(overlay.includes('function mirroredSelectionRects(el)') && overlay.includes("if(active&&(active.tagName==='TEXTAREA'||active.tagName==='INPUT'))") , 'selections inside inputs and textareas get measured too');
  assert.ok(overlay.includes("mark.style.transform='translate3d('+r.left+'px,'+r.top+'px,0)';"), 'highlight pieces follow each selected line rect');
  assert.ok(overlay.includes("document.addEventListener('scroll',scheduleSelectionMarks,true);") && overlay.includes("window.addEventListener('resize',scheduleSelectionMarks);"), 'highlights follow scrolling and window resizing');
});

test('dragging from a divider, equation or preview at the end of a note extends the selection', () => {
  const drag=section('function dragSelectFrom(', 'root.onpointerdown=e=>{');
  assert.ok(drag.includes("if(e.button!==0||e.pointerType==='touch')return;"), 'only a primary mouse or pen press starts a kept-alive drag');
  assert.ok(drag.includes('document.caretRangeFromPoint?.(event.clientX,event.clientY)') && drag.includes('document.caretPositionFromPoint?.(event.clientX,event.clientY)'), 'the drag target is resolved from the pointer position');
  assert.ok(drag.includes('if(!node||!root.contains(node))return;'), 'pointer positions outside the note do not move the selection');
  assert.ok(drag.includes('const pos=editorOffset(node,offset);') && drag.includes('if(pos!==anchor)setEditorSelection({from:anchor,to:pos});'), 'moving extends the selection from the revealed caret to the pointer position');
  assert.ok(drag.includes("document.addEventListener('pointermove',move,true);") && drag.includes("document.removeEventListener('pointermove',move,true);") && drag.includes("document.addEventListener('pointerup',stop,true);"), 'the drag listeners are removed on pointer up');
  const pointer=section('root.onpointerdown=e=>{', 'root.onblur=');
  assert.ok(pointer.includes('dragSelectFrom(end,e);'), 'pressing a divider reveals its end caret and keeps the drag alive from there');
  assert.ok(pointer.includes('dragSelectFrom(editorCursor.from,e);'), 'pressing an equation reveals its source caret and keeps the drag alive from there');
  assert.ok(pointer.includes('dragSelectFrom(start,e);'), 'pressing a live preview reveals its start caret and keeps the drag alive from there');
  assert.ok(pointer.includes('dragSelectFrom(position,e);'), 'pressing an untitled callout head keeps the drag alive from the revealed caret');
});

test('Backspace on an empty first line removes that line and moves the rest up', () => {
  const calls=[];
  const ctx=vm.createContext({editorBlocks:[],editorBlockAt:()=>0,replaceEditorText:(text,range)=>calls.push({text,range})});
  vm.runInContext(section('function deleteHorizontalRule(', 'function handleEditorInput('),ctx);
  const blank=(source,after,type='paragraph')=>{ctx.editorBlocks=[{start:0,source,after,token:{type}}];calls.length=0;return ctx.deleteEmptyFirstLine({from:0,to:0});};
  assert.equal(blank('','\n'),true,'an empty first line is deleted');
  assert.deepEqual(plain(calls),[{text:'',range:{from:0,to:1}}],'deleting the first line removes its newline so the line below moves up');
  assert.equal(blank('   ','\n'),true,'a whitespace-only first line is deleted as a whole line');
  assert.deepEqual(plain(calls),[{text:'',range:{from:0,to:4}}],'the whitespace and its newline are removed together');
  assert.equal(blank('abc','\n'),false,'a first line with text is not deleted by this rule');
  assert.equal(blank('',''),false,'the only line of an empty note has nothing below to move up');
  assert.equal(blank('','\n','heading'),false,'only a blank paragraph line counts as an empty first line');
  ctx.editorBlocks=[{start:0,source:'',after:'\n',token:{type:'paragraph'}}];calls.length=0;
  assert.equal(ctx.deleteEmptyFirstLine({from:1,to:1}),false,'the caret must be at the very start of the empty line');
  assert.equal(ctx.deleteEmptyFirstLine({from:0,to:1}),false,'a selection is not a caret on the empty line');
  assert.deepEqual(calls,[],'no deletion happens outside the empty-first-line case');
  const input=section('function handleEditorInput(', 'function captureNativeEditorInput(');
  assert.ok(input.includes('if (e.inputType === "deleteContentBackward" && deleteEmptyFirstLine(t))'), 'the editor input path deletes an empty first line on Backspace');
  const key=section('function editorKey(', 'function selectionTouchesMath(');
  assert.ok(key.includes('if (!t && !e.altKey && e.key === "Backspace" && deleteEmptyFirstLine(n))'), 'the key path deletes an empty first line on a plain Backspace');
});

test('PDF toolbar icon buttons are icon-only; Fit and Export keep their text', () => {
  const controls=section('const pdfControl=', 'const download=asset?');
  assert.ok(controls.includes("const pdfControl=(action,label,graphic,toggle=false,more='')=>"), 'pdfControl renders its icon with no visible short label');
  for(const short of ['Facing','Scroll','Thumbnails','Rotate','Bookmark','Bookmarks','Page №','Compare'])
    assert.ok(!controls.includes(",'"+short+"')"), short+' is not shown beside its toolbar icon');
  assert.ok(!html.includes('pdf-control-label'), 'the toolbar label styling is gone');
  assert.ok(controls.includes('aria-label="Bookmarks and page options"'), 'the bookmark controls are grouped under their own heading');
  assert.ok(controls.includes("pdfControl('compare','Compare PDF in split',icon('compare'))"), 'the full tooltip and screen-reader labels are unchanged');
  assert.ok(html.includes('data-viewer="fit" title="Fit to pane" aria-label="Fit to pane">Fit</button>'), 'the Fit button keeps its text');
  assert.ok(html.includes('data-viewer="export-pages" title="Export selected pages as PDF" aria-label="Export selected pages as PDF" disabled>Export…</button>'), 'the Export button keeps its text');
});

test('PDF toolbar icons show their action instead of cryptic glyphs', () => {
  for(const name of ['bookmark','numbering','facing','pdfScroll','rotateCw','compare'])
    assert.match(html,new RegExp("paths\\."+name+"='"), name+' has its own contextual icon');
  const controls=section('const pdfControl=', 'const download=asset?');
  assert.ok(controls.includes("icon('facing')"), 'facing pages shows two pages side by side');
  assert.ok(controls.includes("icon('pdfScroll')") && !controls.includes('scrollIcon'), 'continuous scroll shows stacked pages with scroll chevrons');
  assert.ok(controls.includes("icon('grid')") && !controls.includes("'▦'"), 'thumbnails uses the shared page-grid icon');
  assert.ok(controls.includes("icon('rotateCw')") && !controls.includes("'↻'"), 'rotate uses a clockwise arrow icon');
  assert.ok(controls.includes("icon('bookmark')"), 'bookmarking uses a bookmark ribbon');
  assert.ok(controls.includes("pdfControl('bookmarks','Open saved bookmarks',icon('down')"), 'saved bookmarks is a lone down chevron attached to the bookmark button');
  assert.ok(!controls.includes("icon('bookmark')+icon('down')"), 'the chevron button carries no second ribbon');
  assert.ok(html.includes('.pdf-reader .file-toolbar [data-viewer=bookmark]{border-radius:4px 0 0 4px}'), 'the bookmark button is squared off where the chevron attaches');
  assert.ok(html.includes('.pdf-reader .file-toolbar [data-viewer=bookmarks]{border-radius:0 4px 4px 0;margin-left:-2px;padding:4px 4px;min-width:20px}'), 'the chevron button sits directly against the bookmark button with no gap');
  assert.ok(!controls.includes("icon('star')"), 'the star is no longer used for PDF bookmarks');
  assert.ok(controls.includes("icon('numbering')"), 'page numbering uses a number sign instead of a gear');
  assert.ok(controls.includes("icon('compare')"), 'compare shows two pages in split panes');
  assert.ok(html.includes("{selector:'[data-viewer=\"numbering\"]',priority:1,label:'Page numbering',icon:'numbering'}"), 'the overflow menu uses the same numbering icon');
  assert.ok(html.includes("{selector:'[data-viewer=\"facing\"]',priority:9,label:'Facing pages',icon:'facing'}"), 'the overflow menu uses the same facing icon');
  assert.ok(html.includes("{selector:'[data-viewer=\"scroll\"]',priority:10,label:'Continuous scroll',icon:'pdfScroll'}"), 'the overflow menu uses the same scroll icon');
  assert.ok(html.includes("icon:'bookmark',run:()=>goTo(b.page)"), 'saved bookmark entries use the ribbon icon');
});

test('PDF bookmarks can be deleted from the current page and from Manage bookmarks', () => {
  const toggle=section('function toggleBookmark(', 'function openPageNumbering(');
  assert.ok(toggle.includes('savePdfBookmarks(w,asset,bookmarks.filter(b=>b!==removed))'), 'clicking the filled bookmark button removes the current page bookmark');
  assert.ok(toggle.includes("calButton('Undo'"), 'removing it offers Undo');
  const dialog=section('function pdfBookmarksDialog(', '// Routine imports skip review.');
  assert.ok(dialog.includes("calButton('×',()=>{save(bookmarks().filter(x=>x.id!==b.id));draw();})"), 'the Manage bookmarks dialog deletes a bookmark with its × button');
  const menu=section('function bookmarkMenu(', 'function toggleBookmark(');
  assert.ok(menu.includes("text:'Manage bookmarks…'"), 'the chevron dropdown reaches the dialog that deletes bookmarks');
});

test('rapid PDF zooms coalesce into one scheduled draw with instant page resizing', () => {
  const scheduled=section('function scheduleDraw(', 'function zoom(factor,');
  assert.ok(scheduled.includes('drawFrame=requestAnimationFrame(runScheduledDraw)'), 'scheduled draws run at most once per frame');
  assert.ok(scheduled.includes('if(drawInFlight)drawAgain=true;'), 'requests during a render queue one follow-up draw instead of stacking renders');
  assert.ok(scheduled.includes('drawInFlight=draw();'), 'the scheduled draw runs the normal viewer draw');
  const zoomSection=section('function zoom(factor,', 'function goTo(page)');
  assert.ok(zoomSection.includes('void scheduleDraw();'), 'PDF zoom schedules a coalesced draw');
  assert.ok(!zoomSection.includes('draw().then'), 'PDF zoom no longer starts a full render per wheel tick');
  assert.ok(zoomSection.includes("pageEl.style.width=w+'px';pageEl.style.height=h+'px';"), 'single-page zoom resizes the displayed page immediately');
  assert.ok(zoomSection.includes("const ratio=continuous&&state.mode==='actual'?1:next/previousZoom;"), 'the scroll anchor follows the requested zoom ratio right away');
  const continuousSection=section('function createPdfContinuousView(', 'async function copyCodeText(');
  assert.ok(continuousSection.includes("if(p.canvas){p.canvas.style.width='100%';p.canvas.style.height='100%';}"), 'continuous zoom stretches the existing page bitmaps instead of removing them');
  assert.ok(continuousSection.includes('p.revision++;pending.delete(p);'), 'continuous zoom invalidates and re-queues nearby pages in place');
  const resizeSegment=continuousSection.slice(continuousSection.indexOf('resize(nextWidth)'));
  assert.ok(!resizeSegment.includes('release(p);if(p.near)pending.add(p)'), 'continuous zoom no longer releases and recreates every nearby canvas');
});

test('PDF wheel and pinch zoom are proportional to the movement instead of fixed per tick', () => {
  const wheel=section("stage.addEventListener('wheel',", "stage.addEventListener('keydown',");
  assert.ok(wheel.includes('Math.exp(-delta*.0016)'), 'PDF zoom grows with the wheel delta instead of jumping by a fixed step per event');
  assert.ok(wheel.includes('Math.max(.8,Math.min(1.25,'), 'a single wheel event cannot spike the zoom');
  assert.ok(!wheel.includes('1.12'), 'the old fixed 1.12x-per-tick step is gone');
  assert.ok(html.includes("const factor=action==='in'?1.2:1/1.2;if(isPdf)return animatePdfZoom(factor)"), 'the zoom buttons step by 1.2x instead of 1.25x');
  assert.ok(html.includes("zoom(e.key==='-'?1/1.2:1.2)"), 'the keyboard zoom shortcuts step by 1.2x instead of 1.25x');
});

test('untrusted HTML is first parsed in an inert DOMParser document, so inline handlers cannot fire before sanitizing', () => {
  const safe=section('function safeHTML(html)', 'function renderMathWidgets(');
  assert.ok(safe.includes("new DOMParser().parseFromString(String(html??''),'text/html').body"), 'safeHTML parses its input in an inert document instead of a live div');
  assert.ok(!safe.includes('innerHTML=html'), 'safeHTML never assigns raw HTML to a live element');
  const plain=section('function extractPlainText(html)', 'function refreshTreeSelection(');
  assert.ok(plain.includes("new DOMParser().parseFromString(String(html),'text/html').body"), 'extractPlainText parses in an inert document');
  assert.ok(!plain.includes('innerHTML=html'), 'extractPlainText never assigns raw HTML to a live element');
  const assetIds=section('function noteAssetIds(note)', 'function noteAssets(');
  assert.ok(assetIds.includes("new DOMParser().parseFromString(String(note.html||''),'text/html').body"), 'noteAssetIds parses stored note HTML in an inert document');
  assert.ok(!assetIds.includes('innerHTML=note.html'), 'noteAssetIds never assigns raw note HTML to a live element');
});

test('ZIP import caps inflated bytes at the declared size instead of buffering the whole stream', () => {
  const zip=section('async function unzip(file)', 'function mimeFor(');
  assert.ok(zip.includes("new DecompressionStream('deflate-raw')).getReader()"), 'deflate entries are read through a cancellable reader');
  assert.ok(zip.includes('if(inflated>outSize)'), 'inflation stops as soon as it exceeds the uncompressed size in the ZIP index');
  assert.ok(!zip.includes("pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()"), 'the inflated stream is never buffered whole before its size is checked');
});

test('a save snapshots asset metadata and deletions before preparing blobs, so mid-save asset changes cannot dangle', () => {
  const save=section('saveBinaryState=async function(){', 'const wsOriginalSaveNow=saveNow;');
  assert.ok(save.includes('assetMetadata=new Map(storeState.workspaces.map(w=>[w,{...wsSetup(w).assets}]))'), 'asset metadata for the state record is captured before the async blob preparation loop');
  assert.ok(save.includes('assets:assetMetadata.get(w)||{}'), 'the saved state record uses the pre-preparation asset snapshot, not the live asset map');
  assert.ok(!save.includes('assets:t.assets'), 'assets added during preparation are not referenced by a state record whose transaction never wrote their blobs');
  assert.ok(save.includes('assetDeletions=new Set(pendingAssets.filter(([,e])=>!e.w.assets[e.id])'), 'asset deletions are also decided at snapshot time, matching the snapshot metadata');
  assert.ok(save.includes(':[...assetDeletions]'), 'the transaction removes only the assets deleted at snapshot time');
});

test('recovery journal application strips the routing workspace field instead of saving it onto the note', () => {
  const init=section("if(!storeState){", 'function initStatic(){');
  assert.ok(init.includes('const {workspace:_journalWorkspace,pendingCreation,...journalNote}=entry;Object.assign(n,journalNote)'), 'the journal workspace routing field is removed before the note is updated');
  assert.ok(!init.includes('Object.assign(n,journal)'), 'the raw journal record is never assigned onto the note');
});

test('the recovery journal keeps every pending note, retains entries when storage is full, and still reads the legacy single-note format', () => {
  const writer=section('function writeRecoveryJournal(){', 'let saveFailure=false');
  assert.ok(writer.includes('const pending=[...pendingJournalNotes.entries()];'), 'all pending journal notes are taken, not only the last one');
  assert.ok(writer.includes('for(const [n,wid] of pending)'), 'every pending note gets a journal entry');
  assert.ok(!writer.includes('entries.shift()'), 'never discard older edits on quota failure');
  assert.ok(writer.includes("localStorage.setItem('workspace-notes-journal',JSON.stringify({entries,revision:wsDiskRevision}))"), 'the journal stores the entry list under the existing key');
  const init=section("if(!storeState){", 'function initStatic(){');
  assert.ok(init.includes('for(const entry of journalEntries(journal))'), 'recovery applies every journaled note on load');
  const lazy=section("let journal;try{journal=JSON.parse(localStorage.getItem('workspace-notes-journal')", 'async function wsLoadNote(');
  assert.ok(lazy.includes('journalKeys=new Set(journalEntries(journal).map(entry=>entry.workspace'), 'lazy loading eager-loads every journaled note');
  assert.ok(lazy.includes("!journalKeys.has(w.id+':'+n.id)"), 'the eager-load check uses the journaled note keys');
  const ctx=vm.createContext({});
  vm.runInContext(section('function journalEntries(raw)', 'function writeRecoveryJournal(){'), ctx);
  assert.deepEqual(plain(ctx.journalEntries(null)), []);
  assert.deepEqual(plain(ctx.journalEntries({id:'n1',workspace:'w1',source:'x'}).map(e=>e.id)), ['n1'], 'a legacy single-note journal is read as one entry');
  assert.deepEqual(plain(ctx.journalEntries({entries:[{id:'a',workspace:'w'},{id:'b',workspace:'w'},null]}).map(e=>e.id)), ['a','b'], 'the multi-note journal reads all of its entries');
});

test('the capture-phase undo handler uses the order-aware file undo, so tree Ctrl+Z undoes the most recent operation', () => {
  const roots=section("document.addEventListener('keydown',e=>{if(!(e.ctrlKey||e.metaKey)||e.altKey||e.isComposing||$('#dialog').open", '</script>');
  assert.ok(roots.includes("undoFileOperation(workspace(),e.shiftKey||key==='y')"), 'the document capture handler dispatches to undoFileOperation, which picks the newest of import and trash history');
  assert.ok(!roots.includes("undoFileImport(workspace(),e.shiftKey||key==='y')){e.preventDefault();e.stopPropagation();}"), 'the capture handler no longer bypasses trash history and stops the order-aware handler from running');
});

test('a workspace export cancelled by switching workspaces mid-load says nothing was exported', () => {
  const wrapper=section('const wsOriginalExportWorkspace=exportWorkspace;', '/* Structural operations reconcile');
  assert.ok(wrapper.includes("if(w!==workspace()){flash('Export cancelled: the workspace changed while it was loading. Nothing was exported.',true);return;}"), 'switching workspaces during the lazy load reports the cancelled export instead of silently doing nothing');
});

test('trash tree walks deep and cyclic folder chains iteratively without overflow or duplicates', () => {
  const ctx=vm.createContext({workspace:()=>({folders:[],notes:[]}),workspaceIndex:()=>({foldersById:new Map()}),query:''});
  vm.runInContext(section('const treeNameCollator=', 'function flattenedTreeEntries(')+'var trashTreeEntries;'+section('trashTreeEntries=function(notes,w=workspace())', '/* Permanently remove only expired'),ctx);
  const run=(folders,notes)=>{const w={folders,notes};ctx.workspaceIndex=()=>({foldersById:new Map(folders.map(f=>[f.id,f]))});return ctx.trashTreeEntries(notes,w);};
  const deepFolders=Array.from({length:8000},(_,i)=>({id:'f'+i,name:'F'+String(i).padStart(5,'0'),deleted:1,...(i?{parent:'f'+(i-1)}:{})}));
  const deep=run(deepFolders,[{id:'deep-note',title:'Deep',folder:'f7999',deleted:1}]);
  assert.equal(deep.length,8001,'an 8000-deep deleted folder chain renders every folder and its note');
  assert.deepEqual([deep.at(-1).item.id,deep.at(-1).depth],['deep-note',8000],'the deepest note keeps its full depth instead of overflowing the stack');
  const cyclic=run([{id:'A',name:'Alpha',parent:'B',deleted:1},{id:'B',name:'Beta',parent:'A',deleted:1}],[{id:'n1',title:'Note',folder:'A',deleted:1}]);
  assert.deepEqual(plain(cyclic.map(e=>[e.kind,e.item.id,e.depth])),[['folder','A',0],['folder','B',1],['note','n1',1]],'a cyclic folder pair appears once instead of being duplicated by the fallback pass');
});

test('the password folder tree walks folders with an explicit stack instead of recursing per nesting level', () => {
  const branch=section('function branch(rootParent,rootDepth){', 'if(!shown&&(q||!activeEntries.length))');
  assert.ok(branch.includes('const stack=[{parent:rootParent,depth:rootDepth'), 'folder traversal starts from an explicit stack');
  assert.ok(branch.includes('if(!f.closed)stack.push({parent:f.id,depth:depth+1'), 'open folders are pushed onto the stack rather than recursed into');
  assert.ok(!branch.includes('branch(f.id,depth+1)'), 'the per-folder recursive call that overflowed on deep nesting is gone');
});

test('imported table dimensions are clamped and invalid values fall back safely', () => {
  const ctx=vm.createContext({});
  vm.runInContext(section('function tableDimension(', 'function serializeMarkdownTable('),ctx);
  assert.equal(ctx.tableDimension('x','column',24),24);
  assert.equal(ctx.tableDimension('400','column',24),400);
  assert.equal(ctx.tableDimension(8000,'column',24),4096);
  assert.equal(ctx.tableDimension(null,'row',null),null);
  assert.equal(ctx.tableDimension(5,'row',null),20);
});

test('deeply nested Markdown degrades to escaped plain text instead of throwing RangeError through the editor', () => {
  const ctx=vm.createContext({safeHTML:value=>value,esc:value=>String(value).replace(/</g,'&lt;'),normalizeIndentedMarkdown:value=>value,sourceRenderNote:null});
  vm.runInContext("sourceParser={parse(){throw new RangeError('Maximum call stack size exceeded');}};",ctx);
  vm.runInContext(section('function renderSourceHTML(source,n,finish=safeHTML,canvasPreview=false){', 'function codeFoldKey('),ctx);
  assert.equal(ctx.renderSourceHTML('<b>deep</b>',{}),'<pre>&lt;b>deep&lt;/b></pre>','a stack overflow while parsing falls back to the escaped source');
  ctx.sourceParser={parse(){throw Error('boom');}};
  assert.throws(()=>ctx.renderSourceHTML('x',{}),/boom/,'non-overflow parse errors still propagate');
});

test('imported viewer state is coerced to an integer page and finite zoom before it reaches the toolbar', () => {
  const viewer=section('function createStandaloneViewer(', 'const saveView=');
  assert.ok(viewer.includes('page:viewerPage(n.viewer?.page)'), 'the default page from imported note data passes through the integer coercion');
  assert.ok(viewer.includes("state.page=viewerPage(state.page);{const z=+state.zoom;state.zoom=Number.isFinite(z)?Math.max(.05,Math.min(16,z)):1;}"), 'stored or passed-in viewer state is sanitized on open, so a saved NaN zoom cannot stick');
  assert.ok(html.includes('value="\'+esc(state.page)+\'"'), 'the page field value is escaped at the HTML sink');
  assert.ok(html.includes('state.page=Math.max(1,Math.min(pageCount,Math.round(+state.page)||1));'), 'the loaded-document page clamp rounds instead of keeping a fractional page');
  assert.ok(html.includes('Math.min(16,(Number.isFinite(+state.zoom)?+state.zoom:1)*factor)'), 'zooming recovers from a non-finite saved zoom instead of propagating NaN');
  const match=viewer.match(/const viewerPage=value=>\{[\s\S]*?\};/);
  assert.ok(match,'viewerPage helper is defined');
  const ctx=vm.createContext({});
  vm.runInContext(match[0]+'globalThis.__vp=viewerPage;',ctx);
  assert.equal(ctx.__vp('"><svg onload=alert(1)>'),1,'markup in an imported page value becomes page 1, never toolbar HTML');
  assert.equal(ctx.__vp(2.5),3,'a fractional page rounds to an integer');
  assert.equal(ctx.__vp('7'),7,'a numeric page string still works');
  assert.equal(ctx.__vp(0),1,'page zero falls back to the first page');
});

test('folder descendants are collected with a children map in one pass, even for reversed deep chains', () => {
  const folders=Array.from({length:8000},(_,i)=>({id:'f'+i,...(i?{parent:'f'+(i-1)}:{})})).reverse();
  const ctx=vm.createContext({workspace:()=>({folders})});
  vm.runInContext(section('function descendants(id)', 'function inArchive('),ctx);
  const started=Date.now();
  const all=ctx.descendants('f0');
  assert.equal(all.size,8000,'every descendant of the root is found');
  assert.ok(all.has('f7999'),'the deepest descendant is included');
  assert.ok(Date.now()-started<1000,'an 8000-deep child-first chain resolves without repeated rescans');
  const cyclic=vm.createContext({workspace:()=>({folders:[{id:'a',parent:'b'},{id:'b',parent:'a'}]})});
  vm.runInContext(section('function descendants(id)', 'function inArchive('),cyclic);
  assert.deepEqual(plain([...cyclic.descendants('a')].sort()),['a','b'],'a parent cycle terminates with each folder once');
});

test('code highlighting stays linear on unterminated block comments and still highlights terminated ones', () => {
  const ctx=vm.createContext({normalizedCodeLanguage:value=>value,codeKeywordSets:{javascript:'var'},codeHighlightCache:new Map(),esc:value=>String(value).replace(/</g,'&lt;')});
  vm.runInContext(section('function codeHighlightHTML(text,lang){', 'const sourceParser='),ctx);
  assert.ok(ctx.codeHighlightHTML('/* hi */ var x;','javascript').includes('code-token-comment'),'a terminated block comment is still highlighted as a comment');
  const started=Date.now();
  const out=ctx.codeHighlightHTML('/* x '.repeat(80000),'javascript');
  assert.ok(Date.now()-started<1000,'400 KB of unterminated block-comment openers highlight without quadratic rescanning');
  assert.ok(!out.includes('code-token-comment'),'unterminated openers are left as plain text, not one giant comment');
  assert.ok(out.includes('/* x'),'the source text survives highlighting');
});

test('validImageRowLayout rejects malformed layouts with false instead of throwing', () => {
  const ctx=vm.createContext({});
  vm.runInContext(section('function validImageRowLayout(layout,count){', 'function defaultImageRowLayout('),ctx);
  assert.equal(ctx.validImageRowLayout({positions:[null,{left:.5,width:.5}]},2),false,'a null position is invalid, not a crash');
  assert.equal(ctx.validImageRowLayout({positions:'ab'},2),false,'a non-array positions value is invalid, not a crash');
  assert.equal(ctx.validImageRowLayout({positions:[{left:0,width:.5},{left:.5,width:.5}]},2),true,'a well-formed layout still validates');
});

test('a malformed workspace import reports the incomplete-file error instead of a raw TypeError', () => {
  const ctx=vm.createContext({});
  vm.runInContext(section('function importPortableWorkspace(data)', 'function importOldWorkspace('),ctx);
  assert.throws(()=>ctx.importPortableWorkspace({workspace:{notes:[null],folders:[]}}),/This workspace file is incomplete\./,'a null note entry gets the intended message');
  assert.throws(()=>ctx.importPortableWorkspace({workspace:{notes:[],folders:[null]}}),/This workspace file is incomplete\./,'a null folder entry gets the intended message');
  assert.throws(()=>ctx.importPortableWorkspace({workspace:{notes:[{title:'no id'}],folders:[]}}),/This workspace file is incomplete\./,'a note without an identity gets the intended message');
});

test('compressed portable imports are capped independently of the size claimed in the gzip trailer', async () => {
  const calls=[];
  const ctx=vm.createContext({Blob,attachmentStreamBlob:async (file,format,decompress,expected)=>{calls.push(expected);return new Blob(['ok']);}});
  vm.runInContext(section('async function readPortableTextFile(file){', 'async function compactPortableNoteBlob('),ctx);
  const fakeFile=claim=>{
    const bytes=new Uint8Array(22);bytes[0]=31;bytes[1]=139;new DataView(bytes.buffer).setUint32(18,claim,true);
    return {size:bytes.length,slice:(start,end)=>({arrayBuffer:async()=>bytes.slice(start<0?bytes.length+start:start,end).buffer})};
  };
  assert.equal(await ctx.readPortableTextFile(fakeFile(100)),'ok','a file under the cap decompresses as before');
  assert.deepEqual(plain(calls),[100],'the stream cap is the claimed size for honest files');
  await assert.rejects(()=>ctx.readPortableTextFile(fakeFile(600*1024*1024)),/too large to import/,'a trailer claiming hundreds of MB is rejected before inflating');
  assert.deepEqual(plain(calls),[100],'the oversized claim never reaches the decompression stream');
});

test('a copied password is cleared from the clipboard after a timeout, while other fields are left alone', async () => {
  const writes=[],timers=[];
  const ctx=vm.createContext({
    passwordFields:[['password','Password'],['username','Username']],
    navigator:{permissions:{query:async()=>({state:'granted'})},clipboard:{readText:async()=>writes.at(-1),writeText:async text=>{writes.push(text);}}},
    document:{activeElement:null,hasFocus:()=>true},
    flash:()=>{},icon:()=>'',
    setTimeout:(run,ms)=>{timers.push({run,ms});return timers.length;},
    clearTimeout:()=>{},
  });
  vm.runInContext(section('async function copyPasswordField(entry,key,button){', 'function movePasswordItem('),ctx);
  await ctx.copyPasswordField({password:'s3cret!',username:'ada'},'password',null);
  assert.deepEqual(plain(writes),['s3cret!'],'the password is copied');
  const clear=timers.find(t=>t.ms===30000);
  assert.ok(clear,'clearing the clipboard is scheduled after the copy');
  await ctx.copyPasswordField({password:'s3cret!',username:'ada'},'username',null);
  assert.deepEqual(plain(writes),['s3cret!','ada'],'the username is copied too');
  assert.equal(timers.filter(t=>t.ms===30000).length,1,'copying a non-password field does not schedule a clipboard clear');
  await clear.run();
  assert.equal(writes.at(-1),'ada','a newer clipboard value survives');
  writes.push('s3cret!');await clear.run();assert.equal(writes.at(-1),'');
});

test('a save rejected because another tab changed the workspace shows a persistent reload warning, not just a toast', () => {
  const warning={hidden:true,contains:()=>false};
  const label={textContent:''},retry={textContent:''};
  const ctx=vm.createContext({
    saveFailure:false,wsConcurrent:true,
    $:(selector)=>selector==='#save-warning'?warning:selector==='span'?label:retry,
    document:{activeElement:null},
    updateSaveLabels:()=>{},
  });
  vm.runInContext(section('function setSaveFailure(failed){', "$('[data-save-retry]').onclick="),ctx);
  ctx.setSaveFailure(true);
  assert.equal(warning.hidden,false,'the save warning banner stays visible');
  assert.match(label.textContent,/changed in another tab/,'the banner explains the other-tab conflict');
  assert.match(label.textContent,/cannot be saved/,'the banner says edits in this tab will not save');
  assert.equal(retry.textContent,'Reload tab','the retry button becomes a reload action');
  ctx.wsConcurrent=false;ctx.saveFailure=false;ctx.setSaveFailure(true);
  assert.equal(label.textContent,'Changes could not be saved.','an ordinary save failure keeps the generic banner text');
  assert.equal(retry.textContent,'Retry save','an ordinary failure keeps the retry action');
  const retryHandler=section("if(wsConcurrent){","button.setAttribute('aria-busy','true')");
  assert.ok(retryHandler.includes('if(!dirty){location.reload();return;}'));
  assert.match(retryHandler,/confirmAction\('Reload this tab\?'[^;]+location.reload\(\)/);
});

test('an import whose save fails warns instead of only flashing success', () => {
  const tail=section("changed();const importSaved=await saveNow();", '/* In-note find/replace');
  assert.ok(tail.includes("if(!importSaved)flash('Imported files could not be saved yet. Keep this tab open and use Retry in the save warning.',true);"), 'a failed save behind an import replaces the success toast with a sticky warning');
});

test('Canvas note cards drag from their preview body while preserving controls and scrollbars', () => {
  const cardFn=section('function makeCard(', 'function fitField(');
  assert.ok(!cardFn.includes("if(isText&&event.target.closest('.canvas-text-preview')){"), 'preview pointerdown should not return early without starting a drag');
  assert.ok(cardFn.includes('.wiki-link,[role=link]') && cardFn.includes('isPreviewScrollbar(preview,event)'), 'interactive controls and scrollbars remain clickable without dragging the card');
  assert.match(html,/\.canvas-card-note>\.canvas-text-preview\{cursor:grab;/);
});

test('Canvas reveals resize handles on attachments and auto-fits note card height on double-click with undo', () => {
  assert.match(html,/\.canvas-card-attachment:is\(:hover,:focus-within,\[data-selected=true\]\)>\.canvas-resize/);
  const cardFn=section('function makeCard(', 'function fitField(');
  assert.ok(cardFn.includes('if(isText)resize.ondblclick=event=>{'), 'note resize handles support double-click auto-fit');
  assert.ok(cardFn.includes('changeCanvasItem(w,n,item,{height:fitted})'), 'auto-fit height records an undoable canvas item change');
  const item={id:'n1',type:'text'},n={canvas:{items:[item]}},w={};
  const frames=[];
  const ctx=vm.createContext({
   changed:()=>{},workspace:()=>w,paneViews:new Map(),
   recordCanvasChange:(canvas,apply,before,after)=>frames.push({apply,before,after}),
   commitCanvas:()=>{},
  });
  vm.runInContext(section('function commitCanvas(', 'function moveCanvasItems('),ctx);
  ctx.changeCanvasItem(w,n,item,{height:520});
  assert.equal(item.height,520);
  assert.equal(frames.length,1);
  assert.equal(frames[0].apply(frames[0].before),true);
  assert.equal('height' in item,false,'undoing height auto-fit back to auto removes the explicit height');
  assert.equal(frames[0].apply(frames[0].after),true);
  assert.equal(item.height,520,'redoing height auto-fit restores the fitted height');
  const sizeCtx=vm.createContext({});
  vm.runInContext(section('function canvasCardWidth(','function canvasPreviewHeight('),sizeCtx);
  assert.equal(sizeCtx.canvasCardWidth(80,'text'),200,'minimum card width remains 200px');
  assert.equal(sizeCtx.canvasCardWidth(2600,'text'),2600,'note card width has no artificial maximum');
  assert.equal(sizeCtx.canvasNoteHeight(40),120,'minimum note card height remains 120px');
  assert.equal(sizeCtx.canvasNoteHeight(2400),2400,'note card height has no artificial maximum');
});

test('Canvas alignment and spacing guides are enabled by default and toggle cleanly', () => {
  const commits=[];
  const ctx=vm.createContext({
   workspace:()=>({id:'w'}),
   commitCanvas:(_w,n)=>commits.push(n.canvas.guides),
  });
  vm.runInContext(
   'function canvasGuidesEnabled(canvas){return canvas?.guides!==false;}\n'+
   section('function canvasGuidesMenuItem(', 'function canvasFramelessMenuItem('),
   ctx
  );
  assert.equal(ctx.canvasGuidesEnabled({items:[]}),true,'legacy canvases without an explicit flag enable guides');
  assert.equal(ctx.canvasGuidesEnabled({items:[],guides:false}),false,'explicitly disabled guides stay off');
  const note={canvas:{items:[]}};
  const item=ctx.canvasGuidesMenuItem(note);
  assert.equal(item.checked(),true);
  item.run();
  assert.equal(note.canvas.guides,false,'toggling from default ON writes explicit false');
  assert.equal(item.checked(),false);
  item.run();
  assert.equal(note.canvas.guides,true,'toggling again turns guides back on');
  assert.deepEqual(commits,[false,true]);
  assert.ok(section('function newCanvas(', 'function canvasButton(').includes('guides:true'), 'new canvases default guides to true');
});

test('Canvas supports middle-mouse pan, Space pan, and touch pinch-zoom math without a Hand tool button', () => {
  const ctx=vm.createContext({});
  vm.runInContext(section('function canvasPinchState(', 'function canvasViewportBounds('),ctx);
  const rect={left:100,top:50},camera={x:200,y:150,zoom:1};
  const a={clientX:260,clientY:200},b={clientX:340,clientY:200};
  const pinch=ctx.canvasPinchState(a,b,camera,rect,0,0,400,300);
  const doubled=ctx.canvasPinchCamera(pinch,{clientX:220,clientY:200},{clientX:380,clientY:200},rect,0,0,400,300);
  assert.equal(doubled.zoom,2,'doubling touch distance doubles zoom');
  assert.equal(doubled.x,200,'pinching around viewport center keeps camera centered');
  assert.equal(doubled.y,150,'vertical center remains anchored');
  const shifted=ctx.canvasPinchCamera(pinch,{clientX:260,clientY:220},{clientX:420,clientY:220},rect,0,0,400,300);
  assert.equal(shifted.zoom,2);
  assert.equal(shifted.x,180,'panning pinch midpoint shifts camera x inversely');
  assert.equal(shifted.y,140,'panning pinch midpoint shifts camera y inversely');
  const mount=section('function mountCanvas(', 'function wireScrollFade(');
  assert.ok(mount.includes('event.button===1') && !mount.includes('canvas-pan-mode') && mount.includes("event.pointerType==='touch'"), 'mountCanvas wires middle-mouse and touch panning without a Hand tool button');
});

test('Canvas marquee selection box uses rounded corners, dimmed borders, and respects rounded perimeter contact', () => {
  assert.match(html,/\.canvas-marquee\{[^}]*border-radius:var\(--radius-lg\)/);
  assert.match(html,/\.canvas-marquee\{[^}]*border:1px solid color-mix\(in srgb,var\(--accent\) (?:[1-3]?\d|40)%,transparent\)/);
  const ctx=vm.createContext({});
  vm.runInContext(section('function canvasRoundedRectIntersects(', 'function canvasViewportBounds('),ctx);
  const a={x:0,y:0},b={x:100,y:100},r=20;
  // A box tucked into the empty outer corner triangle (distance to (20,20) > 20) does not touch the rounded perimeter.
  assert.equal(ctx.canvasRoundedRectIntersects(a,b,r,{x:0,y:0,w:4,h:4}),false);
  // A box touching the rounded corner arc or straight edge is selected.
  assert.equal(ctx.canvasRoundedRectIntersects(a,b,r,{x:6,y:6,w:4,h:4}),true);
  assert.equal(ctx.canvasRoundedRectIntersects(a,b,r,{x:40,y:99,w:20,h:10}),true);
  assert.equal(ctx.canvasRoundedRectIntersects(a,b,r,{x:101,y:40,w:10,h:10}),false);
});

test('Canvas note cards do not reserve an empty scrollbar gutter on short notes', () => {
  const rule=html.match(/\.canvas-card-note>\.canvas-text-preview,\.canvas-card-note>\.canvas-inline-editor\{[^}]+\}/)?.[0]||'';
  assert.ok(rule,'note card scrollable preview rule exists');
  assert.ok(!rule.includes('scrollbar-gutter:stable'),'short note cards must not reserve a scrollbar gutter');
});

test('Canvas cards float action chrome above the card and give PDFs symmetrical single-column framing', () => {
  assert.match(html,/\.canvas-card:not\(\[data-collapsed=true\]\)>\.canvas-card-tools\{[^}]*bottom:calc\(100% \+ 6px\)/);
  assert.match(html,/\.canvas-card:not\(\[data-collapsed=true\]\)>\.canvas-card-tools::before\{[^}]*top:100%/);
  assert.doesNotMatch(html,/\.canvas-card-pdf\{[^}]*grid-template-columns:minmax\(0,1fr\) auto/);
  assert.ok(!html.includes('canvas-pdf-actions'),'PDF cards share the unified floating toolbar instead of a side gutter column');
  assert.match(html,/\.canvas-card\[data-frameless=true\]\[data-image-card=true\]>\.canvas-card-header\{display:none\}/);
});

test('Canvas dot grid scales smoothly across zoom octaves and low-zoom cards show overview headings', () => {
  const ctx=vm.createContext({});
  vm.runInContext(section('function canvasGridScale(', 'function canvasPinchState('),ctx);
  const normal=ctx.canvasGridScale(1);
  assert.equal(normal.step,24);assert.equal(normal.major,120);assert.equal(normal.minorAlpha,1);
  const fading=ctx.canvasGridScale(0.6);
  assert.ok(fading.step>14 && fading.step<24 && fading.minorAlpha<1 && fading.minorAlpha>0);
  const zoomedOut=ctx.canvasGridScale(0.25);
  assert.equal(zoomedOut.step,30,'when 24px minor dots drop below 14px, major 5x octave takes over seamlessly');
  assert.equal(zoomedOut.major,150);
  for(const zoomIn of [1.5,2,2.95,3]){
   const zoomed=ctx.canvasGridScale(zoomIn);
   assert.equal(zoomed.step,24,'zooming in keeps the exact same 24px dot density');
   assert.equal(zoomed.major,120);
   assert.equal(zoomed.minorAlpha,1);
  }
  assert.match(html,/\.canvas-text-preview\[data-zoom-overview=true\]/);
  assert.match(html,/\.canvas-grid\{[^}]*opacity:0/);
  assert.ok(!html.includes('.canvas-surface.canvas-navigating .canvas-grid-glow{opacity:0;transition:none}'));
});

test('Canvas groups support inline renaming, quiet headers, and undoable drag membership updates', () => {
  const a={id:'a',x:0,y:0},b={id:'b',x:100,y:0},n={canvas:{items:[a,b],groups:[{id:'g1',label:'Notes',collapsed:false}]}};
  const frames=[];
  const ctx=vm.createContext({
   workspace:()=>({id:'w'}),
   recordCanvasChange:(canvas,apply,before,after)=>frames.push({apply,before,after}),
   commitCanvas:()=>{},
  });
  vm.runInContext(section('function moveCanvasItems(', 'function reorderCanvasItems('),ctx);
  assert.equal(ctx.moveCanvasItems({},n,new Map([[a,{x:0,y:0}]]),40,20,[[a,'g1']]),true);
  assert.equal(a.x,40);assert.equal(a.y,20);assert.equal(a.groupId,'g1');
  assert.equal(frames[0].apply(frames[0].before),true);
  assert.equal(a.x,0);assert.equal(a.y,0);assert.equal('groupId' in a,false,'undoing drag into group removes group membership too');
  assert.equal(frames[0].apply(frames[0].after),true);
  assert.equal(a.groupId,'g1');
  assert.match(html,/\.canvas-group:not\(\[data-collapsed=true\]\)>\.canvas-group-header \.canvas-group-toggle\{[^}]*opacity:0/);
  assert.ok(html.includes('editGroupLabel(') && html.includes("text:'Rename group…'"),'groups can be renamed inline and via context menu');
});

test('Canvas selection and connector actions float near the selection and edges show midpoints without arrowheads', () => {
  const ctx=vm.createContext({});
  vm.runInContext(section('function canvasConnectionMidpoint(', 'function changeCanvasLayout('),ctx);
  vm.runInContext(section('function canvasFloatingBarPosition(', 'const canvasTextPositions='),ctx);
  const straightMid=ctx.canvasConnectionMidpoint('M0,0 L100,0');
  assert.deepEqual(plain(straightMid),{x:50,y:0});
  const elbowMid=ctx.canvasConnectionMidpoint('M0,0 L100,0 L100,100');
  assert.deepEqual(plain(elbowMid),{x:100,y:0});
  const bar={w:240,h:36},surface={w:800,h:600};
  const chrome={x:620,y:548,w:168,h:40};
  const below=ctx.canvasFloatingBarPosition({x:100,y:100,w:200,h:120},bar,surface,[chrome],false);
  assert.deepEqual(plain(below),{x:80,y:234},'card selection pill prefers centered below selection');
  const flipped=ctx.canvasFloatingBarPosition({x:560,y:500,w:200,h:80},bar,surface,[chrome],false);
  assert.equal(flipped.y,450,'flips above card selection when bottom collides with viewport or chrome');
  const edgePos=ctx.canvasFloatingBarPosition({x:400,y:300,w:0,h:0},bar,surface,[chrome],true);
  assert.equal(edgePos.y,250,'connector pill prefers centered above edge midpoint');
  const edgeFlipped=ctx.canvasFloatingBarPosition({x:400,y:20,w:0,h:0},bar,surface,[chrome],true);
  assert.equal(edgeFlipped.y,34,'connector pill flips below midpoint near top edge');
  const heading=html.match(/shell\.innerHTML='<div class="canvas-heading">[^']+/)?.[0]||'';
  assert.ok(!heading.includes('canvas-selection-tools') && !heading.includes('canvas-connector-options'),'canvas heading stays free of selection and connector controls');
  assert.ok(html.includes('canvas-floating-bar') && html.includes('canvas-connector-tools') && html.includes('canvas-edge-label') && !html.includes('marker-end:') && !html.includes('canvas-edge-arrow'),'floating contextual pill, edge labels, and undirected connector lines without arrowheads exist');
  assert.ok(html.includes('data-multi-select=true') && html.includes('if(lineSelection){selectedEdge=lineSelection;paintSelection();}'),'multi-selection suppresses redundant per-card ports/toolbars and preserves selected connector pill');
});

test('Canvas navigation chrome stays translucent, hides Fit selection when empty, and streamlines locations', () => {
  assert.match(html,/\.canvas-nav,\.canvas-minimap\{[^}]*opacity:\.86/);
  assert.match(html,/\.canvas-nav\{[^}]*border-radius:999px/);
  assert.ok(html.includes('fitSelection.disabled=!hasSelection;fitSelection.hidden=!hasSelection;'),'Fit selection is hidden until cards are selected');
  assert.ok(html.includes('canvas-map-groups') && html.includes('.canvas-locations-count'),'minimap renders group outlines and Locations shows saved count badge');
  const ctx=vm.createContext({});
  vm.runInContext(section('function suggestedCanvasLocationName(', 'function canvasLocationsMenu('),ctx);
  assert.equal(ctx.suggestedCanvasLocationName([]),'View 1');
  assert.equal(ctx.suggestedCanvasLocationName([{name:'View 1'},{name:'View 2'}]),'View 3');
  assert.doesNotMatch(html,/:is\([^)]*#toast[^)]*\.canvas-nav/);
});

test('Canvas +/- zoom buttons animate numerically with critically damped acceleration and deceleration', () => {
  const ctx=vm.createContext({});
  vm.runInContext(section('function canvasZoomStep(', 'function canvasPinchState('),ctx);
  let pos=0,vel=0,target=Math.log(1.25);
  const percentages=[Math.round(Math.exp(pos)*100)];
  for(let i=0;i<30;i++){
   const step=ctx.canvasZoomStep(pos,vel,target,1/60);
   pos=step.pos;vel=step.vel;
   percentages.push(Math.round(Math.exp(pos)*100));
   assert.ok(pos<=target+1e-9,'critically damped spring never overshoots');
   if(step.done)break;
  }
  assert.equal(percentages.at(-1),125,'settles accurately at target percentage');
  assert.ok(percentages.length>=6,'rolls numerically across multiple intermediate values');
  const cam=ctx.canvasAnchoredZoomCamera({x:300,y:200},120,-60,2);
  assert.deepEqual(plain(cam),{x:240,y:230,zoom:2},'anchored zoom keeps pointer world point pinned during every animation frame');
  assert.ok(ctx.canvasWheelZoomFactor(-10)>1.15 && ctx.canvasWheelZoomFactor(-100)>2.2,'wheel zoom sensitivity scales responsively for subtle pinches and mouse wheel steps');
  const mount=section('function mountCanvas(', 'function wireScrollFade(');
  assert.ok(mount.includes('animateZoom(') && mount.includes('flyToLocation(') && mount.includes('.canvas-zoom-in') && mount.includes('.canvas-zoom-out'),'all canvas zoom actions animate via spring physics');
});

test('Canvas zoom reset uses the same camera flight as Fit all', () => {
  const mount=section('function mountCanvas(', 'function wireScrollFade(');
  assert.match(mount,/zoomLabel\.onclick=\(\)=>flyToLocation\(\{x:camera\.x,y:camera\.y,zoom:1\},13\)/);
  assert.match(mount,/flyToLocation\(\{x:bounds\.x\+bounds\.w\/2,y:bounds\.y\+bounds\.h\/2,zoom\},onlySelected\?20:13\)/);
});

test('Canvas isolates card layout, suspends blur during motion, caches surface metrics, and retains offscreen note DOM', () => {
  assert.match(html,/\.canvas-card\{[^}]*contain:layout style/);
  assert.doesNotMatch(html,/\.canvas-card:not\(\[data-collapsed=true\]\)>\.canvas-card-tools\{[^}]*backdrop-filter:/);
  assert.match(html,/\.canvas-surface:is\(\.canvas-navigating,\.canvas-dragging,\.canvas-resizing\) :is\(\.canvas-floating-bar,\.canvas-nav,\.canvas-minimap\)\{backdrop-filter:none\}/);
  const mount=section('function mountCanvas(', 'function wireScrollFade(');
  assert.ok(mount.includes('surfaceMetrics(') && mount.includes('worldBoxScreenBounds('),'canvas avoids per-frame getBoundingClientRect loops');
  assert.ok(mount.includes('retainedTextCards') && mount.includes('clearDeferredText('),'offscreen note cards retain rendered DOM up to a cap to avoid re-parsing on pan');
});

test('Canvas note cards pan the canvas when wheeled unselected, and scroll internally once clicked or edited', () => {
  const cardFn=section('function makeCard(','function syncCard(');
  assert.ok(cardFn.includes("if(!selected.has(item)&&inlineText?.item!==item)return;"),'wheel events on unselected note cards bubble to pan the canvas instead of scrolling card content');
});

test('deleting any callout quote marker removes the entire callout',()=>{
 const ctx=vm.createContext({});
 vm.runInContext(section('function calloutDeletionRange(', 'function calloutPasteText('),ctx);
 const blocks=[{start:0,source:'before',token:{}},{start:7,source:'> [!callout]',token:{callout:'head'}},{start:20,source:'> first',token:{callout:'body'}},{start:28,source:'> second',token:{callout:'body'}},{start:37,source:'after',token:{}}];
 assert.deepEqual(plain(ctx.calloutDeletionRange(blocks,{from:20,to:21})),{from:7,to:36});
 assert.deepEqual(plain(ctx.calloutDeletionRange(blocks,{from:28,to:29})),{from:7,to:36});
 assert.deepEqual(plain(ctx.calloutDeletionRange(blocks,{from:21,to:22})),{from:7,to:36});
 assert.deepEqual(plain(ctx.calloutDeletionRange(blocks,{from:19,to:20})),{from:7,to:36});
 assert.deepEqual(plain(ctx.calloutDeletionRange(blocks,{from:22,to:23})),{from:22,to:23});
});

test('callout editing handles empty deletion, multiline input and exit',()=>{
 const ctx=vm.createContext({});
 vm.runInContext(section('function calloutKeyEdit(', 'function calloutPasteText('),ctx);
 const head={start:0,source:'> [!callout]',token:{callout:'head'}};
 const blank={start:13,source:'> ',token:{callout:'body'}};
 assert.deepEqual(plain(ctx.calloutKeyEdit([head,blank],1,{from:15,to:15},'deleteContentBackward')),{from:0,to:15,text:''});
 const first={start:13,source:'> hello',token:{callout:'body'}},last={start:21,source:'> ',token:{callout:'body'}};
 assert.deepEqual(plain(ctx.calloutKeyEdit([head,first,last],1,{from:20,to:20},'insertParagraph')),{from:20,to:20,text:'\n> '});
 assert.deepEqual(plain(ctx.calloutKeyEdit([head,first,last],2,{from:23,to:23},'insertParagraph')),{from:20,to:23,text:'\n\n'});
 assert.deepEqual(plain(ctx.calloutKeyEdit([head,first,last],2,{from:23,to:23},'deleteContentBackward')),{from:20,to:23,text:''});
});
