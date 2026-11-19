/* Shared matrix planning rules. */
(() => {
  'use strict';
  const compare = (a,b) => {const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<Math.max(x.length,y.length);i++){const d=(x[i]||0)-(y[i]||0);if(d)return d;}return 0;};
  const build = (c,roster={}) => roster[c.id] || {owned:true,level:90,resonance_chain:c.rarity===4?6:0,...(c.limited?{weapon_rank:1}:{})};
  const fixedOrder = new Map([
    // 常驻五星：卡卡罗、凌阳、鉴心、维里奈、安可。
    '1301','1104','1405','1503','1203',
    // 漂泊者：导电、气动、湮灭、衍射。
    '1309','1406','1604','1501',
    // 四星：卜灵、灯灯、釉瑚、渊武、丹瑾、散华、莫特斐、桃祈、秋水、白芷、秧秧、炽霞。
    '1307','1504','1106','1303','1602','1102','1204','1601','1403','1103','1402','1202'
  ].map((id,index)=>[id,index]));
  const sortGroup = c => c.limited?0:c.vigor_group==='rover'?2:1;
  function sortResonators(resonators,roster={}) {
    return [...resonators].sort((a,b)=>{
      const x=build(a,roster),y=build(b,roster);
      return Number(y.owned)-Number(x.owned) || y.level-x.level || b.rarity-a.rarity ||
        sortGroup(a)-sortGroup(b) || (fixedOrder.get(a.id)??fixedOrder.size)-(fixedOrder.get(b.id)??fixedOrder.size) ||
        b.release_date.localeCompare(a.release_date) || Number(a.id)-Number(b.id);
    });
  }
  const resonators = (data, period,roster={}) => sortResonators(data.resonators.filter(c=>compare(c.available_since,period.version)<=0&&build(c,roster).owned),roster);
  const buildLabel = (c,roster={}) => {const b=build(c,roster);return `${b.resonance_chain}${c.limited?'+'+b.weapon_rank:''}`;};
  const group = c => c.vigor_group || c.id;
  const capacity = (c, period) => c.base_vigor + (period.vigor_bonus[c.id] || 0);
  const enemyLevel = (period, round) => period.enemy_level + (round - 1) * period.enemy_level_step;
  const vigorDescription = period => `角色拥有额外疲劳值（限${period.name.replace(/[一二三四]/g,n=>'一二三四'.indexOf(n)+1)}）。`;
  function used(data,teams,exclude) {
    const result={};
    for(const t of teams) if(t.id!==exclude) for(const id of t.members) {
      const c=data.resonators.find(c=>c.id===id);if(c)result[group(c)]=(result[group(c)]||0)+1;
    }
    return result;
  }
  function errors(data,period,team,teams=[],exclude=team.id,roster={}) {
    const out=[], available=resonators(data,period,roster), ids=team.members;
    if(!Array.isArray(ids)||ids.length!==3)return ['每队必须选择三名共鸣者。'];
    const picked=ids.map(id=>available.find(c=>c.id===id));
    if(picked.some(c=>!c))return ['队伍包含未持有、本版本尚未开放或已移除的共鸣者，请编辑调整。'];
    if(new Set(picked.map(group)).size!==3)out.push('同队共鸣者不能重复，漂泊者不同属性也不能同时入队。');
    if(!period.power_circuits.some(c=>c.id===team.power_circuit))out.push('请选择本期的一个增幅回路。');
    const usage=used(data,teams,exclude);
    for(const c of picked) if((usage[group(c)]||0)+1>capacity(c,period))out.push(`${c.name}体力不足。`);
    return [...new Set(out)];
  }
  function analyze(data,period,teams,roster={}) {
    const accepted=[], conflicts={};
    for(const t of teams){const e=errors(data,period,t,accepted,t.id,roster);if(e.length)conflicts[t.id]=e;else accepted.push(t);}
    return {conflicts,accepted,usage:used(data,accepted)};
  }
  function normalize(value) {
    if(!value || value.schema_version!==1 || !value.periods || typeof value.periods!=='object' || Array.isArray(value.periods))throw new Error('不是有效的矩阵配队文件。');
    const result={schema_version:1,periods:{}};
    for(const [pid,teams] of Object.entries(value.periods)) {
      if(!/^\d+\.\d+$/.test(pid)||!Array.isArray(teams)||teams.length>200)throw new Error('版本或队伍列表无效。');
      const ids=new Set();
      result.periods[pid]=teams.map(t=>{
        if(!t||Object.keys(t).sort().join(',')!=='id,members,name,note,power_circuit'||typeof t.id!=='string'||!t.id||t.id.length>100||ids.has(t.id)||!Array.isArray(t.members)||t.members.length!==3||t.members.some(m=>typeof m!=='string'||!/^\d+$/.test(m))||typeof t.power_circuit!=='string'||typeof t.name!=='string'||!t.name||t.name.length>40||typeof t.note!=='string'||t.note.length>500)throw new Error('队伍记录格式无效或 ID 重复。');
        if(!/^\d+\.\d+-[1-9]\d*$/.test(t.power_circuit)||!t.power_circuit.startsWith(pid+'-'))throw new Error('增幅回路与版本不符。');
        ids.add(t.id);
        return {...t,members:[...t.members]};
      });
    }
    return result;
  }
  function validateImport(value,data,roster={}) {
    const result=normalize(value);
    for(const [pid,teams] of Object.entries(result.periods)) {
      const period=data.periods.find(p=>p.version===pid);
      if(!period)throw new Error('包含当前资料中不存在的期数：'+pid);
      const {conflicts}=analyze(data,period,teams,roster);
      if(Object.keys(conflicts).length)throw new Error(period.version+' 版本：'+Object.values(conflicts)[0].join(' '));
    }
    return result;
  }
  window.MatrixModel={build,buildLabel,sortResonators,resonators,group,capacity,enemyLevel,vigorDescription,used,errors,analyze,normalize,validateImport};
})();
