/** Serialize one user navigation intent, and discard results from an old identity. */
export function createNavigationGate(identity:()=>number){
  let pending=false;let serial=0;
  return {
    get pending(){return pending;},
    cancel(){serial++;pending=false;},
    async run(target:string,check:()=>Promise<unknown>,commit:(target:string)=>void):Promise<boolean>{
      if(pending)return false;
      pending=true;const ticket=++serial;const epoch=identity();
      try{if(await check()!==true||ticket!==serial||epoch!==identity())return false;commit(target);return true;}
      finally{if(ticket===serial)pending=false;}
    },
  };
}


/** Keep intent URLs inside this workspace. Never use a caller-provided redirect target. */
export function workspaceHref(value:string, pages:string[]) {
  const query=new URLSearchParams(value.startsWith('?')?value.slice(1):'');
  let page=query.get('page')||value;
  if(page==='workflows'){page='agents';query.set('legacy_workflows','1');}
  if(!pages.includes(page)&&page!=='finance-sample')return;
  query.set('page',page);
  return '?'+query.toString();
}

export function firstAllowed(pages:string[], canOpen:(page:string)=>boolean) {
  return pages.find(page=>!['asset-api','applications'].includes(page)&&canOpen(page));
}

/** Preserve browser back/forward entries when the user cancels a discard dialog.
 * A page may update its own current filters without triggering a remount.
 */
export function workspaceHistory(browser:Pick<Window,'location'|'history'>, scope:string){
  const {location,history}=browser;
  const url=()=>location.pathname+location.search+location.hash;
  const state=()=>history.state?.yaiVisit;
  const position=()=>state()?.scope===scope&&Number.isSafeInteger(state().index)?state().index:undefined;
  let index=position()??0;
  let committed=url();
  let restoring=false;
  function stamp(replace:boolean,target:string,at:number){
    const next={...(replace?history.state:{}),yaiVisit:{scope,index:at}};
    history[replace?'replaceState':'pushState'](next,'',target);
    index=at;
    committed=url();
  }
  if(position()===undefined)stamp(true,committed,0);
  return {
    current:()=>committed,
    write(target:string,replace=false){
      stamp(replace,target,replace?index:index+1);
    },
    adopt(replace:boolean){stamp(true,url(),replace?index:index+1);},
    async pop(permit:(target:string)=>Promise<boolean>,accept:(target:string)=>void){
      const target=url(),to=position();
      if(restoring&&to===index&&target===committed){restoring=false;return;}
      if(to===index&&target===committed)return;
      let allowed=false;
      try{allowed=await permit(target);}
      finally{
        if(target===url()&&to===position()){
          if(allowed){
            index=to??index;
            if(to===undefined)stamp(true,target,index);
            committed=target;
            accept(target);
          }else if(to!==undefined&&to!==index){
            restoring=true;
            history.go(index-to);
          }else stamp(true,committed,index);
        }
      }
    },
  };
}

export type Shortcut = {id:string;title:string;keywords:string;hint:string};
export function taskMatches(query:string, items:Shortcut[]) {
  const parts=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const ranked=items.map((item,index)=>{
    const title=item.title.toLowerCase();
    const keys=item.keywords.toLowerCase();
    const all=title+' '+keys+' '+item.hint.toLowerCase();
    const rank=parts.reduce((score,part)=>{
      if(!all.includes(part))return -Infinity;
      return score+(title===part?12:title.includes(part)?8:keys.includes(part)?4:1);
    },0);
    return {item,index,rank};
  });
  return ranked.filter(entry=>entry.rank>=0)
    .sort((a,b)=>b.rank-a.rank||a.index-b.index).map(entry=>entry.item);
}
