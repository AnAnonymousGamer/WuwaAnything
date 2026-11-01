'use strict';
const $ = (s) => document.querySelector(s);
const STORAGE = {id:'wuwa.session_id', pending:'wuwa.pending.v1', cache:'wuwa.cache.v1'};
const REWARD_ICON = '/static/assets/rewards/astrite.png';
let catalog, raw, entries=[], peers={}, units=[], groups={}, completed={}, remote={}, pending={}, session=null;
let category='1', series='1001', stable={}, limit=80, saving=false, preview=false, importState=null, revision=0, ready=false;
const expandedCategories=new Set([category]);
let saveTimer, toastTimer, eventRefreshTimer, eventSource;
let accessLost=false;
let eventRefreshQueued=false;
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const reward = a => [0,5,10,20][Number(a.level)] || 0;
const normal = text => String(text ?? '').toLocaleLowerCase().replace(/\s/g,'');
function read(key, fallback=null) { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } }
function write(key, value) { try { localStorage.setItem(key,value); return true; } catch { return false; } }
function clearProgress() {
  stopEvents();accessLost=true;ready=false;session=null;completed={};remote={};pending={};stable={};importState=null;preview=false;
  clearTimeout(saveTimer);
  for(const key of [STORAGE.cache,STORAGE.pending]) {try {localStorage.removeItem(key);} catch {}}
}
function stopEvents() {
  if(eventSource) { eventSource.close(); eventSource=null; }
  clearTimeout(eventRefreshTimer);eventRefreshTimer=null;eventRefreshQueued=false;
}
function scheduleEventRefresh() {
  eventRefreshQueued=true;
  if(!ready||saving||preview||eventRefreshTimer)return;
  eventRefreshTimer=setTimeout(()=>{
    eventRefreshTimer=null;
    if(!eventRefreshQueued||!ready||saving||preview)return;
    eventRefreshQueued=false;synchronize(true);
  },100);
}
function startEvents() {
  stopEvents();
  if(!session||accessLost||!window.EventSource)return;
  eventSource=new EventSource('/trophy/api/events');
  eventSource.addEventListener('open',scheduleEventRefresh);
  eventSource.addEventListener('update',event=>{
    try { if(JSON.parse(event.data).resource==='trophies')scheduleEventRefresh(); }
    catch {}
  });
  eventSource.addEventListener('access-revoked',()=>{clearProgress();location.replace('/session-access-key');});
}
function accessError() {
  const error=new Error('需要登记访问密钥');error.code='access_denied';return error;
}
async function ensureCatalog(data) {
  if(catalog && catalog.version===data.data_version && catalog.revision===data.data_revision) return;
  catalog=await CatalogCache.load('trophy',data.data_version,data.data_revision,()=>request('catalog'),
    value=>Object.keys(value.languages.zh.trophy).length>0);
  buildData();
  completed=apply({},completed);
  if(entries.length) for(const id of Object.keys(pending)) if(!raw.trophy[id]) delete pending[id];
}
function restoreProgress(identity) {
  completed={};pending={};let cacheMatches=false;
  try {
    const cache=JSON.parse(read(STORAGE.cache,'{}'));
    if(cache.session?.session_id===identity.session_id && cache.session.uid===identity.uid) {
      completed=apply({},cache.completed || {});cacheMatches=true;
    }
  } catch {}
  try {
    const saved=JSON.parse(read(STORAGE.pending,'{}'));
    for(const [id,item] of Object.entries(saved)) if(cacheMatches && (!entries.length || raw.trophy[id]) && typeof item.value==='boolean') pending[id]={value:item.value,revision:++revision};
  } catch {}
}
function persist() {
  if (preview || !session || accessLost) return;
  const ok = write(STORAGE.pending,JSON.stringify(pending));
  write(STORAGE.cache,JSON.stringify({completed, session}));
  if (!ok) status('浏览器存储不可用，请保持网络连接并导出备份。',true);
}
function status(message,error=false) { $('#sync-status').textContent=message; $('#sync-status').dataset.error=String(error); }
function toast(message) { $('#toast').textContent=message; $('#toast').hidden=false; clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('#toast').hidden=true,4000); }
function description(value) {
  // Never insert upstream HTML. Only the game's emphasis/newline markup is rendered.
  return escapeHTML(value).replace(/&lt;color=[^&]*&gt;/g,'<strong>').replace(/&lt;\/color&gt;/g,'</strong>')
    .replace(/&lt;(?:\/?(?:size|unbreak|ano|SapTag)[^&]*|a href=[^&]*|\/a)&gt;/g,'').replaceAll('{SPACE}',' ');
}
function apply(state, changes) {
  const next={...state};
  for (const [id,value] of Object.entries(changes)) {
    if(value) { for(const other of peers[id] || []) delete next[other]; next[id]=true; }
    else delete next[id];
  }
  return next;
}
function buildData() {
  raw=catalog.languages.zh;
  peers={}; groups={}; units=[];
  for(const group of raw.group || []) for(const id of group) peers[String(id)]=group.map(String);
  entries=Object.entries(raw.trophy).map(([id,a])=>({...a,id,series:String(a.group),reward:reward(a),search:normal(`${id} ${a.name} ${a.desc}`)})).sort((a,b)=>Number(a.id)-Number(b.id));
  for(const [cid,c] of Object.entries(raw.category)) for(const [gid,g] of Object.entries(c.group)) groups[gid]={...g,id:gid,category:cid};
  const visited=new Set();
  for(const a of entries) {
    if(visited.has(a.id)) continue;
    const ids=(peers[a.id] || [a.id]).filter(id=>raw.trophy[id] && String(raw.trophy[id].group)===a.series);
    ids.forEach(id=>visited.add(id));
    units.push({ids,series:a.series,category:groups[a.series].category,reward:Math.max(...ids.map(id=>reward(raw.trophy[id])))});
  }
  if(!groups[series]) {series=Object.keys(groups)[0] || '';category=groups[series]?.category || '';if(category)expandedCategories.add(category);}
  document.querySelectorAll('.reward-icon').forEach(img=>img.src=REWARD_ICON);
}
function stats(selected) {
  const result={done:0,total:selected.length,rewardDone:0,rewardTotal:0};
  for(const unit of selected) {const done=unit.ids.some(id=>completed[id]);result.done+=Number(done);result.rewardTotal+=unit.reward;if(done) result.rewardDone+=unit.reward;}
  return result;
}
const star = () => `<img src="${REWARD_ICON}" alt="星声" loading="lazy">`;
function navSummary(items) {
  const s=stats(items);
  return `<span class="ui-trophy-series__summary"><span>${s.done} / ${s.total}</span><span class="ui-trophy-series__reward">${star()} ${s.rewardDone} / ${s.rewardTotal}</span></span>`;
}
function seriesButton(id,group) {
  const selected=series===id;
  return `<button type="button" class="ui-trophy-nav-item" data-series="${id}" data-selected="${selected}" aria-pressed="${selected}"><span class="ui-trophy-series__layout"><img src="${escapeHTML(group.icon || "")}" alt="" loading="lazy"><span class="ui-trophy-series__body"><span class="ui-trophy-series__name">${escapeHTML(group.name || '未命名成就系列')}</span>${navSummary(units.filter(a=>a.series===id))}</span></span></button>`;
}
function categoryFolder(id,group) {
  const expanded=expandedCategories.has(id),listId=`category-series-${id}`;
  return `<section class="category-block"><button type="button" class="category-button" data-category="${id}" data-selected="${category===id}" aria-expanded="${expanded}" aria-controls="${listId}"><img class="category-icon" src="${escapeHTML(group.icon || "")}" alt="" loading="lazy"><span class="ui-trophy-series__body"><span class="category-name">${escapeHTML(group.name || '未命名成就分类')}</span>${navSummary(units.filter(a=>a.category===id))}</span><svg class="category-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button><div class="series-list" id="${listId}"${expanded?'':' hidden'}>${Object.entries(group.group).sort((a,b)=>a[1].sort-b[1].sort || Number(a[0])-Number(b[0])).map(([gid,g])=>seriesButton(gid,g)).join('')}</div></section>`;
}
function renderStats() {
  const focused=document.activeElement?.closest('#categories button');
  const focusSelector=focused?.dataset.category?`[data-category="${focused.dataset.category}"]`:focused?.dataset.series?`[data-series="${focused.dataset.series}"]`:null;
  const s=stats(units);$('#progress-total').textContent=`${s.done} / ${s.total}`;$('#reward-total').textContent=`${s.rewardDone} / ${s.rewardTotal}`;
  $('#categories').innerHTML=Object.entries(raw.category).map(([cid,c])=>categoryFolder(cid,c)).join('');
  if(focusSelector) $('#categories').querySelector(focusSelector)?.focus({preventScroll:true});
}
function renderList() {
  const active=document.activeElement?.dataset?.trophy;
  const q=normal($('#search').value);
  let matches=entries.filter(a=>q?a.search.includes(q):a.series===series);
  const total=matches.length;
  if($('#hide-completed').checked) matches=matches.filter(a=>!completed[a.id]);
  if($('#incomplete-first').checked) matches.sort((a,b)=>Number(!!stable[a.id])-Number(!!stable[b.id]) || Number(a.id)-Number(b.id));
  $('#result-count').textContent=`${matches.length} / ${total}`;
  $('#selected-series').textContent=q?'全部成就中的搜索结果':groups[series]?.name || '成就';
  $('#trophies').innerHTML=matches.length?matches.slice(0,limit).map(a=>{
    const done=!!completed[a.id], other=(peers[a.id]||[]).find(id=>id!==a.id&&completed[id]);
    const otherName=other?raw.trophy[other]?.name:'';
    return `<button class="ui-trophy-row" data-trophy="${a.id}" data-complete="${done}" data-blocked="${!!other}" aria-pressed="${done}"><span class="ui-trophy-item__layout"><span class="ui-trophy-item__body"><span class="ui-trophy-item__name">${escapeHTML(a.name || '未命名成就')}</span><span class="ui-trophy-item__description">${description(a.desc)}</span>${peers[a.id]||a.hidden?`<span class="ui-trophy-item__metadata">${peers[a.id]?`<span class="exclusive">互斥${other?` · 已选「${escapeHTML(otherName)}」`:''}</span>`:''}${a.hidden?'<span>隐藏成就</span>':''}</span>`:''}</span><span class="ui-trophy-item__aside"><span class="ui-trophy-item__reward">${star()} ${a.reward}</span><span class="ui-trophy-item__status" data-complete="${done}">${done?'✓ 已完成':other?'点击切换':'未完成'}</span></span></span></button>`;
  }).join(''):entries.length?'<p class="empty-state">没有可显示的成就。<br>试试其他关键词或取消筛选。</p>':'';
  $('#trophies').setAttribute('aria-busy','false');
  $('#show-more').hidden=matches.length<=limit;
  if(active) document.querySelector(`[data-trophy="${active}"]`)?.focus({preventScroll:true});
}
function render() { if(!raw) return;renderStats();renderList(); }
function savedStatus() {
  if(Object.keys(pending).length) status('等待保存…');
  else if(session) status(`已同步 · UID ${session.uid}`);
}
function identityView() {
  $('#session-id').value=session?.session_id || '';
  $('#bound-uid').textContent=session?.uid || '—';
  $('#saved-at').textContent=session?.updated_at?new Date(session.updated_at).toLocaleString('zh-CN'):'—';
}
async function request(path, options={}) {
  if(accessLost) throw accessError();
  const headers={'Content-Type':'application/json',...options.headers};
  if(catalog) {headers['X-Data-Version']=catalog.version;headers['X-Data-Revision']=catalog.revision;}
  const sid=session?.session_id || read(STORAGE.id);
  if(path!=='session' && sid && /^[A-Za-z0-9]{40}$/.test(sid)) headers['X-Session-ID']=sid;
  const response=await fetch(`/trophy/api/${path}`,{...options,headers,credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(12000)});
  if(response.redirected && new URL(response.url).pathname==='/session-access-key') {
    clearProgress();
    location.replace('/session-access-key');
    throw accessError();
  }
  const data=await response.json();
  if(accessLost) throw accessError();
  if(!response.ok) {const error=new Error(data.error || `请求失败 (${response.status})`);error.code=data.code;throw error;}
  return data;
}
function acceptSession(data) {
  if(accessLost) return;
  session=data;remote=data.completed;
  write(STORAGE.id,data.session_id);
  if(!preview) completed=apply(remote,Object.fromEntries(Object.entries(pending).map(([id,p])=>[id,p.value])));
  identityView();persist();
}
async function synchronize(force=false) {
  if(saving || !ready) return;
  if(!force && !entries.length) return;
  if(!force && (preview || !Object.keys(pending).length)) return;
  saving=true;
  try {
    let data;
    if(entries.length && Object.keys(pending).length && !preview) {
      status('正在保存…');
      const batch={...pending};
      const changes=Object.fromEntries(Object.entries(batch).map(([id,p])=>[id,p.value]));
      data=await request('progress',{method:'POST',body:JSON.stringify({changes})});
      for(const [id,item] of Object.entries(batch)) if(pending[id]?.revision===item.revision) delete pending[id];
    } else data=await request('session');
    await ensureCatalog(data);acceptSession(data);
    if(!preview) savedStatus();
    render();
  } catch(error) {
    if(accessLost) return;
    if(error.code==='catalog_changed') {
      try {const data=await request('session');await ensureCatalog(data);acceptSession(data);render();savedStatus();}
      catch(refreshError) {if(!accessLost) status(`资料更新失败：${refreshError.message} · 稍后自动重试`,true);}
    }
    else status(`未同步：${error.message} · 修改已保留，将自动重试`,true);
  }
  finally {
    saving=false;persist();
    if(entries.length&&Object.keys(pending).length&&!preview) {clearTimeout(saveTimer);saveTimer=setTimeout(synchronize,2500);}
    if(eventRefreshQueued&&!preview) scheduleEventRefresh();
  }
}
function change(changes) {
  if(!ready) return;
  completed=apply(completed,changes);
  if(!preview) {
    for(const [id,value] of Object.entries(changes)) {
      if(value) for(const other of peers[id] || []) if(other!==id) pending[other]={value:false,revision:++revision};
      pending[id]={value,revision:++revision};
    }
    persist();status('等待保存…');clearTimeout(saveTimer);saveTimer=setTimeout(synchronize,180);
  }
  render();
}
function decodeImport(input) {
  const value=input?.completed;
  if(!value||typeof value!=='object'||Array.isArray(value)) throw new Error('进度必须是成就 ID 到布尔值的对象。');
  const selected={};let unknown=0,conflicts=0;
  for(const [id,done] of Object.entries(value)) {
    if(!/^\d+$/.test(id)||typeof done!=='boolean') throw new Error('进度格式错误：只接受成就 ID 和 true / false。');
    if(!raw.trophy[id]) {unknown++;continue;}
    if(!done) continue;
    for(const other of peers[id] || []) if(selected[other]) {delete selected[other];conflicts++;}
    selected[id]=true;
  }
  return {selected,unknown,conflicts};
}
function stageImport(input) {
  const result=decodeImport(input);importState=result.selected;
  $('#import-summary').textContent=`读到 ${Object.keys(result.selected).length} 项完成记录。${result.conflicts?`已处理 ${result.conflicts} 处互斥冲突，保留 ID 较大的选项。`:''}${result.unknown?`有 ${result.unknown} 个未知 ID 将跳过。`:''}`;
  $('#import-dialog').showModal();
}
function commitImport(replace) {
  const changes={};
  if(replace) for(const a of entries) changes[a.id]=false;
  for(const [id,value] of Object.entries(importState)) changes[id]=value;
  if(preview) {preview=false;history.replaceState(null,'',location.pathname);$('#preview-banner').hidden=true;completed=apply(remote,Object.fromEntries(Object.entries(pending).map(([id,p])=>[id,p.value])));}
  change(changes);stable={...completed};render();$('#import-dialog').close();toast('进度已导入');
}
async function copy(value,field) {
  try {await navigator.clipboard.writeText(value);toast('已复制');}
  catch {field.focus();field.select();toast('请手动复制选中的内容');}
}
function exportFile() {
  const blob=new Blob([JSON.stringify({schema_version:1,game:'ww',completed,exported_at:new Date().toISOString()},null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='wuwa-trophies.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function encodeShare() {
  return btoa(JSON.stringify({game:'ww',completed})).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
function readShare() {
  if(!location.hash.startsWith('#progress=')) return;
  try {
    const encoded=location.hash.slice(10);
    if(encoded.length>120000) throw new Error('分享数据过大');
    const parsed=JSON.parse(atob(encoded.replaceAll('-','+').replaceAll('_','/')));
    if(parsed.game!=='ww') throw new Error('分享内容不属于鸣潮');
    completed=decodeImport(parsed).selected;preview=true;$('#preview-banner').hidden=false;stable={...completed};
  } catch(error) {toast(`无法读取分享进度：${error.message}`);}
}
async function init() {
  try {
    const result={data:await request('session')};
    await ensureCatalog(result.data);if(accessLost) return;restoreProgress(result.data);
    acceptSession(result.data);ready=true;stable={...completed};readShare();render();startEvents();
    savedStatus();
    if(Object.keys(pending).length&&!preview) synchronize();
  } catch(error) {
    if(accessLost) return;
    status(`加载失败：${error.message}，请刷新重试。`,true);$('#trophies').innerHTML='<p class="empty-state">无法连接服务，请检查网络后刷新。</p>';
  }
}
$('#categories').addEventListener('click',event=>{
  const c=event.target.closest('[data-category]'),g=event.target.closest('[data-series]');
  if(c) {
    const id=c.dataset.category;
    if(expandedCategories.has(id)) expandedCategories.delete(id);else expandedCategories.add(id);
    renderStats();return;
  }
  if(g) {
    series=g.dataset.series;category=groups[series].category;
    $('#navigator').dataset.expanded='false';$('#nav-toggle').setAttribute('aria-expanded','false');
    $('#search').value='';limit=80;stable={...completed};render();
  }
});
$('#trophies').addEventListener('click',event=>{const row=event.target.closest('[data-trophy]');if(row) change({[row.dataset.trophy]:!completed[row.dataset.trophy]});});
for(const selector of ['#search','#incomplete-first','#hide-completed']) $(selector).addEventListener('input',()=>{limit=80;stable={...completed};renderList();});
$('#show-more').addEventListener('click',()=>{limit+=80;renderList();});
$('#nav-toggle').addEventListener('click',()=>{const expanded=$('#navigator').dataset.expanded!=='true';$('#navigator').dataset.expanded=String(expanded);$('#nav-toggle').setAttribute('aria-expanded',String(expanded));});
document.querySelectorAll('.device-open').forEach(button=>button.addEventListener('click',()=>{identityView();$('#device-dialog').showModal();}));
document.querySelectorAll('.close-dialog').forEach(button=>button.addEventListener('click',()=>button.closest('dialog').close()));
$('#copy-id').addEventListener('click',()=>copy($('#session-id').value,$('#session-id')));
$('#refresh-sync').addEventListener('click',async()=>{await synchronize(true);toast($('#sync-status').textContent);});
$('#export').addEventListener('click',()=>{if(ready)exportFile();});
$('#import').addEventListener('click',()=>{if(ready)$('#import-file').click();});
$('#import-file').addEventListener('change',async event=>{try {const file=event.target.files[0];if(!file)return;if(file.size>1000000)throw new Error('文件超过 1 MB');stageImport(JSON.parse(await file.text()));}catch(error){toast(`导入失败：${error.message}`);}finally{event.target.value='';}});
$('#import-merge').addEventListener('click',()=>commitImport(false));$('#import-replace').addEventListener('click',()=>commitImport(true));
$('#share').addEventListener('click',()=>{if(!ready)return;$('#share-link').value=`${location.origin}/trophy#progress=${encodeShare()}`;$('#share-dialog').showModal();});
$('#copy-share').addEventListener('click',()=>copy($('#share-link').value,$('#share-link')));
$('#save-preview').addEventListener('click',()=>stageImport({completed}));
$('#exit-preview').addEventListener('click',()=>{preview=false;history.replaceState(null,'',location.pathname);$('#preview-banner').hidden=true;completed=apply(remote,Object.fromEntries(Object.entries(pending).map(([id,p])=>[id,p.value])));stable={...completed};persist();render();synchronize(true);});
window.addEventListener('online',()=>synchronize(true));
document.addEventListener('visibilitychange',()=>{if(!document.hidden)synchronize(true);});
window.addEventListener('storage',event=>{
  if(event.storageArea===localStorage && event.newValue===null && (event.key===null || event.key===STORAGE.cache || event.key===STORAGE.pending)) {
    clearProgress();location.replace('/session-access-key');
  }
});
window.addEventListener('beforeunload',event=>{if(Object.keys(pending).length&&!preview){persist();event.preventDefault();event.returnValue='';}});
init();
