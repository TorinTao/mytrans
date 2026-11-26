// Continuous page placeholders keep scrolling stable; only nearby canvases and
// text layers stay resident. Translation/layout data is cached by the reader.
export function createPdfScrollView({pdfjs,container,scroller,getPageData,onChange,onReady,onMount,onUnmount,onError}) {
  let documentPdf=null,epoch=0,slots=[],active=0,frame=0,width=0,refreshing=false;
  const gap=24;
  const padding=()=>parseFloat(getComputedStyle(scroller).paddingTop)||0;
  const pageWidth=()=>Math.max(120,scroller.clientWidth-(parseFloat(getComputedStyle(scroller).paddingLeft)||0)-(parseFloat(getComputedStyle(scroller).paddingRight)||0));
  const placeholder=slot=>{const label=document.createElement('span');label.className='pdf-page-placeholder';label.textContent=`第 ${slot.number} 页`;slot.host.replaceChildren(label);};
  function release(slot) {
    slot.token++;slot.task?.cancel();slot.textLayer?.cancel();slot.task=null;slot.textLayer=null;
    if(slot.ready || slot.canvas)onUnmount(slot.number);
    if(slot.canvas)slot.canvas.width=slot.canvas.height=1;
    slot.canvas=null;slot.ready=false;slot.pending=null;placeholder(slot);
  }
  function reset() {
    epoch++;cancelAnimationFrame(frame);frame=0;
    for(const slot of slots)release(slot);
    slots=[];active=0;documentPdf=null;refreshing=false;container.replaceChildren();scroller.scrollTop=0;
  }
  function sizePages() {
    width=pageWidth();let top=0;
    for(const slot of slots) {
      slot.top=top;slot.height=width*slot.viewport.height/slot.viewport.width;
      slot.host.style.width=width+'px';slot.host.style.height=slot.height+'px';
      top+=slot.height+gap;
    }
  }
  function activate(number) {
    if(active===number)return;
    const previous=slots[active-1];if(previous){previous.host.removeAttribute('id');previous.host.removeAttribute('aria-current');}
    active=number;const slot=slots[number-1];slot.host.id='source-page';slot.host.setAttribute('aria-current','page');
    onChange(number);
    if(slot.ready)onReady(number,slot.canvas,slot.data);
  }
  async function render(slot) {
    if(slot.ready)return;
    if(slot.pending)return slot.pending;
    const version=epoch,token=++slot.token,renderWidth=width;
    const stale=()=>version!==epoch || token!==slot.token;
    const pending=(async()=>{
      try {
        const data=await getPageData(slot.number);if(stale())return;
        const viewport=data.page.getViewport({scale:renderWidth/data.viewport.width});
        const canvas=document.createElement('canvas'),ratio=Math.min(3,Math.max(2,devicePixelRatio||1));
        canvas.width=Math.ceil(viewport.width*ratio);canvas.height=Math.ceil(viewport.height*ratio);slot.canvas=canvas;
        const task=data.page.render({canvasContext:canvas.getContext('2d'),viewport,transform:[ratio,0,0,ratio,0,0],annotationMode:pdfjs.AnnotationMode.DISABLE});slot.task=task;
        await task.promise;if(stale())return;
        const layer=document.createElement('div');layer.className='textLayer';
        slot.host.style.setProperty('--scale-factor',viewport.scale);slot.host.replaceChildren(canvas,layer);
        const textLayer=new pdfjs.TextLayer({textContentSource:data.text,container:layer,viewport});slot.textLayer=textLayer;
        await textLayer.render();if(stale())return;
        slot.ready=true;slot.data=data;slot.task=null;
        onMount(slot.number,slot.host);
        if(active===slot.number)onReady(slot.number,canvas,data);
      } catch(error) {
        if(!stale() && error.name!=='RenderingCancelledException' && error.name!=='AbortException') {
          release(slot);slot.host.querySelector('.pdf-page-placeholder').textContent=`第 ${slot.number} 页加载失败，滚动或输入页码重试`;
          if(active===slot.number)onError(error);
        }
      } finally {if(!stale() && slot.pending===pending)slot.pending=null;}
    })();slot.pending=pending;return pending;
  }
  function locate() {
    if(!slots.length)return 0;
    if(scroller.scrollHeight>scroller.clientHeight+2 && scroller.scrollTop+scroller.clientHeight>=scroller.scrollHeight-2)return slots.length;
    const top=scroller.scrollTop-padding();
    return (slots.find(s=>s.top+s.height>top+Math.min(160,s.height*.2))||slots.at(-1)).number;
  }
  function update() {
    if(!documentPdf || !slots.length || refreshing)return;
    activate(locate());
    const top=scroller.scrollTop-padding(),bottom=top+scroller.clientHeight;
    const visible=slots.filter(s=>s.top+s.height>=top && s.top<=bottom).map(s=>s.number);
    const wanted=new Set([active,...visible]);
    if(visible.length){if(visible[0]>1)wanted.add(visible[0]-1);if(visible.at(-1)<slots.length)wanted.add(visible.at(-1)+1);}
    // Bound raster memory even for many short landscape pages in a tall window.
    const nearby=[...wanted].sort((a,b)=>Math.abs(a-active)-Math.abs(b-active)).slice(0,8);
    for(const slot of slots)if(!nearby.includes(slot.number) && (slot.ready || slot.pending))release(slot);
    for(const number of nearby)void render(slots[number-1]);
  }
  function schedule() {if(frame)return;frame=requestAnimationFrame(()=>{frame=0;update();});}
  scroller.addEventListener('scroll',schedule,{passive:true});
  async function jump(number,offset=null) {
    if(!slots.length)return;
    number=Math.min(slots.length,Math.max(1,Math.floor(Number(number)||1)));
    const slot=slots[number-1];scroller.scrollTop=slot.top+(offset===null?0:padding()+slot.height*offset);
    activate(number);update();await render(slot);
  }
  return {
    reset,jump,
    async load(pdf,number=1,offset=null) {
      reset();documentPdf=pdf;refreshing=true;const version=epoch;
      // Page dimensions are inexpensive; operators, text and pixels stay lazy.
      for(let start=1;start<=pdf.numPages;start+=16) {
        const batch=await Promise.all(Array.from({length:Math.min(16,pdf.numPages-start+1)},(_,i)=>pdf.getPage(start+i)));
        if(version!==epoch)return;
        for(const page of batch) {
          const host=document.createElement('div');host.className='pdf-page';host.dataset.pageNumber=page.pageNumber;host.setAttribute('aria-label',`第 ${page.pageNumber} 页`);
          const slot={number:page.pageNumber,host,viewport:page.getViewport({scale:1}),token:0,ready:false,pending:null,canvas:null};placeholder(slot);slots.push(slot);container.append(host);
        }
      }
      sizePages();refreshing=false;await jump(number,offset);
    },
    async resize() {
      if(!slots.length || refreshing || !active)return;
      if(width===pageWidth()){update();return;}
      const number=active,slot=slots[number-1],offset=(scroller.scrollTop-padding()-slot.top)/slot.height;
      refreshing=true;
      for(const item of slots)release(item);
      sizePages();scroller.scrollTop=padding()+slots[number-1].top+slots[number-1].height*offset;
      onChange(number);refreshing=false;update();await render(slots[active-1]);
    },
    position() {const slot=slots[active-1];return slot?{page:active,offset:Math.max(-1,Math.min(1,(scroller.scrollTop-padding()-slot.top)/slot.height))}:{page:1,offset:0};}
  };
}
