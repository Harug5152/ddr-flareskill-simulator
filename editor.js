// Shared validation, backup and navigation helpers. No remote writes here.
function jsArg(value) { return esc(JSON.stringify(String(value))); }
function tierLabel(value) { return {SOON:'近いうち',MID:'中期',LONG:'長期'}[value]||''; }
function newEntryId(prefix) {
  return `${prefix}_${globalThis.crypto?.randomUUID?.() || Date.now().toString(36)+'_'+Math.random().toString(36).slice(2)}_${simCounter++}`;
}
function isPreview() { return typeof PREVIEW_MODE !== 'undefined' && PREVIEW_MODE === true; }
function recordTitle(data) {
  return `${defaultSimTitle()} ${grandTotal(data).toLocaleString('ja-JP')} ${detectStyleFromData(data)||sessionStyle||'SP'}`;
}
function markDirty() { simDirty = true; updateWorkflow(); }
function storageKey(name) { return `ddr-${isPreview()?'preview-':''}${name}`; }
function readRecent() {
  try {
    const items = JSON.parse(localStorage.getItem(storageKey('recent')) || '[]');
    return Array.isArray(items) ? items.filter(x=>x && parseSharedUuid(x.uuid) && typeof x.title==='string').slice(0,20) : [];
  } catch (_) { return []; }
}
function readSavedPlans() {
  try{
    const items=JSON.parse(localStorage.getItem(storageKey('plans'))||'[]');
    return Array.isArray(items)?items.filter(x=>x&&parseSharedUuid(x.uuid)&&typeof x.title==='string'&&x.recordType==='simulation'):[];
  }catch(_){return [];}
}
function hiddenRecordIds() {
  try{
    const ids=JSON.parse(localStorage.getItem(storageKey('hidden-records'))||'[]');
    return new Set(Array.isArray(ids)?ids.filter(id=>typeof id==='string'&&parseSharedUuid(id)):[]);
  }catch(_){return new Set();}
}
function savedRecordEntries() {
  const records=new Map(),hidden=hiddenRecordIds();
  [...readRecent(),...readSavedPlans()].forEach(item=>records.set(item.uuid,{...records.get(item.uuid),...item}));
  return [...records.values()].filter(item=>!hidden.has(item.uuid));
}
let lastRemovedRecord=null;
function renderSavedPlans() {
  const list=document.getElementById('saved-plan-list');
  if(!list)return;
  const entries=savedRecordEntries();
  document.getElementById('btn-saved-plans').hidden=entries.length===0;
  list.innerHTML=entries.length?entries.map(item=>`<div class="saved-plan-row" data-plan-id="${esc(item.uuid)}">
    <span class="saved-plan-kind">${item.recordType==='actual'?'実績':'計画'}</span>
    <a href="?id=${encodeURIComponent(item.uuid)}">${esc(item.title)}</a>
    <button class="btn-sm saved-plan-delete" onclick="removeSavedRecord(${jsArg(item.uuid)})" aria-label="${esc(item.title)}を一覧から削除">一覧から削除</button>
  </div>`).join(''):'<p>保存済みの計画はありません</p>';
  document.getElementById('removed-plan-feedback').hidden=!lastRemovedRecord;
}
function openSavedPlans() {
  renderSavedPlans();document.getElementById('saved-plans-status').textContent='';
  openDialog('saved-plans-modal');
}
function removeSavedRecord(uuid) {
  const item=savedRecordEntries().find(entry=>entry.uuid===uuid);
  if(!item)return;
  if(!window.confirm(`「${item.title}」を一覧から削除しますか？`))return;
  const recent=readRecent(),plans=readSavedPlans(),hidden=hiddenRecordIds();
  try{
    localStorage.setItem(storageKey('recent'),JSON.stringify(recent.filter(entry=>entry.uuid!==uuid)));
    localStorage.setItem(storageKey('plans'),JSON.stringify(plans.filter(entry=>entry.uuid!==uuid)));
    hidden.add(uuid);localStorage.setItem(storageKey('hidden-records'),JSON.stringify([...hidden]));
    lastRemovedRecord={item,recent:recent.find(entry=>entry.uuid===uuid),plan:plans.find(entry=>entry.uuid===uuid)};
    const select=document.getElementById('actual-import-plan'),selected=select.value===uuid;
    [...select.options].filter(option=>option.value===uuid).forEach(option=>option.remove());
    if(selected){select.value='';selectImportComparison();}
    renderRecent();
    if(document.getElementById('saved-plans-modal').classList.contains('on')){
      (document.querySelector('.saved-plan-delete')||document.querySelector('#saved-plans-modal .btn-close')).focus();
    }
  }catch(_){document.getElementById('saved-plans-status').textContent='一覧を更新できませんでした';}
}
function undoRemoveSavedRecord() {
  if(!lastRemovedRecord)return;
  const removed=lastRemovedRecord,hidden=hiddenRecordIds();
  try{
    hidden.delete(removed.item.uuid);localStorage.setItem(storageKey('hidden-records'),JSON.stringify([...hidden]));
    if(removed.recent)localStorage.setItem(storageKey('recent'),JSON.stringify([removed.recent,...readRecent().filter(x=>x.uuid!==removed.item.uuid)].slice(0,20)));
    if(removed.plan)localStorage.setItem(storageKey('plans'),JSON.stringify([removed.plan,...readSavedPlans().filter(x=>x.uuid!==removed.item.uuid)]));
    const select=document.getElementById('actual-import-plan');
    if(pendingActualImport&&removed.item.style===(detectStyleFromData(pendingActualImport)||'SP')&&![...select.options].some(x=>x.value===removed.item.uuid)){
      const option=document.createElement('option');option.value=removed.item.uuid;option.textContent=removed.item.title;
      select.insertBefore(option,[...select.options].find(x=>x.value==='manual')||null);
    }
    lastRemovedRecord=null;renderRecent();
  }catch(_){document.getElementById('saved-plans-status').textContent='一覧を更新できませんでした';}
}
function rememberRecord(uuid) {
  if (!parseSharedUuid(uuid)) return;
  try {
    const hidden=hiddenRecordIds();
    if(hidden.delete(uuid))localStorage.setItem(storageKey('hidden-records'),JSON.stringify([...hidden]));
    if(lastRemovedRecord?.item.uuid===uuid)lastRemovedRecord=null;
    const items = [{uuid,title:simTitle||recordTitle(skillData),recordType:currentRecordType,style:sessionStyle},...readRecent().filter(x=>x.uuid!==uuid)].slice(0,20);
    localStorage.setItem(storageKey('recent'),JSON.stringify(items));
    if(currentRecordType==='simulation')localStorage.setItem(storageKey('plans'),JSON.stringify([items[0],...readSavedPlans().filter(x=>x.uuid!==uuid)]));
    renderRecent();
  } catch (_) { /* Browser storage is optional outside preview mode. */ }
}
function renderRecent() {
  const el=document.getElementById('recent-list');
  const hidden=hiddenRecordIds();
  const recent=readRecent().filter(x=>!hidden.has(x.uuid)).slice(0,6);
  if(el) el.innerHTML=recent.map(x=>`<span class="recent-item"><a href="?id=${encodeURIComponent(x.uuid)}">${esc(x.title)}</a><button class="recent-remove" onclick="removeSavedRecord(${jsArg(x.uuid)})" aria-label="${esc(x.title)}を一覧から削除">×</button></span>`).join('');
  document.getElementById('recent-section').hidden=recent.length===0;
  renderSavedPlans();
}
async function savedComparisons(style,suggestedUuid) {
  const recent=readRecent();
  const excluded=hiddenRecordIds();
  const candidates=[...recent,...readSavedPlans().filter(x=>!recent.some(r=>r.uuid===x.uuid))].filter(x=>!excluded.has(x.uuid));
  if(suggestedUuid&&!excluded.has(suggestedUuid)&&!candidates.some(x=>x.uuid===suggestedUuid))candidates.push({uuid:suggestedUuid,title:'前回の実績'});
  const resolved=await Promise.all(candidates.map(async item=>{
    if(['actual','simulation'].includes(item.recordType)&&['SP','DP'].includes(item.style))return item;
    if(!supabaseClient)return null;
    try{
      const {data,error}=await supabaseClient.from('skill_data').select('data').eq('uuid',item.uuid).single();
      if(error||!data)return null;
      const record=validatedStoredRecord(data.data);
      return {...item,title:record._title||item.title,recordType:recordTypeOf(record),style:detectStyleFromData(record)};
    }catch(_){return null;}
  }));
  const hidden=hiddenRecordIds();
  const metadata=new Map(resolved.filter(item=>item&&!hidden.has(item.uuid)).map(item=>[item.uuid,item]));
  try{
    localStorage.setItem(storageKey('recent'),JSON.stringify(readRecent().map(item=>metadata.get(item.uuid)||item)));
    const plans=[...metadata.values()].filter(item=>item.recordType==='simulation');
    localStorage.setItem(storageKey('plans'),JSON.stringify([...plans,...readSavedPlans().filter(item=>!metadata.has(item.uuid))]));
  }catch(_){}
  return [...metadata.values()].filter(item=>item.style===style&&(item.recordType==='simulation'||item.uuid===suggestedUuid));
}
function selectImportComparison() {
  const value=document.getElementById('actual-import-plan').value;
  if(value==='manual'){
    document.getElementById('actual-import-options').open=true;
    document.getElementById('actual-import-parent').focus();
  }else document.getElementById('actual-import-parent').value=value;
  resetImportMapping();
}
function resetImportMapping() {
  pendingActualParent=null;
  document.getElementById('actual-import-mappings').innerHTML='';
  document.getElementById('actual-import-status').textContent='';
  const button=document.getElementById('actual-import-next');
  button.textContent='取り込む';button.onclick=prepareActualImport;
}
function onImportParentInput() {
  document.getElementById('actual-import-plan').value='manual';
  resetImportMapping();
}
function updateWorkflow() {
  const state=document.getElementById('record-state');
  if(!state)return;
  const hasData=CATS.some(c=>skillData[c].length)||simNewEntries.length;
  state.textContent=simDirty?'未保存':currentRecordType==='actual'?'実績':'保存済み';
  document.getElementById('workflow-bar').hidden=!hasData;
  document.getElementById('saved-actions').hidden=!currentUUID||simDirty;
  updateSaveBtnLabel();updateActionButtons();
}
let savedComparisonBase=null;
let planActualBaseline=null;
function actualBaselineForPlan(plan) {
  if(plan._actualBaseline)return plan._actualBaseline;
  const start=parentChain.findIndex(p=>p.data===plan||p.uuid===plan._parentUuid);
  return (start<0?[]:parentChain.slice(start)).find(p=>recordTypeOf(p.data)==='actual')?.data||plan._comparisonBase||null;
}
function plannedEntriesFor(plan,cat) {
  if(recordTypeOf(plan)!=='simulation')return [];
  const baseline=actualBaselineForPlan(plan),entries=plan[cat]||[];
  if(!baseline)return entries.filter(e=>e._sim==='new'||e._sim==='mod');
  const before=new Map((baseline[cat]||[]).map(e=>[entryKey(e),e]));
  return entries.flatMap(e=>{
    const original=before.get(entryKey(e));
    if(!original)return [{...e,_sim:'new'}];
    return original.rankIdx!==e.rankIdx||original.fs!==e.fs?[{...e,_sim:'mod'}]:[];
  });
}
function comparisonFromHistory() {
  const parent=parentChain[0]?.data;
  if(!parent)return null;
  if(currentRecordType==='simulation'||recordTypeOf(parent)==='actual')return parent;
  return actualBaselineForPlan(parent);
}
function comparisonContext() {
  const baseline=hasSimActive()?skillData:savedComparisonBase||comparisonFromHistory();
  return {before:baseline||skillData,after:buildSimData(),available:!!baseline};
}
function comparisonSnapshot(data) {
  return data?Object.fromEntries(CATS.map(cat=>[cat,data[cat]])):null;
}
function scoreVersionKey(data) {
  return JSON.stringify(CATS.map(cat=>(data[cat]||[]).map(e=>({
    id:entryKey(e),name:e.name,diff:e.diff,style:e.style||'',level:e.level,rankIdx:e.rankIdx,fs:e.fs,
  })).sort((a,b)=>a.id.localeCompare(b.id))));
}
function visibleVersions() {
  if(!CATS.some(cat=>skillData[cat].length)&&!simNewEntries.length)return [];
  const versions=[];
  const append=version=>{
    const key=scoreVersionKey(version.data),last=versions[versions.length-1];
    if(last&&last.key===key){last.current ||= version.current;return;}
    versions.push({...version,key});
  };
  [...parentChain].reverse().forEach(p=>append({...p,current:false,draft:false}));
  append({uuid:currentUUID,data:{...skillData,_title:simTitle,_comment:simComment},current:!hasSimActive(),draft:false});
  if(hasSimActive())append({uuid:null,data:{...buildSimData(),_title:simTitle},current:true,draft:true});
  return versions;
}
function legendHtml() {
  const items=showSimColors?[['new','新規'],['mod','変更']]:[];
  if(showSimOut)items.push(['out','圏外・除外']);
  if(document.querySelector('tr.plan-achieved,tr.plan-partial,tr.plan-unmet'))items.push(['achieved','達成'],['partial','進行中'],['unmet','未達']);
  if(document.querySelector('tr.actual-change'))items.push(['actual','実績差分']);
  return items.map(([kind,label])=>`<span class="legend-item"><i class="legend-swatch legend-${kind}" aria-hidden="true"></i>${label}</span>`).join('');
}
function renderComparisonExtras() {
  const {before,after}=comparisonContext();
  const base=grandTotal(before),total=grandTotal(after),delta=total-base;
  const floating=document.getElementById('mobile-total');
  floating.hidden=CATS.every(c=>after[c].length===0);
  document.getElementById('mobile-total-before').textContent=base.toLocaleString();
  document.getElementById('mobile-total-after').textContent=total.toLocaleString();
  const change=document.getElementById('mobile-total-delta');
  change.textContent=dStr(delta);change.className=dCls(delta);
  const legend=document.getElementById('score-legend');
  legend.innerHTML=legendHtml();legend.hidden=floating.hidden||!legend.innerHTML;
}
function validateEntry(entry, candidate=false) {
  if(!entry || typeof entry!=='object' || Array.isArray(entry)) throw new Error('曲データの形式が不正です');
  const diffs=['BEGINNER','BASIC','DIFFICULT','EXPERT','CHALLENGE'];
  if(typeof entry.name!=='string'||!entry.name.trim()||entry.name.length>200)throw new Error('曲名が不正です');
  if(!diffs.includes(entry.diff)&&!/^([bBDEC])(SP|DP)$/.test(entry.diff))throw new Error('難易度が不正です');
  if(entry.style!=null&&!['SP','DP'].includes(entry.style))throw new Error('SP / DP が不正です');
  if(!Number.isInteger(entry.level)||entry.level<1||entry.level>19||!Number.isInteger(entry.rankIdx)||entry.rankIdx<0||entry.rankIdx>10)throw new Error('レベル・ランクが不正です');
  const fs=entry.fs??FLARE_TABLE[entry.level][entry.rankIdx];
  if(!Number.isFinite(fs)||fs<0||fs>2000)throw new Error('スキル値が不正です');
  const id=entry.id??`${entry.name}::${entry.diff}`;
  if(typeof id!=='string'||!id||id.length>400||Object.hasOwn(Object.prototype,id))throw new Error('曲IDが不正です');
  const value={id,name:entry.name,diff:entry.diff,level:entry.level,rankIdx:entry.rankIdx,fs,date:typeof entry.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(entry.date)?entry.date:'0000-00-00'};
  if(entry.style)value.style=entry.style;
  if(entry.note!=null){if(typeof entry.note!=='string')throw new Error('メモが不正です');value.note=entry.note.slice(0,140);}
  if(['new','mod'].includes(entry._sim))value._sim=entry._sim;
  if(candidate){
    if(!CATS.includes(entry.cat)||!['SOON','MID','LONG'].includes(entry.tier))throw new Error('候補曲の形式が不正です');
    value.cat=entry.cat;value.tier=entry.tier;
  }
  return value;
}
function validateSkillData(input) {
  if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('データの形式が不正です');
  const result={};
  for(const cat of CATS){
    const entries=input[cat]??[];
    if(!Array.isArray(entries)||entries.length>500)throw new Error('曲数または形式が不正です');
    result[cat]=entries.map(e=>validateEntry(e));
    if(new Set(result[cat].map(e=>e.id)).size!==result[cat].length)throw new Error('曲IDが重複しています');
  }
  return result;
}
function validatedBackup(input) {
  if(!input||![1,2].includes(input.version??1)||!input.skillData)throw new Error('バックアップ形式が不正です');
  const skillData=validateSkillData(input.skillData);
  const candidates=input.candidateEntries??[];
  if(!Array.isArray(candidates)||candidates.length>90)throw new Error('候補曲の形式が不正です');
  const candidateEntries=candidates.map(e=>validateEntry(e,true));
  if(new Set(candidateEntries.map(e=>e.id)).size!==candidateEntries.length)throw new Error('候補曲IDが重複しています');
  if(CATS.some(c=>candidateEntries.filter(e=>e.cat===c).length>30))throw new Error('候補曲は各カテゴリ30曲までです');
  const simNewEntries=(input.simNewEntries??[]);
  if(!Array.isArray(simNewEntries)||simNewEntries.length>500)throw new Error('追加曲の形式が不正です');
  const newEntries=simNewEntries.map(e=>{
    if(!CATS.includes(e.cat))throw new Error('カテゴリが不正です');
    return {...validateEntry(e),cat:e.cat};
  });
  const allIds=CATS.flatMap(c=>skillData[c].map(e=>e.id)).concat(newEntries.map(e=>e.id),candidateEntries.map(e=>e.id));
  if(new Set(allIds).size!==allIds.length)throw new Error('曲IDが重複しています');
  const updates=input.simUpdateEntries??[],deletions=input.simDeleteEntries??[];
  for(const list of [updates,deletions]){
    if(!Array.isArray(list)||list.length>1500)throw new Error('変更データが不正です');
    for(const item of list){
      if(!item||typeof item.id!=='string'||!CATS.includes(item.cat)||typeof item.entryId!=='string'||!skillData[item.cat].some(e=>e.id===item.entryId))throw new Error('変更先の曲が見つかりません');
    }
  }
  if(updates.some(x=>!Number.isInteger(x.newRankIdx)||x.newRankIdx<0||x.newRankIdx>10))throw new Error('変更ランクが不正です');
  const noteEdits=input.noteEdits??{};
  if(typeof noteEdits!=='object'||!noteEdits||Array.isArray(noteEdits)||Object.values(noteEdits).some(v=>typeof v!=='string'||v.length>140))throw new Error('メモが不正です');
  const target=input.targetSkill??null;
  if(target!==null&&(!Number.isInteger(target)||target<0||target>94000))throw new Error('目標値が不正です');
  const mappings=input.parentMappings??{};
  if(!mappings||typeof mappings!=='object'||Array.isArray(mappings)||Object.values(mappings).some(v=>typeof v!=='string'))throw new Error('曲の対応付けが不正です');
  const comparisonBase=input.comparisonBase==null?null:validateSkillData(input.comparisonBase);
  const actualBaseline=input.actualBaseline==null?null:validateSkillData(input.actualBaseline);
  return {skillData,candidateEntries,comparisonBase,actualBaseline,simNewEntries:newEntries,simUpdateEntries:updates.map(x=>({id:x.id,cat:x.cat,entryId:x.entryId,newRankIdx:x.newRankIdx})),simDeleteEntries:deletions.map(x=>({id:x.id,cat:x.cat,entryId:x.entryId})),noteEdits:{...noteEdits},targetSkill:target,comment:typeof input.comment==='string'?input.comment.slice(0,140):'',title:typeof input.title==='string'?input.title.slice(0,30):'',recordType:input.recordType==='actual'?'actual':'simulation',parentMappings:{...mappings},uuid:parseSharedUuid(input.uuid||'')||null,parentUuid:parseSharedUuid(input.parentUuid||'')||null};
}
function backupData() {
  return {
    version:2,exported_at:new Date().toISOString(),uuid:currentUUID,
    recordType:currentRecordType,parentMappings,title:simTitle,
    skillData,candidateEntries,noteEdits,simNewEntries,simUpdateEntries,simDeleteEntries,
    targetSkill,comment:simComment,parentUuid:parentChain[0]?.uuid||null,
    comparisonBase:comparisonSnapshot(savedComparisonBase||comparisonFromHistory()),
    actualBaseline:comparisonSnapshot(planActualBaseline),
  };
}
let cleanEditorSnapshot=null,cleanParentSnapshot=[],cleanSnapshotDirty=false;
function checkpointEditor() {
  cleanEditorSnapshot=JSON.parse(JSON.stringify(backupData()));
  cleanParentSnapshot=JSON.parse(JSON.stringify(parentChain));
  cleanSnapshotDirty=simDirty;
}
function resetToCheckpoint() {
  if(!cleanEditorSnapshot)return;
  restoreBackup(cleanEditorSnapshot);
  parentChain=JSON.parse(JSON.stringify(cleanParentSnapshot));
  simDirty=cleanSnapshotDirty;
  render();
}
function validatedStoredRecord(input) {
  const d=validatedBackup({version:2,skillData:input,candidateEntries:input._candidates,targetSkill:input._targetSkill,comment:input._comment,title:input._title,recordType:input._recordType,parentMappings:input._parentMappings,parentUuid:input._parentUuid,comparisonBase:input._comparisonBase,actualBaseline:input._actualBaseline});
  return {...d.skillData,_candidates:d.candidateEntries,_targetSkill:d.targetSkill,_comment:d.comment,_title:d.title,_recordType:d.recordType,_parentMappings:d.parentMappings,_parentUuid:d.parentUuid,_comparisonBase:d.comparisonBase,_actualBaseline:d.actualBaseline};
}
function restoreBackup(input) {
  const d=validatedBackup(input); // Validate everything before changing any state.
  skillData=d.skillData;candidateEntries=d.candidateEntries;noteEdits=d.noteEdits;
  savedComparisonBase=d.comparisonBase;
  simNewEntries=d.simNewEntries;simUpdateEntries=d.simUpdateEntries;simDeleteEntries=d.simDeleteEntries;
  targetSkill=d.targetSkill;simComment=d.comment;simTitle=d.title;currentRecordType=d.recordType;
  planActualBaseline=currentRecordType==='actual'?skillData:d.actualBaseline;
  parentMappings=d.parentMappings;currentUUID=d.uuid;parentChain=[];
  currentNoteId=null;editingCandId=null;editingNewId=null;bulkMode=false;bulkSelectedEntries.clear();
  sessionStyle=detectStyleFromData(skillData)||detectStyleFromData({CLASSIC:simNewEntries,WHITE:[],GOLD:[]})||'SP';
  sessionStyleLocked=CATS.some(c=>skillData[c].length>0);
  document.getElementById('target-val').value=targetSkill??'';
  document.getElementById('sim-comment-area').value=simComment;
  onCommentInput(document.getElementById('sim-comment-area'));
  document.getElementById('note-section').style.display='none';
  document.getElementById('cand-note-section').style.display='none';
  document.getElementById('note-section').open=false;
  document.getElementById('cand-note-section').open=false;
  document.getElementById('btn-add-cand').textContent='+ 候補に追加';
  document.getElementById('btn-add-cand').classList.remove('editing');
  document.getElementById('btn-add-entry').textContent='+ 追加';
  document.getElementById('btn-add-entry').classList.remove('editing');
  history.replaceState(null,'',location.pathname+(currentUUID?'?id='+encodeURIComponent(currentUUID):''));
  updateIdentityDisplay(currentUUID||'');
  renderStyleUI();switchMode(CATS.some(c=>skillData[c].length)?'update':'new');
  markDirty();render();
  return d;
}
const dialogReturnFocus=new Map();
function openDialog(id) {
  const modal=document.getElementById(id);
  dialogReturnFocus.set(id,document.activeElement);
  modal.classList.add('on');
  modal.querySelector('input,button,textarea,select')?.focus();
}
function closeDialog(id) {
  document.getElementById(id).classList.remove('on');
  dialogReturnFocus.get(id)?.focus();
}
function setupEditorUI() {
  renderRecent();updateWorkflow();
  document.getElementById('preview-banner').hidden=!isPreview();
  for(const id of ['help-modal','ttl-modal','actual-import-modal','uuid-modal','saved-plans-modal']){
    const modal=document.getElementById(id),title=modal.querySelector('h2');
    modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');
    if(title){title.id=id+'-title';modal.setAttribute('aria-labelledby',title.id);}
  }
  document.addEventListener('pointerdown',event=>{
    document.querySelectorAll('.more-menu[open]').forEach(menu=>{if(!menu.contains(event.target))menu.open=false;});
  },true);
  document.addEventListener('click',event=>{
    document.querySelectorAll('.more-menu[open]').forEach(menu=>{
      if(!menu.contains(event.target)||event.target.closest('.more-items button'))menu.open=false;
    });
  });
  document.addEventListener('keydown',event=>{
    const dialogs=[...document.querySelectorAll('[role="dialog"].on')];
    const modal=dialogs.find(dialog=>dialog.id==='saved-plans-modal')||dialogs.pop();
    if(!modal&&event.key==='Escape'){
      const menu=document.querySelector('.more-menu[open]');
      if(menu){event.preventDefault();menu.open=false;menu.querySelector('summary').focus();return;}
    }
    if(modal){
      if(event.key==='Escape'){event.preventDefault();closeDialog(modal.id);return;}
      if(event.key==='Tab'){
        const items=[...modal.querySelectorAll('button,input,select,textarea,a[href],summary')].filter(x=>!x.disabled&&x.getClientRects().length);
        const first=items[0],last=items[items.length-1];
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
      }
    }else if((event.key==='Enter'||event.key===' ')&&event.target.matches('tr[tabindex]')){
      event.preventDefault();event.target.click();
    }
  });
}
