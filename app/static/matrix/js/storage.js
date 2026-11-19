/* Server-synced plans with a browser cache. */
(function(){
  'use strict';
  const KEY='wuwa.matrix.plans.v1',PERIOD='wuwa.matrix.period.v1',ROSTER='wuwa.matrix.roster.v1',GENDER='wuwa.matrix.rover_gender.v1';
  let denied=false;
  async function request(path,body){
    if(denied)throw new Error('请先登录');
    const options={cache:'no-store',credentials:'same-origin',headers:{'X-UID':document.querySelector('meta[name="user-uid"]').content,'X-Username':document.querySelector('meta[name="username"]').content},signal:AbortSignal.timeout(12000)};
    if(body!==undefined)Object.assign(options,{method:'POST',headers:{...options.headers,'Content-Type':'application/json'},body:JSON.stringify(body)});
    const response=await fetch('/endstate-matrix/api/'+path,options);
    if(response.redirected&&['/login','/user'].includes(new URL(response.url).pathname)){
      denied=true;location.replace(new URL(response.url).pathname);throw new Error('请先登录');
    }
    const value=await response.json();
    if(value.code==='uid_changed'){denied=true;location.reload();throw new Error(value.error);}
    if(!response.ok){const error=new Error(value.error||'配队同步失败');error.code=value.code;throw error;}
    return value;
  }
  function remember(snapshot){
    try{
      const value=JSON.stringify(snapshot.plans);
      if(localStorage.getItem(KEY)!==value)localStorage.setItem(KEY,value);
      const roster=JSON.stringify(snapshot.roster);
      if(localStorage.getItem(ROSTER)!==roster)localStorage.setItem(ROSTER,roster);
      if(localStorage.getItem(GENDER)!==snapshot.rover_gender)localStorage.setItem(GENDER,snapshot.rover_gender);
    }catch{}
  }
  async function savePlans(periods,revisions){
    return request('plans',{periods,revisions:Object.fromEntries(Object.keys(periods).map(pid=>[pid,revisions[pid]]))});
  }
  function loadCatalog(version,revision){
    return CatalogCache.load('/endstate-matrix/api/catalog',version,revision,()=>request('catalog'),
      value=>value.periods?.length>0&&value.resonators?.length>0);
  }
  window.MatrixStorage={KEY,PERIOD,ROSTER,GENDER,remember,loadPlans:()=>request('plans'),savePlans,saveRoster:(changes,revision)=>request('roster',{changes,revision}),saveRoverGender:rover_gender=>request('rover-gender',{rover_gender}),loadCatalog};
})();
