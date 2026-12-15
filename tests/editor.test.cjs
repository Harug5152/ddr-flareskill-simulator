const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM,VirtualConsole}=require('jsdom');

function app(t,storage={}){
  const errors=[];
  let html=fs.readFileSync('index.html','utf8').replace(/<script src="([^"]+)"><\/script>/g,(_,src)=>{
    if(src==='config.js')return '<script>const PREVIEW_MODE=true;</script>';
    if(src.startsWith('https:'))return '';
    return '<script>'+fs.readFileSync(src.split('?')[0],'utf8')+'</script>';
  });
  const dom=new JSDOM(html,{url:'https://preview.example/',runScripts:'dangerously',virtualConsole:new VirtualConsole().on('jsdomError',e=>errors.push(e)),beforeParse(w){
    w.alert=message=>{w.lastAlert=message;};w.confirm=()=>true;w.scrollTo=()=>{};
    for(const [key,value] of Object.entries(storage))w.localStorage.setItem(key,value);
  }});
  t.after(()=>dom.window.close());
  assert.deepEqual(errors,[]);
  const w=dom.window;
  const renderImage=w.renderSkillImage;
  w.renderSkillImage=async()=> 'data:image/png;base64,AA==';
  return {w,renderImage,el:id=>w.document.getElementById(id),run:code=>w.eval(code),state:()=>JSON.parse(w.JSON.stringify(w.backupData()))};
}
async function sample(a){await a.w.trySample();await a.w.prepareActualImport();}
function add(a,name='新しい曲'){
  a.el('n-name').value=name;a.el('n-cat').value='CLASSIC';a.w.addOrUpdateNewEntry();
}

test('import targets are optional and suggestions are saved only when explicitly selected',async t=>{
  const a=app(t);await a.w.trySample();
  assert.equal(a.el('actual-import-target').value,'');
  assert.equal(a.el('actual-import-target-suggestion').dataset.value,'86250');
  a.el('actual-import-target-suggestion').click();assert.equal(a.el('actual-import-target').value,'86250');
  await a.w.prepareActualImport();assert.equal(a.state().targetSkill,86250);
  const uuid=a.state().uuid;await a.w.loadFromSupabase(uuid);assert.equal(a.state().targetSkill,86250);
  await a.w.trySample();assert.equal(a.el('actual-import-target').value,'');
  a.el('actual-import-target').value='94001';await a.w.prepareActualImport();
  assert.equal(a.state().uuid,uuid);assert.ok(a.el('actual-import-modal').classList.contains('on'));
  assert.match(a.el('actual-import-status').textContent,/1〜94,000/);
  a.el('actual-import-target').value='';await a.w.prepareActualImport();
  assert.equal(a.state().targetSkill,null);assert.notEqual(a.state().uuid,uuid);
});

test('import suggestions advance rank thresholds and then WORLD milestones without exceeding the target limit',t=>{
  const a=app(t);
  for(const [total,next] of [[0,500],[60000,63750],[89999,90000],[90000,91000],[90999,91000],[91000,92000],[92000,93000],[93000,94000],[94000,null]]){
    assert.equal(a.w.suggestedImportTarget(total),next);
  }
});

test('manual-only plans can be saved; removing a new entry really removes it',async t=>{
  const a=app(t);assert.equal(a.el('btn-save').disabled,true);
  add(a);assert.equal(a.el('btn-save').disabled,false);
  const id=a.state().simNewEntries[0].id;
  a.w.editNewEntry(id);a.w.deleteSelectedEntry();
  assert.equal(a.state().simNewEntries.length,0);
  assert.equal(a.run('grandTotal(buildSimData())'),0);
});

test('apostrophes and hostile IDs stay data in generated click handlers',async t=>{
  const a=app(t);await sample(a);
  const row=[...a.w.document.querySelectorAll('#tbl-classic tbody tr')].find(r=>r.dataset.entryId==="I'm so Happy::EXPERT");
  row.click();assert.equal(a.el('u-song').value,"I'm so Happy::EXPERT");
  assert.equal(a.el('u-rank').value,'8');
  add(a,"x');window.injected=true;//");
  const last=[...a.w.document.querySelectorAll('#tbl-classic tbody tr')].find(r=>r.dataset.entryId===a.state().simNewEntries[0].id);last.click();
  assert.equal(a.w.injected,undefined);
  assert.equal(a.w.diffSpan('<img src=x onerror=alert(1)>',null),'');
});

test('reopening a modified song shows its simulated rank and retains its note',async t=>{
  const a=app(t);await sample(a);
  a.w.selectRowForUpdate('CLASSIC',"I'm so Happy::EXPERT");
  a.el('note-area').value='練習メモ';a.w.onNoteInput(a.el('note-area'));
  a.w.applyRankChange('CLASSIC',"I'm so Happy::EXPERT",10);a.w.render();
  a.w.selectRowForUpdate('CLASSIC',"I'm so Happy::EXPERT");
  assert.equal(a.el('u-rank').value,'10');
  assert.equal(a.el('note-area').value,'練習メモ');
});

test('rank dropdown changes apply immediately and keep optional notes without changing imported scores',async t=>{
  const a=app(t);await sample(a);
  const id="I'm so Happy::EXPERT";
  a.w.selectRowForUpdate('CLASSIC',id);
  assert.equal(a.el('note-section').tagName,'DETAILS');assert.equal(a.el('note-section').open,false);
  a.el('note-section').open=true;
  a.el('note-area').value='EX練習';a.el('note-area').dispatchEvent(new a.w.Event('input'));
  a.el('u-rank').value='10';a.el('u-rank').dispatchEvent(new a.w.Event('change'));
  assert.equal(a.el('mobile-total-delta').textContent,'+75');
  assert.equal(a.state().simUpdateEntries[0].newRankIdx,10);
  assert.equal(a.state().skillData.CLASSIC.find(e=>e.id===id).rankIdx,8);
  assert.equal(a.el('note-area').value,'EX練習');assert.equal(a.el('note-section').open,true);
  a.el('u-rank').value='8';a.el('u-rank').dispatchEvent(new a.w.Event('change'));
  assert.equal(a.state().simUpdateEntries.length,0);assert.equal(a.el('mobile-total-delta').textContent,'+0');
});

