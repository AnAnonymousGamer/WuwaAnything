(() => {
  'use strict';
  let openSelect=null;

  class LocalSelect {
    constructor(root,label){
      this.root=root;this.items=[];this.current='';this.active=-1;
      root.classList.add('themed-select');
      this.trigger=document.createElement('button');
      this.trigger.type='button';this.trigger.id=root.id+'-trigger';
      this.trigger.className='select-trigger';
      this.trigger.setAttribute('role','combobox');
      this.trigger.setAttribute('aria-label',label);
      this.trigger.setAttribute('aria-haspopup','listbox');
      this.trigger.setAttribute('aria-expanded','false');
      this.text=document.createElement('span');this.text.className='select-value';
      this.trigger.append(this.text);
      this.menu=document.createElement('div');
      this.menu.id=root.id+'-options';this.menu.className='select-menu';this.menu.hidden=true;
      this.menu.setAttribute('role','listbox');this.menu.setAttribute('aria-label',label);
      this.trigger.setAttribute('aria-controls',this.menu.id);
      root.append(this.trigger,this.menu);
      this.trigger.addEventListener('click',()=>this.menu.hidden?this.open():this.close());
      this.trigger.addEventListener('keydown',event=>this.keydown(event));
      this.menu.addEventListener('pointerdown',event=>event.preventDefault());
      this.menu.addEventListener('click',event=>{
        const option=event.target.closest('[role=option]');
        if(option)this.choose(Number(option.dataset.index));
      });
      document.addEventListener('pointerdown',event=>{if(!root.contains(event.target))this.close();});
      document.addEventListener('scroll',event=>{if(!this.menu.hidden&&!this.menu.contains(event.target))this.position();},true);
      window.addEventListener('resize',()=>this.close());
      root.closest('dialog')?.addEventListener('close',()=>this.close());
    }

    get value(){return this.current;}
    set value(value){
      const index=this.items.findIndex(item=>item.value===String(value));
      this.current=index<0?'':this.items[index].value;
      this.text.textContent=index<0?'请选择':this.items[index].label;
      [...this.menu.children].forEach((option,i)=>option.setAttribute('aria-selected',String(i===index)));
    }

    setOptions(items){
      this.close();
      this.items=items.map(item=>({value:String(item.value),label:String(item.label)}));
      this.menu.replaceChildren(...this.items.map((item,index)=>{
        const option=document.createElement('div');
        option.id=this.root.id+'-option-'+index;option.dataset.index=index;
        option.className='select-option';option.setAttribute('role','option');
        option.textContent=item.label;return option;
      }));
      this.trigger.disabled=!items.length;
      this.value=this.items.some(item=>item.value===this.current)?this.current:(this.items[0]?.value??'');
    }

    open(){
      if(!this.items.length)return;
      openSelect?.close();openSelect=this;
      this.menu.hidden=false;this.trigger.setAttribute('aria-expanded','true');
      this.position();
      if(!this.menu.hidden)this.highlight(Math.max(0,this.items.findIndex(item=>item.value===this.current)));
    }

    position(){
      const rect=this.trigger.getBoundingClientRect(),gap=6,edge=8;
      if(rect.bottom<=0||rect.top>=innerHeight){this.close();return;}
      const width=Math.min(Math.max(rect.width,180),innerWidth-edge*2);
      const below=innerHeight-rect.bottom-gap-edge,above=rect.top-gap-edge;
      const upward=below<Math.min(300,this.items.length*40+12)&&above>below;
      this.menu.style.width=width+'px';
      this.menu.style.maxHeight=Math.min(300,Math.max(0,upward?above:below))+'px';
      this.menu.style.left=Math.max(edge,Math.min(rect.left,innerWidth-width-edge))+'px';
      this.menu.style.top=(upward?rect.top-gap-this.menu.offsetHeight:rect.bottom+gap)+'px';
    }

    close(){
      this.menu.hidden=true;this.trigger.setAttribute('aria-expanded','false');
      this.trigger.removeAttribute('aria-activedescendant');
      if(openSelect===this)openSelect=null;
    }

    highlight(index){
      this.active=Math.max(0,Math.min(index,this.items.length-1));
      [...this.menu.children].forEach((option,i)=>option.dataset.active=String(i===this.active));
      const option=this.menu.children[this.active];
      if(option){this.trigger.setAttribute('aria-activedescendant',option.id);option.scrollIntoView({block:'nearest'});}
    }

    choose(index){
      const item=this.items[index];if(!item)return;
      const changed=item.value!==this.current;
      this.value=item.value;this.close();this.trigger.focus({preventScroll:true});
      if(changed)this.root.dispatchEvent(new Event('change',{bubbles:true}));
    }

    keydown(event){
      const key=event.key;
      if(key==='Tab'){this.close();return;}
      if(key==='Escape'&&!this.menu.hidden){event.preventDefault();event.stopPropagation();this.close();return;}
      if(!['ArrowDown','ArrowUp','Home','End','Enter',' '].includes(key))return;
      event.preventDefault();
      if(this.menu.hidden){this.open();if(key==='Home')this.highlight(0);if(key==='End')this.highlight(this.items.length-1);return;}
      if(key==='Enter'||key===' ')return this.choose(this.active);
      this.highlight(key==='Home'?0:key==='End'?this.items.length-1:this.active+(key==='ArrowDown'?1:-1));
    }
  }
  window.LocalSelect=LocalSelect;
})();
