const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(require('node:path').join(__dirname, '../src/Workspace.html'),'utf8');
const section = (a,b) => html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));

test('trashing folders permanently removes only subtrees with no files', async () => {
  const folders=[{id:'root',name:'Anything'},{id:'empty',parent:'root',name:'Reports'},{id:'nested',parent:'empty',name:'Important'},{id:'full',parent:'root',name:'Empty'},{id:'trashed',parent:'root',name:'Other'},{id:'blank-file',parent:'root',name:'Blank'}];
  const notes=[{id:'file',folder:'full'},{id:'old',folder:'trashed',deleted:1},{id:'blank',folder:'blank-file',empty:true}];
  const w={id:'w',folders,notes,panes:[]};
  const history=new Map(),messages=[];
  const ctx=vm.createContext({workspace:()=>w,structuredClone,Date,Set,Map,uid:()=> 'batch',deletionHistories:history,currentPane:0,activeFolder:null,
    descendants(id){const ids=new Set([id]);let changed=true;while(changed){changed=false;for(const f of w.folders)if(ids.has(f.parent)&&!ids.has(f.id)){ids.add(f.id);changed=true;}}return ids;},
    moveToTrash(_w,items,commit){w.notes=w.notes.filter(n=>!n.empty);commit([],[]);},
    purgeFilesForever(_w,_files,ids){w.folders=w.folders.filter(f=>!ids.has(f.id));},
    trashFocusTarget:()=>null,focusAfterTrash(){},detachTrashLinks(){},collapseEmptyPanes(){},recordFileHistory(_w,h,frame){h.undo.push(frame);},clearSelections(){},changed(){},render(){},flash:m=>messages.push(m),flashTrashUndo:m=>messages.push(m)
  });
  vm.runInContext(section('function emptyFolderCandidates(', 'function folderNameError(')+section('function trashWorkspaceFolders(', 'function deleteWorkspaceSelection('),ctx);
  ctx.trashWorkspaceFolders(['root']);
  assert.deepEqual(w.folders.map(f=>f.id),['root','full','trashed','blank-file']);
  for(const f of w.folders)assert.ok(f.deleted,`${f.id} should be in Trash`);
  assert.ok(w.notes.find(n=>n.id==='file').deleted);
  assert.equal(w.notes.find(n=>n.id==='old').deleted,1);
  assert.match(messages.at(-1),/2 empty folders deleted permanently/);
  assert.deepEqual(Array.from(history.get('w').undo[0].folderRows, f=>f.id),['root','full','trashed','blank-file']);
});

test('an entirely empty nested folder tree is deleted without an undo frame', () => {
  const w={id:'w',folders:[{id:'a',name:'Named folder'},{id:'b',parent:'a',name:'Another'}],notes:[],panes:[]}, history=new Map(),messages=[];
  const ctx=vm.createContext({workspace:()=>w,Set,Map,Date,structuredClone,deletionHistories:history,activeFolder:null,currentPane:0,
    descendants:id=>new Set(id==='a'?['a','b']:['b']),moveToTrash(_w,_n,commit){commit([],[]);},purgeFilesForever(_w,_n,ids){w.folders=w.folders.filter(f=>!ids.has(f.id));},trashFocusTarget:()=>null,focusAfterTrash(){},flash:m=>messages.push(m)});
  vm.runInContext(section('function emptyFolderCandidates(', 'function folderNameError(')+section('function trashWorkspaceFolders(', 'function deleteWorkspaceSelection('),ctx);
  ctx.trashWorkspaceFolders(['a']);
  assert.equal(w.folders.length,0);assert.equal(history.size,0);assert.match(messages[0],/deleted permanently/);
});