test('bulk rank changes apply to selected songs across categories and preserve selection for further edits',async t=>{
  const a=app(t);await sample(a);a.w.switchMode('update');a.w.toggleBulkMode();
  assert.equal(a.el('u-rank').disabled,true);assert.equal(a.el('btn-delete-entry').disabled,true);
  const classic=a.state().skillData.CLASSIC.find(e=>e.rankIdx===8),gold=a.state().skillData.GOLD.find(e=>e.rankIdx===9);
  a.w.toggleBulkSelect('CLASSIC',classic.id);a.w.toggleBulkSelect('GOLD',gold.id);
  assert.equal(a.el('u-rank').value,'');assert.equal(a.el('u-rank').disabled,false);
  assert.equal(a.el('note-section').style.display,'none');
  a.el('u-rank').value='10';a.el('u-rank').dispatchEvent(new a.w.Event('change'));
  assert.equal(a.state().simUpdateEntries.length,2);assert.ok(a.state().simUpdateEntries.every(e=>e.newRankIdx===10));
  assert.equal(a.run('bulkSelectedEntries.size'),2);
  a.el('u-rank').value='9';a.el('u-rank').dispatchEvent(new a.w.Event('change'));
  assert.equal(a.state().simUpdateEntries.length,1);assert.equal(a.state().simUpdateEntries[0].entryId,classic.id);
  a.w.toggleBulkSelect('CLASSIC',classic.id);a.w.toggleBulkSelect('GOLD',gold.id);
  const state=a.state();a.el('u-rank').value='10';a.w.addUpdateEntry();assert.deepEqual(a.state(),state);
  a.w.toggleBulkMode();assert.equal(a.el('u-song').disabled,false);assert.equal(a.el('btn-delete-entry').disabled,false);
});

test('mobile bulk selection closes the editor and floating rank controls keep selection visible until exit',async t=>{
  const a=app(t);a.w.innerWidth=375;await sample(a);
  a.w.openMobRpane();assert.ok(a.el('right').classList.contains('mob-open'));
  a.w.toggleBulkMode();
  assert.equal(a.el('right').classList.contains('mob-open'),false);
  assert.equal(a.el('mob-overlay').classList.contains('on'),false);
  assert.equal(a.w.document.body.style.overflow,'');
  assert.equal(a.el('bulk-toolbar').hidden,false);assert.equal(a.el('bulk-count').textContent,'0曲');
  assert.ok(a.w.document.body.classList.contains('is-bulk'));assert.equal(a.el('bulk-rank').disabled,true);
  const rows=[a.el('tbl-classic').querySelector('tbody tr'),a.el('tbl-gold').querySelector('tbody tr')];
  rows.forEach(row=>row.click());assert.equal(a.el('bulk-count').textContent,'2曲');
  assert.equal(a.w.document.querySelectorAll('tr[aria-pressed="true"]').length,2);
  a.el('bulk-rank').value='10';a.el('bulk-rank').dispatchEvent(new a.w.Event('change'));
  assert.equal(a.state().simUpdateEntries.length,2);assert.ok(a.state().simUpdateEntries.every(e=>e.newRankIdx===10));
  assert.equal(a.el('bulk-count').textContent,'2曲');assert.match(a.el('bulk-total').textContent,/TOTAL 83,541 →/);
  a.el('bulk-toolbar').querySelector('button').click();
  assert.equal(a.el('bulk-toolbar').hidden,true);assert.equal(a.run('bulkSelectedEntries.size'),0);
  assert.equal(a.w.document.body.classList.contains('is-bulk'),false);
  assert.equal(a.w.document.querySelectorAll('tr[aria-pressed]').length,0);
  a.w.toggleBulkMode();a.w.switchMode('candidate');assert.equal(a.el('bulk-toolbar').hidden,true);
});

test('an edited song outside the top thirty remains selected while its rank changes',async t=>{
  const a=app(t);await sample(a);add(a);
  const id="I'm so Happy::EXPERT";
  a.w.selectRowForUpdate('CLASSIC',id);
  a.el('u-rank').value='1';a.el('u-rank').dispatchEvent(new a.w.Event('change'));
  assert.equal(a.el('u-song').value,id);
  assert.equal(a.run('top30(buildSimData().CLASSIC).some(e=>e.id==='+JSON.stringify(id)+')'),false);
  a.w.selectRowForUpdate('CLASSIC',id);assert.equal(a.el('u-song').value,id);assert.equal(a.el('u-rank').value,'1');
  a.el('u-rank').value='10';a.el('u-rank').dispatchEvent(new a.w.Event('change'));
  assert.equal(a.state().simUpdateEntries.find(e=>e.entryId===id).newRankIdx,10);
});

test('new songs are inserted only by the add button and their optional notes stay available',async t=>{
  const a=app(t);await sample(a);a.w.switchMode('new');
  a.el('n-rank').value='10';a.el('n-rank').dispatchEvent(new a.w.Event('change'));
  assert.equal(a.state().simNewEntries.length,0);
  a.el('btn-add-entry').click();const id=a.state().simNewEntries[0].id;
  a.w.editNewEntry(id);a.el('u-rank').value='9';a.el('u-rank').dispatchEvent(new a.w.Event('change'));
  assert.equal(a.state().simNewEntries.length,1);assert.equal(a.state().simNewEntries[0].rankIdx,9);
  a.w.switchMode('candidate');a.w.addCandidateEntry();
  assert.equal(a.el('cand-note-section').tagName,'DETAILS');assert.equal(a.el('cand-note-section').open,false);
});

test('backup round trip preserves pending additions, updates, deletions, targets, notes and candidates',async t=>{
  const a=app(t);await sample(a);add(a);
  a.w.applyRankChange('CLASSIC',"I'm so Happy::EXPERT",10);
  a.el('u-cat').value='WHITE';a.w.refreshUpdateSongs();a.w.deleteSelectedEntry();
  a.w.setTarget(90000);a.el('sim-comment-area').value='来月の目標';a.w.onCommentInput(a.el('sim-comment-area'));
  a.w.switchMode('candidate');a.el('c-name').value='練習する曲';a.w.addCandidateEntry();
  a.el('cand-note-area').value='メモ';a.w.onNoteInput(a.el('cand-note-area'));
  const saved=a.state(),total=a.run('grandTotal(buildSimData())');
  a.w.restoreBackup(saved);
  const restored=a.state();delete saved.exported_at;delete restored.exported_at;
  assert.deepEqual(restored,saved);assert.equal(a.run('grandTotal(buildSimData())'),total);
  assert.equal(a.el('target-val').value,'90000');assert.equal(a.el('sim-comment-area').value,'来月の目標');
});

test('invalid backups are rejected before changing the current editor',async t=>{
  const a=app(t);await sample(a);const previous=a.state();
  const invalid=structuredClone(previous);invalid.skillData.CLASSIC[0].diff='<img src=x>';
  assert.throws(()=>a.w.restoreBackup(invalid),/難易度/);
  const after=a.state();delete previous.exported_at;delete after.exported_at;assert.deepEqual(after,previous);
});

