// Restoring a question can add an attachment and inferred fields in later
// renders. Only adjust this pane while the user is returning to the draft.
export function revealComposer(field:HTMLTextAreaElement) {
  const box=field.closest<HTMLElement>('.task-box');
  const pane=box?.closest<HTMLElement>('main.content');
  if(!box||!pane||!field.isConnected||field!==document.activeElement)return;
  const screen=window.visualViewport;
  const controller=new AbortController();
  const signal=controller.signal;
  function reveal(){
    if(signal.aborted||!box||!pane||field!==document.activeElement)return;
    const bounds=pane.getBoundingClientRect();
    const top=Math.max(bounds.top,screen?.offsetTop??0)+16;
    const bottom=Math.min(bounds.bottom,screen?screen.height+screen.offsetTop:window.innerHeight)-16;
    const group=box.getBoundingClientRect();
    const target=group.height<=bottom-top?group:field.getBoundingClientRect();
    if(target.top<top||target.height>bottom-top)pane.scrollTop+=target.top-top;
    else if(target.bottom>bottom)pane.scrollTop+=Math.ceil(target.bottom-bottom);
  }
  const observer=new ResizeObserver(reveal);
  const stop=()=>{
    observer.disconnect();
    controller.abort();
    window.clearTimeout(timer);
  };
  const timer=window.setTimeout(stop,900);
  for(const type of ['input','blur'])field.addEventListener(type,stop,{signal});
  for(const type of ['wheel','touchstart','pointerdown'])pane.addEventListener(type,stop,{passive:true,signal});
  screen?.addEventListener('resize',reveal,{signal});
  observer.observe(box);
  reveal();
  return stop;
}
