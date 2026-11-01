const field=document.getElementById('access-key'),notice=document.getElementById('notice');
document.getElementById('copy-key').onclick=async()=>{try{await navigator.clipboard.writeText(field.value);notice.textContent='已复制';}catch{field.focus();field.select();notice.textContent='请复制选中的 ID';}};
(async()=>{
  let previous;try{previous=localStorage.getItem('wuwa.session_id');}catch{}
  if(/^[A-Za-z0-9]{40}$/.test(previous||'')&&previous!==field.value){
    try{
      const response=await fetch('/session-access-key',{method:'POST',headers:{'X-Session-ID':previous},credentials:'same-origin',cache:'no-store',redirect:'error'});
      if(response.status===204){location.replace('/');return;}
    }catch{}
  }
  if(!ACCESS_REGISTERED){
    for(const key of ['wuwa.cache.v1','wuwa.pending.v1']){try{localStorage.removeItem(key);}catch{}}
  }
  try{localStorage.setItem('wuwa.session_id',field.value);}catch{}
})();