test('metadata edits warn about unsaved changes; opening notes alone stays clean',async t=>{
  const a=app(t);await sample(a);assert.equal(a.run('simDirty'),false);
  a.w.selectRowForUpdate('CLASSIC',"I'm so Happy::EXPERT");assert.equal(a.run('simDirty'),false);
  a.w.setTarget(90000);assert.equal(a.run('simDirty'),true);
  await a.w.loadFromSupabase(a.state().uuid);assert.equal(a.run('simDirty'),false);
  a.w.onCommentInput({value:'コメント'});assert.equal(a.run('simDirty'),true);
  await a.w.loadFromSupabase(a.state().uuid);a.w.switchMode('candidate');a.w.addCandidateEntry();assert.equal(a.run('simDirty'),true);
});

test('save and reload allocate unique IDs, rebase changes and preserve history',async t=>{
  const a=app(t);await sample(a);const original=a.state().uuid;add(a);
  await a.w.saveToSupabase(true);
  const first=a.state().uuid;assert.notEqual(first,original);assert.equal(a.state().simNewEntries.length,0);
  assert.equal(a.run('parentChain[0].uuid'),original);
  await a.w.loadFromSupabase(first);add(a,'別の曲');
  const ids=a.run('buildSimData().CLASSIC.map(e=>e.id)');assert.equal(new Set(ids).size,ids.length);
  await a.w.saveToSupabase(true);
  assert.equal(a.run('parentChain[0].uuid'),first);
  assert.equal(a.run('skillData.CLASSIC.filter(e=>e._sim==="new").length'),1);
});

test('double submit inserts once and storage errors leave the editor usable',async t=>{
  const a=app(t);add(a);
  await Promise.all([a.w.saveToSupabase(false),a.w.saveToSupabase(false)]);
  assert.equal(Object.keys(JSON.parse(a.w.localStorage.getItem('ddr-preview-records-v1'))).length,1);
  a.run("supabaseClient={from(){return {insert(){return this},select(){return this},async single(){throw new Error('network failed')}}}}");
  add(a);await a.w.saveToSupabase(false);
  assert.equal(a.run('saveInFlight'),false);assert.equal(a.el('main').inert,false);assert.equal(a.run('simDirty'),true);
  assert.match(a.el('import-status').textContent,/network failed/);
});

test('changing backup without a UUID clears the previous record identity',async t=>{
  const a=app(t);await sample(a);const backup=a.state();backup.uuid=null;backup.title='';
  a.w.restoreBackup(backup);assert.equal(a.state().uuid,null);assert.equal(a.w.location.search,'');
  assert.equal(a.el('hd-uuid').style.display,'none');
});

