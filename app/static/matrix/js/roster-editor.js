(() => {
  'use strict';
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  class MatrixRosterEditor {
    constructor({catalog,snapshot,save,portrait}){
      this.catalog=catalog;this.snapshot=snapshot;this.save=save;this.portrait=portrait;
      this.dialog=document.getElementById('roster-dialog');this.form=document.getElementById('roster-form');
      this.rows=document.getElementById('roster-rows');this.error=document.getElementById('roster-error');
      this.submit=document.getElementById('save-roster');this.search=document.getElementById('roster-edit-search');
      this.form.addEventListener('submit',event=>this.commit(event));
      this.rows.addEventListener('input',event=>this.change(event));
      this.search.addEventListener('input',()=>this.filter());
      this.dialog.querySelectorAll('[data-roster-close]').forEach(b=>b.onclick=()=>this.dialog.close());
      this.dialog.querySelectorAll('[data-roster-all]').forEach(b=>b.onclick=()=>{
        for(const build of Object.values(this.draft))build.owned=b.dataset.rosterAll==='true';
        this.render();
      });
    }
    open(){
      const snapshot=this.snapshot();
      this.revision=snapshot.roster_revision;this.original=structuredClone(snapshot.roster);this.draft=structuredClone(snapshot.roster);
      this.saving=false;this.form.inert=false;this.submit.disabled=false;this.error.textContent='';this.search.value='';
      this.render();this.dialog.showModal();this.search.focus();
    }
    render(){
      this.rows.innerHTML=MatrixModel.sortResonators(this.catalog().resonators,this.draft).map(c=>{
        const b=this.draft[c.id],name=esc(c.name);
        return `<tr data-resonator="${c.id}" data-owned="${b.owned}"><th scope="row"><label><input type="checkbox" data-field="owned" aria-label="持有 ${name}" ${b.owned?'checked':''}>${this.portrait(c,true)}<span>${name}</span></label></th><td><input type="number" min="1" max="90" step="1" required data-field="level" aria-label="${name}等级" value="${b.level}" ${b.owned?'':'disabled'}></td><td><input type="number" min="0" max="6" step="1" required data-field="resonance_chain" aria-label="${name}共鸣链数" value="${b.resonance_chain}" ${b.owned?'':'disabled'}></td><td>${c.limited?`<input type="number" min="1" max="5" step="1" required data-field="weapon_rank" aria-label="${name}武器阶数" value="${b.weapon_rank}" ${b.owned?'':'disabled'}>`:'<span class="no-weapon-rank">—</span>'}</td></tr>`;
      }).join('');this.filter();
    }
    filter(){
      const query=this.search.value.trim().toLocaleLowerCase();
      for(const row of this.rows.children)row.hidden=!row.querySelector('th').textContent.toLocaleLowerCase().includes(query);
    }
    change(event){
      const field=event.target.dataset.field,row=event.target.closest('[data-resonator]');if(!field||!row)return;
      const build=this.draft[row.dataset.resonator];
      if(field==='owned')build.owned=event.target.checked;
      else if(event.target.validity.valid)build[field]=event.target.valueAsNumber;
      if(field==='owned'){
        row.dataset.owned=String(build.owned);
        row.querySelectorAll('input[type=number]').forEach(input=>{input.disabled=!build.owned;input.value=build[input.dataset.field];});
      }
    }
    sync(){
      if(this.dialog.open&&!this.saving&&this.revision!==this.snapshot().roster_revision){
        this.error.textContent='共鸣者设置已在其他页面或设备修改，请关闭后重新编辑。';this.submit.disabled=true;
      }
    }
    async commit(event){
      event.preventDefault();if(this.saving||this.submit.disabled)return;
      const changes=Object.fromEntries(Object.entries(this.draft).filter(([id,b])=>JSON.stringify(b)!==JSON.stringify(this.original[id])));
      if(!Object.keys(changes).length){this.dialog.close();return;}
      this.saving=true;this.form.inert=true;this.error.textContent='';
      try{await this.save(changes,this.revision);this.dialog.close();}
      catch(error){this.error.textContent=error.message;}
      finally{this.saving=false;this.form.inert=false;this.sync();}
    }
  }
  window.MatrixRosterEditor=MatrixRosterEditor;
})();
