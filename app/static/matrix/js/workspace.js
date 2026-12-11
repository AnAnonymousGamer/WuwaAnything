(() => {
  'use strict';
  const M=window.MatrixModel,S=window.MatrixStorage,$=s=>document.querySelector(s);
  const selects={
    period:new LocalSelect($('#period'),'挑战版本'),
    attribute:new LocalSelect($('#element-filter'),'属性筛选'),
    power_circuit:new LocalSelect($('#team-circuit'),'增幅回路'),
    editorElement:new LocalSelect($('#editor-element'),'编辑器属性筛选')
  };
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let data,period,plans={schema_version:1,periods:{}},round=1,bossesExpanded=false,editor=null,snapshot=null,saving=false,refreshing=false,eventSource,eventRefreshQueued=false;
  let rosterSelection=[];
  const teams=()=>plans.periods[period.version]||[];
  const byId=id=>data.resonators.find(c=>c.id===id);
  const roster=()=>snapshot?.roster||{};
  function createTeamId(){
    const bytes=crypto.getRandomValues(new Uint8Array(16));
    bytes[6]=(bytes[6]&0x0f)|0x40;
    bytes[8]=(bytes[8]&0x3f)|0x80;
    const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  }
  const analysis=()=>M.analyze(data,period,teams(),roster());
  const rosterEditor=new MatrixRosterEditor({catalog:()=>data,snapshot:()=>snapshot,save:saveRoster,portrait});
  function characterIcon(c){return c.vigor_group==='rover'?data.rover_icons[snapshot.rover_gender]:c.icon;}
  function portrait(c,lazy=false){
    const src=characterIcon(c);
    return src?`<img data-character-icon="${esc(c.id)}" src="${esc(src)}" alt=""${lazy?' loading="lazy"':''}>`:'';
  }
  document.addEventListener('error',event=>{
    if(event.target instanceof HTMLImageElement && event.target.hasAttribute('data-character-icon'))event.target.remove();
  },true);
  function renderRoverGender(){
    document.querySelectorAll('[data-rover-gender]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.roverGender===snapshot.rover_gender)));
    document.querySelectorAll('img[data-character-icon]').forEach(img=>{
      const c=byId(img.dataset.characterIcon);if(!c)return;
      const src=characterIcon(c);if(img.getAttribute('src')!==src)img.src=src;
    });
  }
  let toastTimer;
  let disabledControls=[];
  function toast(message){$('#matrix-toast').textContent=message;$('#matrix-toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#matrix-toast').hidden=true,4200);}
  function exportPlans(body){
    const blob=new Blob([body],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='鸣潮矩阵配队-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function saveError(message){$('#save-error').textContent=message;$('#save-error').hidden=false;}
  function setBusy(value){
    $('#team-form').inert=value;$('#roster-form').inert=value;$('#import-dialog').inert=value;
    if(value){
      disabledControls=[...document.querySelectorAll('#workspace button,#workspace input')].filter(el=>!el.disabled);
      disabledControls.forEach(el=>el.disabled=true);
    }else{
      disabledControls.forEach(el=>{if(el.isConnected)el.disabled=false;});disabledControls=[];
      if(period)renderPlan();
    }
  }
  function acceptPlans(value){
    const previous=period?JSON.stringify(teams()):null,previousRoster=snapshot?.roster_revision;
    plans=M.normalize(value.plans);snapshot=value;S.remember(value);rosterEditor.sync();
    $('#save-error').hidden=true;
    if(period){
      renderPlan();
      if(editor&&(previous!==JSON.stringify(teams())||previousRoster!==value.roster_revision)){
        renderEditor();$('#editor-error').textContent='配队已在其他页面或设备修改，请关闭后重新编辑。';$('#save-team').disabled=true;
      }
      renderRoverGender();
      if($('#import-dialog').open&&!$('#import-periods').hidden)renderImportPeriods();
    }
  }
  async function refreshPlans(){
    if(!data||!snapshot)return;
    if(saving||refreshing){eventRefreshQueued=true;return;}
    refreshing=true;setBusy(true);
    try{
      const value=await S.loadPlans();
      if(value.data_version!==data.version || value.data_revision!==data.revision){
        const next=await S.loadCatalog(value.data_version,value.data_revision);
        period=null;acceptPlans(value);renderData(next);
      }else acceptPlans(value);
    }
    catch(error){saveError(error.message);}
    finally{refreshing=false;setBusy(false);flushEventRefresh();}
  }
  function flushEventRefresh(){
    if(eventRefreshQueued&&!saving&&!refreshing){eventRefreshQueued=false;refreshPlans();}
  }
  async function persist(next){
    if(saving||refreshing||!snapshot)return false;
    const changes=Object.fromEntries(Object.entries(next.periods).filter(([pid,list])=>JSON.stringify(list)!==JSON.stringify(plans.periods[pid]||[])));
    if(!Object.keys(changes).length)return true;
    saving=true;setBusy(true);
    try{
      acceptPlans(await S.savePlans(changes,snapshot.revisions));return true;
    }catch(error){
      if(error.code==='plans_changed'){
        try{acceptPlans(await S.loadPlans());}catch{}
      }
      saveError(error.message);toast(error.message);return false;
    }finally{saving=false;setBusy(false);flushEventRefresh();}
  }
  async function saveRoster(changes,revision){
    if(saving||refreshing)throw new Error('正在同步，请稍后保存。');
    saving=true;setBusy(true);
    try{acceptPlans(await S.saveRoster(changes,revision));}
    catch(error){
      if(error.code==='roster_changed'){try{acceptPlans(await S.loadPlans());}catch{}}
      throw error;
    }finally{saving=false;setBusy(false);flushEventRefresh();}
  }
  async function saveRoverGender(gender){
    if(saving||refreshing||!snapshot||gender===snapshot.rover_gender)return;
    saving=true;setBusy(true);
    try{acceptPlans(await S.saveRoverGender(gender));}
    catch(error){saveError(error.message);toast(error.message);}
    finally{saving=false;setBusy(false);flushEventRefresh();}
  }
  function commit(list){return persist({...plans,periods:{...plans.periods,[period.version]:list}});}
  function memberArrows(id,index,count){
    const name=esc(byId(id)?.name||'共鸣者 '+id);
    return `<div class="member-order"><button type="button" data-move-member="${esc(id)}" data-direction="left" aria-label="${name}向左移" ${index===0?'disabled':''}>←</button><button type="button" data-move-member="${esc(id)}" data-direction="right" aria-label="${name}向右移" ${index===count-1?'disabled':''}>→</button></div>`;
  }
  function moveMember(members,id,direction){
    const index=members.indexOf(id),target=index+(direction==='left'?-1:1);
    if(index<0||target<0||target>=members.length)return null;
    const next=[...members];[next[index],next[target]]=[next[target],next[index]];
    return next;
  }
  function focusMember(container,id,direction){
    const buttons=[...container.querySelectorAll(`[data-move-member="${CSS.escape(id)}"]`)];
    (buttons.find(b=>b.dataset.direction===direction&&!b.disabled)||buttons.find(b=>!b.disabled))?.focus({preventScroll:true});
  }
  function vigor(c,usage={}){const cap=M.capacity(c,period),left=Math.max(0,cap-(usage[M.group(c)]||0));return `<span class="vigor" aria-label="剩余 ${left} / ${cap} 点体力">${'●'.repeat(left)}${'○'.repeat(cap-left)}<small>${left}/${cap}</small></span>`;}
  function buildBadges(c){const b=M.build(c,roster());return `<span class="build-badge">${M.buildLabel(c,roster())}</span><span class="level-badge" aria-label="${b.level}级">Lv.${b.level}</span>`;}
  function renderPeriod(){
    selects.period.value=period.version;
    $('#circuits').innerHTML=period.power_circuits.map(b=>`<article class="circuit-item"><h4><img src="${esc(b.icon)}" alt="">${esc(b.name)}</h4><p>${esc(b.description)}</p></article>`).join('');
    const available=new Set(M.resonators(data,period).map(c=>c.id));
    const entries=period.enhanced_resonators.filter(b=>available.has(b.resonator_id)).map(b=>({...b,character:byId(b.resonator_id)}));
    for(const id of Object.keys(period.vigor_bonus))entries.unshift({character:byId(id),description:M.vigorDescription(period)});
    $('#enhancements').innerHTML=entries.map(b=>`<article class="enhancement-item">${portrait(b.character,true)}<div><strong>${esc(b.character.name)}</strong><p>${esc(b.description)}</p></div></article>`).join('');
    renderBosses();renderPlan();renderRoverGender();
  }
  function renderBosses(){
    document.querySelectorAll('[data-round]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.round)===round)));
    const r=period.rounds[round-1];
    $('#period-caption').textContent=[period.cycle,'敌人 Lv.'+M.enemyLevel(period,round)].filter(Boolean).join(' · ');
    $('#bosses').innerHTML=r.waves.map((e,index)=>{
      const {resistances:tags,description:descriptions}=e;
      return `<details class="boss-card"${bossesExpanded?' open':''}><summary><span class="wave-number">WAVE ${String(index+1).padStart(2,'0')}</span><img class="boss-art" src="${esc(e.icon)}" alt=""><h3>${esc(e.name)}${e.count>1?' ×'+e.count:''}<span>⌄</span></h3><div class="resistances">${tags.length?tags.map(t=>`<span class="resistance"><img src="${esc(t.icon)}" alt="">${esc(t.name)}</span>`).join(''):'<span class="resistance">无抗性</span>'}</div></summary><div class="boss-details">${descriptions.length?`<ol>${descriptions.map(d=>`<li>${esc(d)}</li>`).join('')}</ol>`:''}</div></details>`;
    }).join('');
  }
  function renderPlan(){
    const list=teams(),a=analysis();
    $('#team-count').textContent=list.length;
    $('#teams').innerHTML=list.length?list.map((t,i)=>{
      const issues=a.conflicts[t.id],circuit=period.power_circuits.find(b=>b.id===t.power_circuit);
      return `<article class="team-card" data-team="${esc(t.id)}" data-conflict="${!!issues}"><div class="team-top"><h3><span class="team-number">${String(i+1).padStart(2,'0')}</span>${esc(t.name)}</h3></div><div class="team-members">${t.members.map((id,index)=>{const c=byId(id);return `<div class="team-member" data-member="${esc(id)}"><div class="member-info">${c?portrait(c):''}<span>${esc(c?.name||'共鸣者 '+id)}<small>${c?M.buildLabel(c,roster()):'资料缺失'}</small></span></div>${memberArrows(id,index,t.members.length)}</div>`;}).join('')}</div>${t.note?`<p class="team-note">${esc(t.note)}</p>`:''}${issues?`<p class="error-text">${esc(issues.join(' '))}</p>`:''}<div class="team-bottom"><span class="circuit-tag">◇ ${esc(circuit?.name||'回路待选择')}</span><div class="team-actions"><button class="text-button" data-action="up" ${i===0?'disabled':''} aria-label="队伍上移">↑</button><button class="text-button" data-action="down" ${i===list.length-1?'disabled':''} aria-label="队伍下移">↓</button><button class="text-button" data-action="edit">编辑</button><button class="text-button danger-text" data-action="delete">删除</button></div></div></article>`;
    }).join(''):`<div class="empty-teams"><div class="empty-symbol">◇</div><h3>为本期安排第一支队伍</h3><p>选择三名共鸣者与一个增幅回路，准备开始接力。</p><button class="secondary-button" data-new>＋ 新建队伍</button></div>`;
    $('#clear-plans').disabled=!list.length;
    renderRoster();
  }
  function renderRoster(){
    const all=M.resonators(data,period,roster()),usage=analysis().usage,q=$('#roster-search').value.trim().toLowerCase(),element=selects.attribute.value;
    const selectable=new Set(all.filter(c=>(usage[M.group(c)]||0)<M.capacity(c,period)).map(c=>c.id));
    rosterSelection=rosterSelection.filter(id=>selectable.has(id));
    const selectedGroups=new Set(rosterSelection.map(id=>M.group(byId(id))));
    $('#compose-team').disabled=saving||refreshing||rosterSelection.length!==3;
    const visible=all.filter(c=>(!q||c.name.toLowerCase().includes(q))&&(!element||String(c.attribute)===element)&&(!$('#remaining-only').checked||(usage[M.group(c)]||0)<M.capacity(c,period)));
    $('#roster').innerHTML=visible.map(c=>{
      const selected=rosterSelection.includes(c.id),spent=!selectable.has(c.id);
      const unavailable=saving||refreshing||(!selected&&(spent||rosterSelection.length>=3||selectedGroups.has(M.group(c))));
      return `<button type="button" class="resonator" data-character="${c.id}" data-bonus="${!!period.vigor_bonus[c.id]}" data-empty="${spent}" aria-label="选择 ${esc(c.name)}" aria-pressed="${selected}" aria-disabled="${unavailable}">${buildBadges(c)}${period.vigor_bonus[c.id]?'<span class="bonus-badge">+1</span>':''}${portrait(c,true)}<span class="resonator-name">${esc(c.name)}</span>${vigor(c,usage)}</button>`;
    }).join('')||'<div class="empty-filter">没有符合条件的共鸣者</div>';
  }
  function editorTeam(){return {id:editor.id,name:$('#team-name').value.trim()||'队伍 '+(teams().length+1),members:[...editor.members],power_circuit:selects.power_circuit.value,note:$('#team-note').value.trim()};}
  function openEditor(id){
    if(saving||refreshing||!snapshot)return;
    const existing=teams().find(t=>t.id===id);
    editor={id:existing?.id||createTeamId(),members:[...(existing?.members||[])],revision:JSON.stringify(teams())};
    $('#editor-title').textContent=existing?'编辑队伍':'新建队伍';
    $('#team-name').value=existing?.name||'';$('#team-note').value=existing?.note||'';
    selects.power_circuit.setOptions(period.power_circuits.map(b=>({value:b.id,label:b.name})));
    selects.power_circuit.value=period.power_circuits[0].id;
    if(existing && period.power_circuits.some(b=>b.id===existing.power_circuit))selects.power_circuit.value=existing.power_circuit;
    $('#editor-search').value='';selects.editorElement.value='';renderEditor();$('#team-dialog').showModal();
    $('#team-name').focus();
  }
  function renderEditor(){
    if(!editor)return;
    const current=editorTeam(),others=analysis().accepted,usage=M.used(data,others,editor.id);
    const q=$('#editor-search').value.trim().toLowerCase(),element=selects.editorElement.value;
    $('#selection-count').textContent=`已选 ${editor.members.length} / 3`;
    $('#selected-circuit').textContent=period.power_circuits.find(b=>b.id===current.power_circuit)?.description||'';
    $('#selected-members').innerHTML=Array.from({length:3},(_,i)=>{
      const id=editor.members[i],c=byId(id);
      return `<div class="selected-slot"${id?` data-member="${esc(id)}"`:''}>${id?`${c?`${portrait(c)}<span>${esc(c.name)}</span>`:`<span>共鸣者 ${esc(id)} 待替换</span>`}<button class="remove-member" type="button" data-remove="${esc(id)}" aria-label="移除 ${esc(c?.name||'失效共鸣者')}">×</button>${memberArrows(id,i,editor.members.length)}`:`<span>＋ 共鸣者 ${i+1}</span>`}</div>`;
    }).join('');
    const selectedGroups=editor.members.map(id=>byId(id)).filter(Boolean).map(M.group);
    const hasStamina=c=>(usage[M.group(c)]||0)<M.capacity(c,period);
    const visible=M.resonators(data,period,roster())
      .filter(c=>(!q||c.name.toLowerCase().includes(q))&&(!element||String(c.attribute)===element))
      .sort((a,b)=>Number(hasStamina(b))-Number(hasStamina(a)));
    $('#editor-roster').innerHTML=visible.map(c=>{
      const selected=editor.members.includes(c.id),spent=(usage[M.group(c)]||0)>=M.capacity(c,period);
      const unavailable=!selected&&(editor.members.length>=3||selectedGroups.includes(M.group(c))||spent);
      return `<label class="editor-choice"><input type="checkbox" value="${c.id}" aria-label="选择 ${esc(c.name)}" ${selected?'checked':''} ${unavailable?'disabled':''}>${buildBadges(c)}${portrait(c,true)}<span class="resonator-name">${esc(c.name)}</span>${vigor(c,usage)}</label>`;
    }).join('')||'<div class="empty-filter">没有符合条件的共鸣者</div>';
    const complete=current.members.length===3;
    const errors=complete?M.errors(data,period,current,others,current.id,roster()):[];
    $('#editor-error').textContent=errors.join(' ');$('#save-team').disabled=!complete||!!errors.length;
  }
  async function confirm(message,title='确认操作'){
    $('#confirm-title').textContent=title;$('#confirm-message').textContent=message;
    const dialog=$('#confirm-dialog');dialog.showModal();
    return new Promise(resolve=>{
      const cleanup=()=>{dialog.removeEventListener('cancel',cancel);$('#confirm-ok').onclick=null;$('#confirm-cancel').onclick=null;dialog.close();};
      const done=value=>{cleanup();resolve(value);};
      const cancel=event=>{event.preventDefault();done(false);};
      dialog.addEventListener('cancel',cancel);$('#confirm-ok').onclick=()=>done(true);$('#confirm-cancel').onclick=()=>done(false);
    });
  }
  $('#period').addEventListener('change',()=>{
    period=data.periods.find(p=>p.version===selects.period.value);round=1;rosterSelection=[];
    try{localStorage.setItem(S.PERIOD,period.version);}catch{}
    renderPeriod();
  });
  document.querySelectorAll('[data-round]').forEach(b=>b.addEventListener('click',()=>{round=Number(b.dataset.round);renderBosses();}));
  $('#bosses').addEventListener('click',event=>{
    const summary=event.target.closest('.boss-card > summary');if(!summary)return;
    event.preventDefault();bossesExpanded=!summary.parentElement.open;
    $('#bosses').querySelectorAll('.boss-card').forEach(card=>card.open=bossesExpanded);
  });
  $('#roster-search').addEventListener('input',renderRoster);$('#element-filter').addEventListener('change',renderRoster);$('#remaining-only').addEventListener('change',renderRoster);
  $('#roster').addEventListener('click',event=>{
    if(saving||refreshing)return;
    const card=event.target.closest('.resonator');if(!card)return;
    if(card.getAttribute('aria-disabled')==='true')return;
    const id=card.dataset.character;
    rosterSelection=rosterSelection.includes(id)?rosterSelection.filter(selected=>selected!==id):[...rosterSelection,id];
    renderRoster();$(`#roster [data-character="${CSS.escape(id)}"]`)?.focus({preventScroll:true});
  });
  $('#compose-team').onclick=async()=>{
    if(saving||refreshing||!snapshot||rosterSelection.length!==3)return;
    if(teams().length>=200){toast('本期最多保存 200 支队伍。');return;}
    const team={id:createTeamId(),name:'队伍 '+(teams().length+1),members:[...rosterSelection],power_circuit:period.power_circuits[0].id,note:''};
    const issues=M.errors(data,period,team,analysis().accepted,team.id,roster());
    if(issues.length){toast(issues.join(' '));return;}
    if(await commit([...teams(),team])){
      rosterSelection=[];renderRoster();toast('队伍已保存');
    }
  };
  $('#add-team').onclick=()=>openEditor();
  $('#edit-roster').onclick=()=>{if(!saving&&!refreshing&&snapshot)rosterEditor.open();};
  document.querySelectorAll('[data-rover-gender]').forEach(button=>button.onclick=()=>saveRoverGender(button.dataset.roverGender));
  $('#teams').addEventListener('click',async event=>{
    if(saving||refreshing)return;
    if(event.target.closest('[data-new]'))return openEditor();
    const button=event.target.closest('button[data-action],button[data-move-member]');if(!button||button.disabled)return;
    const id=button.closest('[data-team]').dataset.team,original=teams(),index=original.findIndex(t=>t.id===id),team=original[index];
    if(button.dataset.moveMember){
      const member=button.dataset.moveMember,direction=button.dataset.direction,members=moveMember(team.members,member,direction);
      if(members&&await commit(original.map(t=>t.id===id?{...t,members}:t)))focusMember($(`[data-team="${CSS.escape(id)}"]`),member,direction);
      return;
    }
    if(button.dataset.action==='edit')return openEditor(id);
    if(button.dataset.action==='delete'){
      if(await confirm(`删除「${team.name}」？占用的体力会归还。`,'删除队伍'))commit(teams().filter(t=>t.id!==id));
    }else{
      const target=index+(button.dataset.action==='up'?-1:1),next=[...original];
      if(target<0||target>=next.length)return;
      [next[index],next[target]]=[next[target],next[index]];commit(next);
    }
  });
  document.querySelectorAll('#team-dialog [data-close]').forEach(b=>b.onclick=()=>$('#team-dialog').close());
  $('#team-dialog').addEventListener('close',()=>editor=null);
  $('#editor-roster').addEventListener('change',event=>{
    if(event.target.type!=='checkbox')return;
    const id=event.target.value;
    if(event.target.checked){if(editor.members.length<3&&!editor.members.includes(id))editor.members.push(id);}else editor.members=editor.members.filter(x=>x!==id);
    const scroll=$('#editor-roster').scrollTop;renderEditor();$('#editor-roster').scrollTop=scroll;
    const next=$(`#editor-roster input[value="${id}"]`);if(next)next.focus({preventScroll:true});
  });
  $('#selected-members').addEventListener('click',event=>{
    const b=event.target.closest('button');if(!editor||!b||b.disabled)return;
    if(b.dataset.remove){editor.members=editor.members.filter(id=>id!==b.dataset.remove);renderEditor();}
    else if(b.dataset.moveMember){
      const id=b.dataset.moveMember,direction=b.dataset.direction,members=moveMember(editor.members,id,direction);
      if(members){editor.members=members;renderEditor();focusMember($('#selected-members'),id,direction);}
    }
  });
  $('#editor-search').addEventListener('input',renderEditor);$('#editor-element').addEventListener('change',renderEditor);$('#team-circuit').addEventListener('change',renderEditor);
  $('#team-form').addEventListener('submit',async event=>{
    event.preventDefault();
    if(saving||refreshing||!editor)return;
    if(editor.members.length!==3){renderEditor();return;}
    if(editor.revision!==JSON.stringify(teams())){$('#editor-error').textContent='配队已在其他页面或设备修改，请关闭后重新编辑。';return;}
    const team=editorTeam(),issues=M.errors(data,period,team,analysis().accepted,team.id,roster());
    if(issues.length){$('#editor-error').textContent=issues.join(' ');return;}
    const exists=teams().some(t=>t.id===team.id);
    if(!exists&&teams().length>=200){$('#editor-error').textContent='本期最多保存 200 支队伍。';return;}
    const next=exists?teams().map(t=>t.id===team.id?team:t):[...teams(),team];
    if(await commit(next)){
      $('#team-dialog').close();toast('队伍已保存');
    }
  });
  $('#clear-plans').onclick=async()=>{
    const pid=period.version;
    if(await confirm(`清空 ${period.version} 版本的全部配队？其他期数不受影响，建议先导出备份。`,'清空本期配队'))persist({...plans,periods:{...plans.periods,[pid]:[]}});
  };
  $('#export-plans').onclick=()=>{
    exportPlans(JSON.stringify(plans,null,2));
  };
  function renderImportPeriods(){
    const previous=data.periods.filter(p=>p.version.localeCompare(period.version,'en',{numeric:true})<0 && plans.periods[p.version]?.length)
      .sort((a,b)=>b.version.localeCompare(a.version,'en',{numeric:true}));
    $('#past-plans').innerHTML=previous.length?previous.map(p=>`<button type="button" class="secondary-button" data-import-period="${esc(p.version)}"><span>${esc(p.version)}</span><span>${plans.periods[p.version].length} 支队伍</span></button>`).join(''):'<p>暂无往期配队</p>';
  }
  function showImportOptions(){
    $('#import-title').textContent='导入配队';$('#import-options').hidden=false;$('#import-periods').hidden=true;$('#import-error').hidden=true;
  }
  $('#import-plans').onclick=()=>{
    if(saving||refreshing||!period)return;
    showImportOptions();$('#import-dialog').showModal();
  };
  $('#close-import').onclick=()=>$('#import-dialog').close();
  $('#import-back').onclick=showImportOptions;
  $('#import-from-file').onclick=()=>{$('#import-dialog').close();$('#plan-file').click();};
  $('#import-from-period').onclick=()=>{
    $('#import-title').textContent='从往期导入';$('#import-options').hidden=true;$('#import-periods').hidden=false;
    renderImportPeriods();
  };
  $('#past-plans').onclick=async event=>{
    const button=event.target.closest('[data-import-period]');
    if(!button||saving||refreshing)return;
    $('#import-error').hidden=true;
    try{
      const source=button.dataset.importPeriod,target=period.version;
      const sourceRevision=snapshot.revisions[source],targetRevision=snapshot.revisions[target];
      const circuit=period.power_circuits.find(c=>c.name==='通用强化');
      if(!circuit)throw new Error('本期未配置通用强化。');
      const list=(plans.periods[source]||[]).map(team=>({...team,id:createTeamId(),members:[...team.members],power_circuit:circuit.id}));
      if(!list.length)throw new Error('该版本暂无配队。');
      const imported=M.validateImport({schema_version:1,periods:{[target]:list}},data,roster());
      if(teams().length&&!await confirm(`将 ${source} 的 ${list.length} 支队伍导入 ${target}，替换本期已有的 ${teams().length} 支队伍？`,'导入往期配队'))return;
      if(period.version!==target||snapshot.revisions[source]!==sourceRevision||snapshot.revisions[target]!==targetRevision)throw new Error('配队已发生变化，请重新选择导入。');
      if(await persist({...plans,periods:{...plans.periods,...imported.periods}}))$('#import-dialog').close();
    }catch(error){$('#import-error').textContent=error.message;$('#import-error').hidden=false;}
  };
  $('#plan-file').onchange=async event=>{
    const file=event.target.files[0];event.target.value='';if(!file)return;
    try{
      if(file.size>2_000_000)throw new Error('导入文件不能超过 2 MB。');
      const imported=M.validateImport(JSON.parse(await file.text()),data,roster()),count=Object.values(imported.periods).reduce((n,a)=>n+a.length,0);
      if(await confirm(`导入 ${Object.keys(imported.periods).length} 期、${count} 支队伍。文件中包含的期数会被替换，其他期数保留。`,'导入配队')){
        if(await persist({...plans,periods:{...plans.periods,...imported.periods}}))toast('配队已导入');
      }
    }catch(error){toast('导入失败：'+error.message);}
  };
  window.addEventListener('storage',event=>{if(event.key===S.KEY||event.key===S.ROSTER||event.key===S.GENDER)refreshPlans();});
  window.addEventListener('online',refreshPlans);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshPlans();});
  function startEvents(){
    if(!window.EventSource)return;
    eventSource?.close();eventSource=new EventSource('/endstate-matrix/api/events');
    eventSource.addEventListener('open',refreshPlans);
    eventSource.addEventListener('update',event=>{
      try{if(JSON.parse(event.data).resource==='matrix')refreshPlans();}catch{}
    });
    eventSource.addEventListener('access-revoked',()=>{eventSource.close();location.replace('/login');});
    eventSource.addEventListener('uid-removed',()=>{eventSource.close();location.reload();});
  }
  function renderData(next){
    data=next;
    const empty=!data.periods.length || !data.resonators.length;
    $('#workspace').hidden=empty;
    $('#matrix-main').setAttribute('aria-busy','false');$('#fatal').hidden=true;
    if(empty){period=null;return;}
    let selected=period?.version;try{selected=selected||localStorage.getItem(S.PERIOD);}catch{}
    period=data.periods.find(p=>p.version===selected)||data.periods.at(-1);
    selects.period.setOptions([...data.periods].reverse().map(p=>({value:p.version,label:p.version+' · '+p.name})));
    const options=[{value:'',label:'全部属性'},...Object.entries(data.attributes).map(([value,label])=>({value,label}))];
    selects.attribute.setOptions(options);selects.editorElement.setOptions(options);
    renderPeriod();
  }
  async function init(){
    try{
      const saved=await S.loadPlans();
      const next=await S.loadCatalog(saved.data_version,saved.data_revision);
      if(!next.periods.length || !next.resonators.length){renderData(next);return;}
      acceptPlans(saved);renderData(next);startEvents();
    }
    catch(error){
      const message=error.message.replace(/[。.!！?？\s]+$/u,'');
      $('#fatal').textContent='暂时无法加载矩阵：'+message+'。请刷新页面重试。';$('#fatal').hidden=false;$('#matrix-main').setAttribute('aria-busy','false');
    }
  }
  init();
})();