test('bookmarklet targets the current preview URL and validates the sender window',t=>{
  const a=app(t);const code=a.w.bookmarkletCode();
  assert.match(code,/https:\/\/preview.example\//);assert.doesNotMatch(code,/harug5152.github.io/);
  assert.doesNotMatch(code,/[\r\n]/);
  assert.match(code,/ev.source !== child/);assert.match(code,/attempts > 120/);
});

test('365-day TTL warns only in the final 30 days',t=>{
  const a=app(t);
  for(const [days,expected] of [[334,false],[335,true],[365,true]]){
    a.w.closeTTLModal();a.w.checkTTL(new Date(Date.now()-days*86400000).toISOString());
    assert.equal(a.el('ttl-modal').classList.contains('on'),expected);
  }
});

test('bookmarklet extracts official table structure and stops transfer after ready',t=>{
  const a=app(t);
  const fixture=new JSDOM(`<table class="theme-classic"><tbody><tr class="data"><td class="chart"><div class="music-name">I'm so Happy</div><div class="diff EXPERT"><span class="level">Lv.16</span></div></td><td class="skill-value">917</td><td class="flare-rank"><img src="flare_8.png"></td></tr></tbody></table>`,{url:'https://p.eagate.573.jp/game/ddr/ddrworld/playdata/flare_data_double.html',runScripts:'outside-only'});
  t.after(()=>fixture.window.close());const w=fixture.window;
  let opened,callback,cleared=false,payload;
  const child={closed:false,postMessage(value){payload=value;}};
  w.open=url=>{opened=url;return child;};w.setInterval=fn=>{callback=fn;return 1;};w.clearInterval=()=>{cleared=true;};
  w.eval(a.w.bookmarkletCode().replace(/^javascript:/,''));
  assert.equal(opened,'https://preview.example/?import=actual');callback();
  assert.equal(payload.data.CLASSIC[0].style,'DP');assert.equal(payload.data.CLASSIC[0].fs,917);
  assert.equal(payload.data.CLASSIC[0].rankIdx,8);assert.equal(payload.data.CLASSIC[0].level,16);
  w.dispatchEvent(new w.MessageEvent('message',{origin:'https://preview.example',source:{},data:{type:'ddr-flare-actual-import-ready'}}));assert.equal(cleared,false);
  w.dispatchEvent(new w.MessageEvent('message',{origin:'https://preview.example',source:child,data:{type:'ddr-flare-actual-import-ready'}}));assert.equal(cleared,true);
});

test('expired record extension failures are shown without claiming success',async t=>{
  const a=app(t);await sample(a);
  a.run("supabaseClient.rpc=async()=>({error:{message:'missing RPC'}})");
  await a.w.loadFromSupabase(a.state().uuid);
  assert.match(a.el('import-status').textContent,/延長に失敗/);
  assert.equal(a.el('ttl-modal').classList.contains('on'),false);
});

test('reset restores the saved comment, target and candidates together',async t=>{
  const a=app(t);await sample(a);
  a.w.onCommentInput({value:'保存するメモ'});a.w.setTarget(90000);
  await a.w.saveToSupabase(true);
  a.w.onCommentInput({value:'編集中のメモ'});a.w.setTarget(93000);add(a);
  a.w.switchMode('candidate');a.w.addCandidateEntry();a.w.resetSim();
  assert.equal(a.state().comment,'保存するメモ');assert.equal(a.state().targetSkill,90000);
  assert.equal(a.state().candidateEntries.length,0);assert.equal(a.state().simNewEntries.length,0);
  assert.equal(a.run('simDirty'),false);
});

test('saved plans retain totals, distributions and row colors after reload without a parent record',async t=>{
  const a=app(t);await sample(a);
  const original=a.state().uuid,before=a.run('grandTotal(skillData)');
  a.w.applyRankChange('CLASSIC',"I'm so Happy::EXPERT",9);add(a,'追加する曲');a.w.render();
  const after=a.run('grandTotal(buildSimData())'),stats=a.w.buildStatsHtml();
  const newId=a.state().simNewEntries[0].id;
  await a.w.saveToSupabase(false);
  const savedId=a.state().uuid;
  const records=JSON.parse(a.w.localStorage.getItem('ddr-preview-records-v1'));
  delete records[original];a.w.localStorage.setItem('ddr-preview-records-v1',JSON.stringify(records));
  await a.w.loadFromSupabase(savedId);
  assert.equal(a.run('grandTotal(comparisonContext().before)'),before);
  assert.equal(a.run('grandTotal(comparisonContext().after)'),after);
  assert.equal(a.w.buildStatsHtml(),stats);
  assert.equal(a.el('mobile-total-before').textContent,before.toLocaleString());
  assert.equal(a.el('mobile-total-after').textContent,after.toLocaleString());
  assert.equal(a.el('mobile-total-delta').textContent,'+'+(after-before).toLocaleString());
  const rows=[...a.w.document.querySelectorAll('#tbl-classic tbody tr')];
  assert.ok(rows.find(r=>r.dataset.entryId==="I'm so Happy::EXPERT").classList.contains('sim-mod'));
  assert.ok(rows.find(r=>r.dataset.entryId===newId).classList.contains('sim-in'));
  const headers=[...a.el('sim-stats').querySelector('table.stats-tbl').querySelectorAll('th')].map(e=>e.textContent);
  assert.deepEqual(headers,['項目','前','後','差']);
});

test('a second edit and save compare to the immediately preceding saved values',async t=>{
  const a=app(t);await sample(a);
  a.w.applyRankChange('CLASSIC',"I'm so Happy::EXPERT",9);
  await a.w.saveToSupabase(true);
  const firstTotal=a.run('grandTotal(skillData)');
  a.w.applyRankChange('CLASSIC',"I'm so Happy::EXPERT",10);a.w.render();
  assert.equal(a.run('grandTotal(comparisonContext().before)'),firstTotal);
  assert.equal(a.run('grandTotal(comparisonContext().after)-grandTotal(comparisonContext().before)'),38);
  await a.w.saveToSupabase(true);
  await a.w.loadFromSupabase(a.state().uuid);
  assert.equal(a.run('grandTotal(comparisonContext().before)'),firstTotal);
  assert.equal(a.run('grandTotal(comparisonContext().after)-grandTotal(comparisonContext().before)'),38);
  assert.equal(a.el('mobile-total-delta').textContent,'+38');
});

test('legacy saved plans use their parent history when no comparison snapshot exists',async t=>{
  const a=app(t);await sample(a);const before=a.run('grandTotal(skillData)');
  a.w.applyRankChange('CLASSIC',"I'm so Happy::EXPERT",10);
  await a.w.saveToSupabase(true);
  const uuid=a.state().uuid,records=JSON.parse(a.w.localStorage.getItem('ddr-preview-records-v1'));
  delete records[uuid].data._comparisonBase;
  a.w.localStorage.setItem('ddr-preview-records-v1',JSON.stringify(records));
  await a.w.loadFromSupabase(uuid);
  assert.equal(a.run('grandTotal(comparisonContext().before)'),before);
  assert.equal(a.el('mobile-total-delta').textContent,'+75');
});

test('mobile controls dock outside the scrolling editor and stay above the keyboard',async t=>{
  const a=app(t);a.w.innerWidth=375;
  assert.equal(a.el('mobile-total').hidden,true);await sample(a);
  a.w.selectRowForUpdate('CLASSIC',"I'm so Happy::EXPERT");
  assert.ok(a.el('right').classList.contains('mob-open'));
  assert.equal(a.el('mobile-actions').parentElement,a.el('editor-actions-slot'));
  assert.equal(a.el('rpane-body').contains(a.el('mobile-actions')),false);
  assert.equal(a.el('mobile-total').hidden,false);
  a.w.applyRankChange('CLASSIC',"I'm so Happy::EXPERT",10);a.w.render();
  assert.equal(a.el('mobile-total-delta').textContent,'+75');
  a.w.innerHeight=800;Object.defineProperty(a.w,'visualViewport',{value:{height:550},configurable:true});
  a.w.adjustBottomUI();assert.equal(a.el('mobile-actions').style.bottom,'');
  assert.equal(a.w.document.documentElement.style.getPropertyValue('--editor-viewport-height'),'550px');
  assert.equal(a.el('bulk-toolbar').style.bottom,'274px');
  a.w.closeMobRpane();
  assert.equal(a.el('mobile-actions').parentElement,a.el('mobile-actions-home'));
  assert.equal(a.el('mobile-actions').style.bottom,'274px');
  assert.equal(a.el('mob-fab').textContent,'編集');
  a.w.openMobRpane();a.w.innerWidth=1024;a.w.adjustBottomUI();
  assert.equal(a.el('mobile-actions').parentElement,a.el('mobile-actions-home'));
  assert.equal(a.el('right').classList.contains('mob-open'),false);
  assert.equal(a.w.document.body.style.overflow,'');
});

test('the mobile editor header keeps style and plan name together and song deletion belongs to its song field',async t=>{
  const a=app(t);await sample(a);
  assert.equal(a.el('mob-style-badge').parentElement,a.el('mob-uuid-display').parentElement);
  assert.equal(a.el('mob-style-badge').textContent,'SP');
  assert.equal(a.el('mob-uuid-display').textContent,a.state().title);
  assert.equal(a.el('mob-stats').querySelectorAll('.mob-stat-row,.mob-next-row').length,0);
  assert.equal(a.el('btn-delete-entry').closest('.fg').querySelector('select'),a.el('u-song'));
  const removed=a.el('u-song').value;a.el('btn-delete-entry').click();
  assert.equal(a.state().simDeleteEntries[0].entryId,removed);
  assert.equal(a.el('btn-delete-entry').disabled,false);
});

test('comparison survives backup restore and resetting subsequent edits',async t=>{
  const a=app(t);await sample(a);
  a.w.applyRankChange('CLASSIC',"I'm so Happy::EXPERT",9);
  await a.w.saveToSupabase(false);
  const backup=a.state();a.w.restoreBackup(backup);a.w.checkpointEditor();
  assert.equal(a.run('grandTotal(comparisonContext().after)-grandTotal(comparisonContext().before)'),37);
  a.w.applyRankChange('CLASSIC',"I'm so Happy::EXPERT",10);a.w.render();
  a.w.resetSim();
  assert.equal(a.el('mobile-total-delta').textContent,'+37');
});

test('export appends a full-width legend beneath the tables and keeps fixed image widths',async t=>{
  const a=app(t);await sample(a);const captures=[],draws=[];
  a.w.toggleBulkMode();a.w.toggleBulkSelect('CLASSIC',a.state().skillData.CLASSIC[0].id);
  a.w.renderSkillImage=a.renderImage;
  const context={clearRect(){},fillRect(){},getImageData(){return {data:[0,0,0,255]};},drawImage(...args){draws.push(args);}};
  a.w.HTMLCanvasElement.prototype.getContext=()=>context;
  a.w.HTMLCanvasElement.prototype.toDataURL=()=> 'data:image/png;base64,AA==';
  a.w.HTMLAnchorElement.prototype.click=()=>{};
  a.w.html2canvas=async element=>{
    captures.push({id:element.id,legend:element.classList.contains('export-legend'),text:element.textContent,width:element.style.width,checkboxes:element.querySelectorAll('.bulk-chk,.bulk-selected').length});
    return {width:parseInt(element.style.width),height:element.classList.contains('export-legend')?30:100};
  };
  await a.w.saveAsImage();
  assert.equal(a.w.lastAlert,undefined);assert.equal(captures.length,4);
  assert.equal(captures.find(e=>e.id==='center').width,'950px');
  assert.equal(captures.find(e=>e.id==='center').checkboxes,0);
  assert.equal(a.w.document.querySelectorAll('tr.bulk-selected').length,1);
  assert.equal(captures.find(e=>e.id==='rpane-body').width,'360px');
  const footer=captures.find(e=>e.legend);
  assert.equal(footer.width,'1310px');assert.match(footer.text,/新規/);assert.match(footer.text,/変更/);
  assert.equal(draws.length,4);assert.equal(draws[3][2],200);
  assert.equal(a.w.document.querySelector('.export-legend'),null);
});

test('an imported record appears as the original version without any parent',async t=>{
  const a=app(t);await sample(a);
  assert.equal(a.el('parent-section').style.display,'');
  assert.equal(a.el('parent-count').textContent,'1');
  const rows=a.el('parent-tree').querySelectorAll('.parent-tree-item');
  assert.equal(rows.length,1);assert.match(rows[0].textContent,/原本/);
  assert.equal(rows[0].dataset.current,'true');assert.equal(rows[0].dataset.draft,'false');
  assert.equal(rows[0].querySelector('a').getAttribute('href'),'?id='+a.state().uuid);
});

test('edited and saved plans show both the original and the currently viewed revision',async t=>{
  const a=app(t);await sample(a);
  a.w.applyRankChange('CLASSIC',"I'm so Happy::EXPERT",10);a.w.render();
  assert.equal(a.el('parent-count').textContent,'2');
  assert.match(a.el('parent-tree').textContent,/原本.*修正後.*未保存/);
  await a.w.saveToSupabase(true);
  const current=a.state().uuid;await a.w.loadFromSupabase(current);
  assert.equal(a.el('parent-count').textContent,'2');
  const rows=a.el('parent-tree').querySelectorAll('.parent-tree-item');
  assert.match(rows[0].textContent,/原本/);assert.match(rows[1].textContent,/修正後.*\+75.*表示中/);
  assert.equal(rows[1].dataset.current,'true');assert.equal(rows[1].dataset.draft,'false');
  assert.equal(rows[1].querySelector('a').getAttribute('href'),'?id='+current);
});

test('saving imported scores without edits does not add an identical history version',async t=>{
  const a=app(t);await sample(a);
  await a.w.saveToSupabase(true);
  await a.w.loadFromSupabase(a.state().uuid);
  assert.equal(a.el('parent-count').textContent,'1');
  assert.match(a.el('parent-tree').textContent,/原本.*表示中/);
  assert.doesNotMatch(a.el('parent-tree').textContent,/修正後/);
  await a.w.saveToSupabase(true);
  assert.equal(a.el('parent-count').textContent,'1');
});

test('floating save saves immediately with an automatic name and history while editing',async t=>{
  const a=app(t);a.w.innerWidth=375;
  assert.equal(a.el('mob-save').hidden,true);await sample(a);
  const original=a.state().uuid;
  a.w.selectRowForUpdate('CLASSIC',"I'm so Happy::EXPERT");
  a.w.applyRankChange('CLASSIC',"I'm so Happy::EXPERT",9);a.w.render();
  assert.equal(a.el('mob-save').hidden,false);assert.equal(a.el('mob-save').disabled,false);
  assert.equal(a.el('mob-save').nextElementSibling,a.el('mob-fab'));
  assert.equal(a.el('mob-save').parentElement,a.el('mobile-total').parentElement);
  a.el('mob-save').click();
  await new Promise(resolve=>a.w.setTimeout(resolve,0));
  assert.notEqual(a.state().uuid,original);
  assert.equal(a.run('parentChain[0].uuid'),original);
  assert.equal(a.state().title,a.w.defaultSimTitle()+' '+a.run('grandTotal(skillData)').toLocaleString('ja-JP')+' SP');
  assert.ok(a.el('uuid-modal').classList.contains('on'));
  assert.equal(a.el('share-preview-image').hidden,false);
  assert.equal(a.el('btn-save').textContent,'共有');
  assert.ok(a.el('right').classList.contains('mob-open'));
  assert.equal(a.el('mob-fab').getAttribute('aria-expanded'),'true');
});

test('floating save is disabled during a request and enabled again after saving',async t=>{
  const a=app(t);await sample(a);add(a);

  const pending=a.w.saveToSupabase(true);
  assert.equal(a.el('mob-save').disabled,true);assert.equal(a.el('btn-save').disabled,true);
  assert.equal(a.el('mob-save').textContent,'保存中');
  await pending;
  assert.equal(a.el('mob-save').disabled,false);assert.equal(a.el('mob-save').textContent,'共有');
  assert.equal(a.w.getComputedStyle(a.el('mob-save')).opacity,'1');
  assert.equal(a.w.getComputedStyle(a.el('btn-save')).opacity,'1');
  add(a);assert.equal(a.el('mob-save').disabled,false);assert.equal(a.el('mob-save').textContent,'保存');
});

test('one save or share action changes with dirty state and sharing adds no history record',async t=>{
  const a=app(t);await sample(a);
  const original=a.state().uuid;
  const recordCount=()=>Object.keys(JSON.parse(a.w.localStorage.getItem('ddr-preview-records-v1'))).length;
  const count=recordCount();
  assert.equal(a.el('btn-save').textContent,'共有');assert.equal(a.el('mob-save').textContent,'共有');
  assert.equal(a.el('btn-save').disabled,false);assert.equal(a.w.document.getElementById('saved-actions'),null);
  await a.w.saveOrShare();assert.equal(a.state().uuid,original);assert.equal(recordCount(),count);
  assert.ok(a.el('uuid-modal').classList.contains('on'));a.w.closeDialog('uuid-modal');
  add(a);assert.equal(a.el('btn-save').textContent,'保存');
  await a.w.saveOrShare();const revised=a.state().uuid;
  assert.notEqual(revised,original);assert.equal(recordCount(),count+1);
  assert.equal(a.el('btn-save').textContent,'共有');assert.equal(a.el('mob-save').textContent,'共有');
  await a.w.saveOrShare();assert.equal(recordCount(),count+1);assert.equal(a.state().uuid,revised);
});

test('new imports select a saved plan and compare actual progress in one import step',async t=>{
  const a=app(t);await sample(a);
  a.w.applyRankChange('CLASSIC',"I'm so Happy::EXPERT",10);await a.w.saveToSupabase();
  const plan=a.state().uuid;
  await a.w.trySample();
  assert.equal(a.el('actual-import-plan').value,plan);
  assert.equal(a.el('actual-import-parent').value,plan);
  assert.equal(a.el('actual-import-options').open,false);
  const incoming=a.run('pendingActualImport');
  const song=incoming.CLASSIC.find(e=>e.id==="I'm so Happy::EXPERT");song.rankIdx=9;song.fs=954;
  await a.w.prepareActualImport();
  assert.equal(a.state().recordType,'actual');
  assert.equal(a.run('parentChain[0].uuid'),plan);
  assert.equal(a.el('actual-import-modal').classList.contains('on'),false);
  assert.match(a.el('parent-achievement').textContent,/◐ 1/);
  assert.equal(a.el('mobile-total-delta').textContent,'+37');
});

test('comparison candidates exclude other styles and allow opting out',async t=>{
  const a=app(t);await sample(a);add(a);await a.w.saveToSupabase();
  const plan=a.state().uuid;
  const incoming=a.state().skillData;
  for(const entries of Object.values(incoming))for(const e of entries)e.style='DP';
  await a.w.receiveActualImport(incoming,null,'','');
  assert.equal(a.el('actual-import-plan').value,'');
  assert.equal([...a.el('actual-import-plan').options].some(option=>option.value===plan),false);
  await a.w.trySample();assert.equal(a.el('actual-import-plan').value,plan);
  a.el('actual-import-plan').value='';a.w.selectImportComparison();
  await a.w.prepareActualImport();
  assert.equal(a.run('parentChain.length'),0);
});

test('old browser history without record metadata still offers the saved plan',async t=>{
  const a=app(t);await sample(a);add(a);await a.w.saveToSupabase();
  const plan=a.state().uuid;
  a.w.localStorage.setItem('ddr-preview-recent',JSON.stringify([{uuid:plan,title:'以前の計画'}]));
  await a.w.trySample();
  assert.equal(a.el('actual-import-plan').value,plan);
  const cached=JSON.parse(a.w.localStorage.getItem('ddr-preview-recent'));
  assert.equal(cached[0].recordType,'simulation');assert.equal(cached[0].style,'SP');
});

test('abbreviated new songs can still be mapped to actual songs when importing against a saved plan',async t=>{
  const a=app(t);await sample(a);add(a,'省略名');await a.w.saveToSupabase();
  const plan=a.state().uuid,plannedId=a.state().skillData.CLASSIC.find(e=>e.name==='省略名').id;
  await a.w.trySample();
  const incoming=a.run('pendingActualImport');
  incoming.CLASSIC[0]={id:'正式曲名::CHALLENGE',name:'正式曲名',diff:'CHALLENGE',style:'SP',level:17,rankIdx:10,fs:1016,date:'0000-00-00'};
  await a.w.prepareActualImport();
  assert.equal(a.el('actual-import-modal').classList.contains('on'),true);
  assert.equal(a.el('actual-import-next').textContent,'比較して取り込む');
  const mapping=a.w.document.querySelector('.actual-mapping-select');
  mapping.value=plannedId;await a.w.finalizeActualImport();
  assert.equal(a.run('parentChain[0].uuid'),plan);
  assert.equal(a.state().parentMappings[plannedId],'正式曲名::CHALLENGE');
  assert.match(a.el('parent-achievement').textContent,/✓ 1/);
});

test('saving without changes reuses the saved record instead of inserting again',async t=>{
  const a=app(t);await sample(a);
  const uuid=a.state().uuid;
  await a.w.saveToSupabase();
  assert.equal(a.state().uuid,uuid);
  assert.equal(Object.keys(JSON.parse(a.w.localStorage.getItem('ddr-preview-records-v1'))).length,1);
});

test('progress after several plan revisions remains relative to the imported actual scores',async t=>{
  const a=app(t);await sample(a);
  a.w.applyRankChange('CLASSIC',"I'm so Happy::EXPERT",9);await a.w.saveToSupabase();
  a.w.applyRankChange('WHITE','サンプル WHITE::CHALLENGE',10);await a.w.saveToSupabase();
  const plan=a.state().uuid;
  await a.w.trySample();assert.equal(a.el('actual-import-plan').value,plan);
  const song=a.run('pendingActualImport.CLASSIC').find(e=>e.id==="I'm so Happy::EXPERT");
  song.rankIdx=9;song.fs=954;
  await a.w.prepareActualImport();
  assert.equal(a.el('mobile-total-delta').textContent,'+37');
  assert.match(a.el('parent-achievement').textContent,/✓ 1.*△ 1/);
  const row=[...a.w.document.querySelectorAll('#tbl-classic tbody tr')].find(r=>r.dataset.entryId==="I'm so Happy::EXPERT");
  assert.ok(row.classList.contains('plan-achieved'));
});

test('automatic names use the score total and DP style; saved links can be copied from sharing',async t=>{
  const a=app(t);a.w.setSessionStyle('DP');add(a);await a.w.saveToSupabase();
  assert.equal(a.state().title,a.w.defaultSimTitle()+' 1,016 DP');
  let copied='';
  Object.defineProperty(a.w.navigator,'clipboard',{value:{async writeText(value){copied=value;}},configurable:true});
  a.w.copyModalURL();
  await Promise.resolve();assert.equal(copied,'https://preview.example/?id='+a.state().uuid);
  assert.equal(a.el('copy-feedback').textContent,'コピーしました');
  assert.ok(a.el('uuid-modal').classList.contains('on'));
});

test('saved plans remain comparison candidates after they fall out of recent history',async t=>{
  const a=app(t);await sample(a);add(a);await a.w.saveToSupabase();
  const plan=a.state().uuid;
  a.w.localStorage.setItem('ddr-preview-recent','[]');
  await a.w.trySample();
  assert.equal(a.el('actual-import-plan').value,plan);
});

test('sharing reuses preview images and keeps high resolution downloads separate',async t=>{
  const a=app(t);await sample(a);const calls=[];
  a.w.renderSkillImage=async scale=>{calls.push(scale);return 'data:image/png;base64,AA==';};
  a.w.HTMLAnchorElement.prototype.click=()=>{};
  await a.w.showModal(a.state().uuid);await a.w.showModal(a.state().uuid);
  assert.deepEqual(calls,[1]);assert.equal(a.el('share-preview-image').hidden,false);
  await a.w.saveAsImage();await a.w.saveAsImage();
  assert.deepEqual(calls,[1,3]);
  a.w.closeModal();add(a);await a.w.saveToSupabase();await a.w.showModal(a.state().uuid);
  assert.deepEqual(calls,[1,3,1]);
});

test('an older preview finishing late cannot replace the current share preview',async t=>{
  const a=app(t);await sample(a);let finishOld,calls=0;
  a.w.renderSkillImage=scale=>{
    calls++;
    return calls===1?new Promise(resolve=>{finishOld=resolve;}):Promise.resolve('data:image/png;base64,TkVX');
  };
  const old=a.w.showModal(a.state().uuid);await Promise.resolve();
  a.w.closeModal();add(a);
  const current=a.w.showModal(a.state().uuid);
  finishOld('data:image/png;base64,T0xE');await old;await current;
  assert.equal(calls,2);assert.equal(a.el('share-preview-image').src,'data:image/png;base64,TkVX');
});

test('a preview failure does not undo a successful save or block URL sharing',async t=>{
  const a=app(t);await sample(a);const original=a.state().uuid;add(a);
  a.w.renderSkillImage=async()=>{throw new Error('render failed');};
  await a.w.saveToSupabase();await a.w.showModal(a.state().uuid);
  assert.notEqual(a.state().uuid,original);assert.equal(a.run('simDirty'),false);
  assert.equal(a.el('main').inert,false);assert.equal(a.el('share-preview-image').hidden,true);
  assert.equal(a.el('share-preview-retry').hidden,false);assert.match(a.el('share-preview-status').textContent,/作成できません/);
  assert.match(a.el('modal-url-text').textContent,new RegExp(a.state().uuid));
  assert.equal(a.el('btn-save').disabled,false);
  a.w.renderSkillImage=async()=> 'data:image/png;base64,AA==';await a.w.showModal(a.state().uuid);
  assert.equal(a.el('share-preview-image').hidden,false);assert.equal(a.el('share-preview-retry').hidden,true);
});

test('failed image rendering restores page zoom and removes temporary clones',async t=>{
  const a=app(t);await sample(a);
  a.w.document.body.style.zoom='1.25';
  a.w.renderSkillImage=a.renderImage;a.w.normalizeCloneColors=()=>{};
  a.w.html2canvas=async()=>{throw new Error('capture failed');};
  await assert.rejects(a.w.getSkillImage(1),/capture failed/);
  assert.equal(a.w.document.body.style.zoom,'1.25');
  for(const id of ['center','rpane-body','header'])assert.equal(a.w.document.querySelectorAll('#'+id).length,1);
  assert.equal(a.w.document.querySelector('.export-legend'),null);
});

test('backup menu closes on outside taps and actions but stays open for inside taps',t=>{
  const a=app(t),menu=a.w.document.querySelector('.more-menu');
  menu.open=true;menu.querySelector('.more-items').click();assert.equal(menu.open,true);
  a.el('header').click();assert.equal(menu.open,false);
  menu.open=true;a.el('header').dispatchEvent(new a.w.Event('pointerdown',{bubbles:true}));assert.equal(menu.open,false);
  menu.open=true;let opened=0;a.w.triggerJSONImport=()=>{opened++;};
  menu.querySelector('.more-items button').click();assert.equal(opened,1);assert.equal(menu.open,false);
  menu.open=true;
  a.w.document.dispatchEvent(new a.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(menu.open,false);
});

test('removing a saved plan clears both lists and comparison suggestions, with undo and working URLs',async t=>{
  const a=app(t);await sample(a);add(a);await a.w.saveToSupabase();a.w.closeModal();
  const plan=a.state().uuid;
  a.w.openSavedPlans();
  const row=[...a.el('saved-plan-list').querySelectorAll('.saved-plan-row')].find(row=>row.dataset.planId===plan);
  row.querySelector('button').click();
  assert.equal(a.w.readSavedPlans().some(item=>item.uuid===plan),false);
  assert.equal(a.w.readRecent().some(item=>item.uuid===plan),false);
  assert.equal((await a.w.savedComparisons('SP',plan)).some(item=>item.uuid===plan),false);
  assert.ok(JSON.parse(a.w.localStorage.getItem('ddr-preview-records-v1'))[plan]);
  assert.equal(a.el('removed-plan-feedback').hidden,false);
  a.w.undoRemoveSavedRecord();
  assert.equal(a.w.readSavedPlans().some(item=>item.uuid===plan),true);
  assert.equal(a.w.readRecent().some(item=>item.uuid===plan),true);
  assert.equal(a.el('removed-plan-feedback').hidden,true);
  a.w.removeSavedRecord(plan);await a.w.loadFromSupabase(plan);
  assert.equal(a.state().uuid,plan);
  assert.equal(a.w.readSavedPlans().some(item=>item.uuid===plan),true);
});

test('plans outside recent history can also be removed from the saved plan list',async t=>{
  const a=app(t);await sample(a);add(a);await a.w.saveToSupabase();a.w.closeModal();
  const plan=a.state().uuid;
  a.w.localStorage.setItem('ddr-preview-recent','[]');a.w.renderRecent();a.w.openSavedPlans();
  assert.equal(a.el('btn-saved-plans').hidden,false);
  a.w.removeSavedRecord(plan);
  assert.equal(a.w.savedRecordEntries().length,0);assert.equal(a.el('btn-saved-plans').hidden,true);
  assert.match(a.el('saved-plan-list').textContent,/ありません/);
});

test('organizing saved plans during import clears a removed comparison and Escape closes only the list',async t=>{
  const a=app(t);await sample(a);add(a);await a.w.saveToSupabase();a.w.closeModal();
  const plan=a.state().uuid;await a.w.trySample();
  assert.equal(a.el('actual-import-plan').value,plan);
  a.w.openSavedPlans();a.w.removeSavedRecord(plan);
  assert.equal(a.el('actual-import-plan').value,'');assert.equal(a.el('actual-import-parent').value,'');
  a.w.document.dispatchEvent(new a.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(a.el('saved-plans-modal').classList.contains('on'),false);
  assert.equal(a.el('actual-import-modal').classList.contains('on'),true);
  await a.w.prepareActualImport();assert.equal(a.run('parentChain.length'),0);
});

test('canceling deletion preserves saved lists, comparison choice and stored data',async t=>{
  const a=app(t);await sample(a);add(a);await a.w.saveToSupabase();a.w.closeModal();
  const plan=a.state().uuid,title=a.state().title;await a.w.trySample();a.w.openSavedPlans();
  const before=JSON.stringify(a.w.localStorage),html=a.el('saved-plan-list').innerHTML;
  let prompt='';a.w.confirm=text=>{prompt=text;return false;};
  const row=[...a.el('saved-plan-list').querySelectorAll('.saved-plan-row')].find(row=>row.dataset.planId===plan);
  row.querySelector('button').click();
  assert.match(prompt,new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
  assert.equal(JSON.stringify(a.w.localStorage),before);
  assert.equal(a.el('saved-plan-list').innerHTML,html);
  assert.equal(a.el('actual-import-plan').value,plan);
  assert.equal(a.el('actual-import-parent').value,plan);
});

test('removing a recent shortcut also asks for confirmation',async t=>{
  const a=app(t);await sample(a);
  const original=a.state().uuid;
  let prompts=0;a.w.confirm=()=>{prompts++;return false;};
  a.el('recent-list').querySelector('.recent-remove').click();
  assert.equal(prompts,1);assert.equal(a.w.readRecent().some(item=>item.uuid===original),true);
  a.w.confirm=()=>{prompts++;return true;};
  a.el('recent-list').querySelector('.recent-remove').click();
  assert.equal(prompts,2);assert.equal(a.w.readRecent().some(item=>item.uuid===original),false);
});

test('the initial screen leads to import instructions and switches to the score editor after import',async t=>{
  const a=app(t);
  assert.ok(a.w.document.body.classList.contains('is-empty'));
  assert.ok(a.el('empty-banner').classList.contains('on'));
  assert.equal(a.el('recent-section').hidden,true);
  a.w.document.querySelector('.welcome-start').click();
  assert.ok(a.el('help-modal').classList.contains('on'));
  assert.equal(a.el('help-modal').querySelectorAll('a[href*="flare_data_"]').length,2);
  a.w.closeHelp();await sample(a);
  assert.equal(a.w.document.body.classList.contains('is-empty'),false);
  assert.equal(a.el('empty-banner').classList.contains('on'),false);
  assert.equal(a.run('skillData.CLASSIC.length'),30);
});

test('returning to an empty editor keeps saved records available below the initial guide',async t=>{
  const a=app(t);await sample(a);const original=a.state().uuid;
  a.w.restoreBackup({version:2,skillData:{CLASSIC:[],WHITE:[],GOLD:[]}});
  assert.ok(a.w.document.body.classList.contains('is-empty'));
  assert.equal(a.el('recent-section').hidden,false);
  assert.ok([...a.el('recent-list').querySelectorAll('a')].some(link=>link.getAttribute('href')==='?id='+original));
  await a.w.loadFromSupabase(original);
  assert.equal(a.w.document.body.classList.contains('is-empty'),false);
});

test('before and after totals retain their own rank colors and WORLD survives image export without a target',async t=>{
  const a=app(t);await sample(a);
  for(const thresholds of [[60000,63750,67500,71250],[75000,78750,82500,86250]]){
    assert.equal(new Set(thresholds.map(value=>a.w.getTargetRankStyle(value).valStyle)).size,4);
    for(const value of thresholds)assert.equal(a.w.getTargetRankStyle(value).valStyle,a.w.getTargetRankStyle(value).rankStyle);
  }
  const rankColors=a.run('RANK_COLORS');
  for(const color of Object.values(rankColors)){
    const lightness=[0,1,2,3].map(sub=>Number(color(sub).match(/,([\d.]+)%\)$/)[1]));
    assert.ok(lightness.every((value,index)=>index===0||value<lightness[index-1]));
    assert.ok(lightness[3]>=50);
  }
  const glowSizes=[90000,91000,92000,93000].map(value=>Number(a.w.getTargetRankStyle(value).valStyle.match(/drop-shadow\(0 0 (\d+)px/)[1]));
  assert.ok(glowSizes.every((size,index)=>index===0||size>glowSizes[index-1]));
  const before=a.state().skillData,after=structuredClone(before);
  for(const cat of ['CLASSIC','WHITE','GOLD']){
    before[cat].forEach(e=>e.fs=750);
    after[cat].forEach(e=>e.fs=1000);
  }
  a.w.restoreBackup({version:2,skillData:after,comparisonBase:before});
  let values=a.el('sim-result').querySelectorAll('.sr-total-value');
  assert.equal(values[0].textContent,'67,500');assert.equal(values[1].textContent,'90,000');
  assert.match(values[0].getAttribute('style'),/hsl\(230/);
  assert.match(values[1].getAttribute('style'),/linear-gradient/);
  assert.match(a.el('sim-result').textContent,/海王星\/NEPTUNE.*世界\/WORLD/s);
  before.CLASSIC.forEach(e=>e.fs=1000);
  a.w.restoreBackup({version:2,skillData:after,comparisonBase:before});
  values=a.el('sim-result').querySelectorAll('.sr-total-value');
  assert.equal(values[0].textContent,'75,000');assert.match(values[0].getAttribute('style'),/hsl\(28/);
  const rainbowText=[];
  const context={clearRect(){},fillRect(){},getImageData(){return {data:[0,0,0,255]};},drawImage(){},measureText(text){return {width:text.length*15};},createLinearGradient(){return {addColorStop(){}};},fillText(text){rainbowText.push(text);}};
  a.w.HTMLCanvasElement.prototype.getContext=()=>context;
  a.w.HTMLCanvasElement.prototype.toDataURL=()=> 'data:image/png;base64,AA==';
  a.w.html2canvas=async element=>{
    if(element.id==='rpane-body'){
      assert.equal(element.querySelectorAll('.sr-total-value img').length,1);
      assert.equal(element.querySelector('.sr-total-value').textContent,'75,000');
    }
    return {width:parseInt(element.style.width),height:100};
  };
  a.w.renderSkillImage=a.renderImage;
  await a.w.getSkillImage(1);
  assert.deepEqual(rainbowText,['90,000']);
  assert.equal(a.el('sim-result').querySelectorAll('.sr-total-value img').length,0);
});

test('target presets combine descending milestones and rank boundaries while progress stays with the target',async t=>{
  const a=app(t);await sample(a);
  const options=[...a.el('target-presets').options].filter(o=>o.value);
  const values=options.map(o=>Number(o.value));
  assert.ok(values.every((v,i)=>i===0||v<values[i-1]));
  assert.ok(values.includes(86250));assert.ok(values.includes(87000));
  assert.match(options.find(o=>o.value==='86250').textContent,/SUN\+\+\+.*86,250/);
  a.w.setTarget(91000);
  assert.equal(a.el('target-display').querySelectorAll('.prog-wrap').length,1);
  assert.equal(a.el('sim-result').querySelectorAll('.prog-wrap').length,0);
  a.w.render();assert.equal(a.el('target-display').querySelectorAll('.prog-wrap').length,1);
  a.w.selectRowForUpdate('CLASSIC',"I'm so Happy::EXPERT");
  assert.equal(a.w.document.activeElement,a.el('u-rank'));
});

test('the empty target preset clears a custom target and its progress',async t=>{
  const a=app(t);await sample(a);a.w.setTarget(91000);
  a.el('target-presets').value='';a.el('target-presets').dispatchEvent(new a.w.Event('change'));
  assert.equal(a.state().targetSkill,null);assert.equal(a.el('target-val').value,'');
  assert.equal(a.el('target-display').style.display,'none');
});
