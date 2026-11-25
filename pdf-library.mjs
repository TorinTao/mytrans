import { rememberedDirectory, rememberDirectory, saveArchive, readArchive } from './pdf-archive-store.mjs';
import { exportReadingFiles } from './pdf-export.mjs';
import { indexPdfDirectory } from './pdf-directory-index.mjs';
import { renderLibraryTree, validateFolderName, resolveLibraryFolder } from './pdf-library-tree.mjs';

export function createPdfLibrary({capture,restore,openPdf,available}) {
  const $=id=>document.getElementById(id),dialog=$('library-dialog');
  let root=null,working=true,entries=[],folders=[],scan=null,currentId='',currentPath='',savePath='default',pendingPath='default',folderBusy=false;
  const expanded=new Set(['','default']),pickerExpanded=new Set(['','default']);
  const message=(text,error=false)=>{for(const id of ['library-status','library-sidebar-status']){$(id).textContent=text;$(id).classList.toggle('error',error);}};
  const parentPath=path=>path.includes('/')?path.slice(0,path.lastIndexOf('/')):'';
  const displayPath=path=>'root'+(path?'/'+path:'');
  function expandTo(path) {while(path){expanded.add(path);path=parentPath(path);}expanded.add('');}
  function navigation() {
    renderLibraryTree($('library-tree'),{folders,entries,currentPath,expanded,query:$('library-tree-search').value,onOpen:openEntry,disabled:working});
  }
  function sidebar(open) {
    $('library-sidebar').hidden=!open;$('library-toggle').setAttribute('aria-expanded',String(open));
  }
  function controls() {
    $('library-choose').disabled=working;$('library-connect').disabled=working;
    $('library-refresh').disabled=working || !root;
    $('library-save').disabled=working || !root || !available();
    $('library-directory').textContent=root?root.name:'尚未选择目录';
    $('library-root-name').textContent=root?root.name:'选择本地目录，开始整理论文';
    $('library-save-path').textContent=displayPath(savePath);
    $('library-pick-folder').disabled=working || !root;
    $('library-sidebar-choose').disabled=working;$('library-sidebar-refresh').disabled=working || !root;
    $('library-sidebar-save').disabled=working || !available();
    for(const b of $('library-list').querySelectorAll('button'))b.disabled=working;
    for(const b of $('library-tree').querySelectorAll('button'))b.disabled=working;
  }
  async function openEntry(entry) {
    if(working)return;working=true;controls();message(entry.kind==='archive'?'正在恢复论文、译文与笔记…':'正在打开 PDF…');
    try {
      if(entry.kind==='archive') {const archive=await readArchive(entry);await restore(archive);savePath=parentPath(entry.path);}
      else await openPdf(await entry.file.getFile(),entry.title);
      currentPath=entry.path;expandTo(parentPath(entry.path));navigation();
      message('已打开，译文、小结与笔记随论文一起显示。');if(dialog.open)dialog.close();
      if(innerWidth<=1100)sidebar(false);
    }
    catch(error){message(error.name==='NotFoundError'?'文件已移动或删除，请刷新目录索引。':error.name==='NotAllowedError'?'目录访问权限已失效，请重新连接目录。':error.message||'无法读取此资料',true);}
    finally{working=false;controls();}
  }
  async function permitted(write=false,request=false) {
    if(!root)return false;
    const opts={mode:write?'readwrite':'read'};
    let result=await root.queryPermission(opts);
    if(result!=='granted' && request)result=await root.requestPermission(opts);
    $('library-connect').hidden=result==='granted';return result==='granted';
  }
  function renderIndex() {
    $('library-list').replaceChildren();
    const query=$('library-search').value.trim().toLocaleLowerCase();
    const visible=entries.filter(e=>(e.title+' '+e.path).toLocaleLowerCase().includes(query));
    visible.sort($('library-sort').value==='name'?(a,b)=>a.title.localeCompare(b.title,'zh-CN',{numeric:true}):(a,b)=>b.modified-a.modified || a.path.localeCompare(b.path));
    $('library-count').textContent=query?`${visible.length} / ${entries.length}`:String(entries.length);
    if(!visible.length){const empty=document.createElement('p');empty.className='library-empty';empty.textContent=query?'没有匹配的 PDF。':root?'此目录及子目录中还没有 PDF。':'选择目录后显示 PDF 索引。';$('library-list').append(empty);}
    for(const entry of visible) {
      const row=document.createElement('div');row.className='library-entry';row.dataset.kind=entry.kind;row.dataset.path=entry.path;
      const info=document.createElement('div'),title=document.createElement('button'),location=document.createElement('span'),meta=document.createElement('span');
      title.className='library-file-title';title.textContent=entry.title;title.title=entry.path;
      location.className='library-path';location.textContent=entry.path;
      location.hidden=entry.path===entry.title;
      meta.textContent=(entry.kind==='archive'?`已译 ${entry.index.translatedPages} / ${entry.index.totalPages} 页`:`PDF · ${(entry.size/1024/1024).toFixed(1)} MB`)+` · ${new Date(entry.modified).toLocaleString()}`;info.append(title,location,meta);
      const button=document.createElement('button');button.textContent='打开';button.disabled=working;
      button.onclick=title.onclick=()=>openEntry(entry);row.append(info,button);$('library-list').append(row);
    }
    navigation();controls();
  }
  async function refresh() {
    entries=[];folders=[];$('library-scan-note').textContent='';renderIndex();
    if(!root || !await permitted())return;
    const controller=new AbortController();scan=controller;$('library-scan-note').textContent='正在扫描目录…';
    try {
      const result=await indexPdfDirectory(root,{signal:controller.signal});entries=result.entries;folders=result.folders;
      $('library-scan-note').textContent=[result.skipped?`${result.skipped} 个文件或目录无法读取`:null,result.truncated?'目录较大，索引未全部展开；可选择更小的子目录':null].filter(Boolean).join('；');
      renderIndex();
    } finally {if(scan===controller)scan=null;}
  }
  const remembered=rememberedDirectory().then(async handle=>{root=handle||null;working=true;controls();try{await refresh();if(root)message($('library-connect').hidden?'点击左侧论文继续阅读。':'请点击“本地资料 / 保存”连接已记住的根目录。');}finally{working=false;controls();}}).catch(error=>message(error.message,true));
  $('library-open').onclick=async()=>{
    if(dialog.open || working)return;
    dialog.showModal();working=true;controls();await remembered;
    try{await refresh();message(root?'点击目录中的文件继续阅读。':'选择一个本地目录查看 PDF，或保存论文、译文和笔记。');}
    catch(error){message(error.message,true);}
    finally{working=false;controls();}
  };
  $('library-close').onclick=()=>{if(scan){scan.abort();dialog.close();}else if(!working)dialog.close();};
  dialog.addEventListener('cancel',event=>{if(scan)scan.abort();else if(working)event.preventDefault();});
  $('library-choose').onclick=async()=>{
    if(working)return;working=true;controls();
    try {
      if(!window.showDirectoryPicker)throw new Error('当前浏览器不支持选择目录，请使用 Chrome 或 Edge');
      const selected=await window.showDirectoryPicker({id:'context-translate-library',mode:'read'});
      root=selected;savePath='default';currentPath='';expanded.clear();expandTo('default');$('library-search').value='';$('library-tree-search').value='';await rememberDirectory(root).catch(()=>{});await refresh();sidebar(true);message('根目录已连接，未指定保存位置时使用 default。');
    }catch(error){if(error.name!=='AbortError')message(error.message,true);}
    finally{working=false;controls();}
  };
  $('library-connect').onclick=async()=>{if(working)return;working=true;controls();try{if(await permitted(false,true)){await refresh();message('目录已连接');}else message('未获得目录访问权限，请重新选择或授权目录。',true);}catch(error){message(error.message,true);}finally{working=false;controls();}};
  $('library-search').oninput=renderIndex;$('library-sort').onchange=renderIndex;
  $('library-refresh').onclick=async()=>{if(working)return;working=true;controls();try{await refresh();message('目录索引已刷新');}catch(error){if(error.name!=='AbortError')message(error.message,true);}finally{working=false;controls();}};
  $('library-save').onclick=async()=>{
    if(working || !root)return;
    const destination=savePath;
    working=true;controls();
    try {
      if(!await permitted(true,true))throw new Error('未获得写入权限，文件尚未保存');
      message('正在准备保存…');
      const {snapshot,source,pdf}=await capture();
      const target=await resolveLibraryFolder(root,destination,{createDefault:true});
      const existing=entries.find(e=>e.kind==='archive' && e.path===currentPath && parentPath(e.path)===destination && e.index.documentId===snapshot.documentId)?.folder;
      const saved=await saveArchive(target,snapshot,source,folder=>exportReadingFiles(folder,snapshot,pdf,message),message,existing);
      if(currentId===snapshot.documentId){currentPath=(destination?destination+'/':'')+saved.folder.name;expandTo(destination);}
      message('已保存到本地 '+displayPath(destination)+'。点击导航中的论文可恢复译文、小结与笔记。');
    }catch(error){message('保存失败：'+(error.message||'请检查目录权限和可用空间'),true);}
    finally{await refresh().catch(()=>{});working=false;controls();}
  };
  function picker() {
    $('library-folder-path').textContent=displayPath(pendingPath);
    renderLibraryTree($('library-folder-tree'),{folders,selected:pendingPath,expanded:pickerExpanded,disabled:folderBusy,chooseFolder:path=>{pendingPath=path;picker();}});
    for(const id of ['library-folder-create','library-folder-confirm','library-folder-default','library-folder-close','library-folder-name'])$(id).disabled=folderBusy;
  }
  const folderMessage=(text,error=false)=>{$('library-folder-status').textContent=text;$('library-folder-status').classList.toggle('error',error);};
  $('library-pick-folder').onclick=()=>{
    if(working || !root)return;pendingPath=savePath;picker();folderMessage('在选中的文件夹内新建。更换保存位置会另存一份，原资料保留。');$('library-folder-dialog').showModal();
  };
  $('library-folder-close').onclick=()=>{if(!folderBusy)$('library-folder-dialog').close();};
  $('library-folder-dialog').addEventListener('cancel',event=>{if(folderBusy)event.preventDefault();});
  $('library-folder-default').onclick=()=>{pendingPath='default';picker();};
  $('library-folder-confirm').onclick=()=>{if(folderBusy)return;savePath=pendingPath;controls();$('library-folder-dialog').close();};
  $('library-folder-form').onsubmit=async event=>{
    event.preventDefault();if(folderBusy || working)return;folderBusy=true;working=true;picker();controls();
    try {
      const name=validateFolderName($('library-folder-name').value);
      if(!await permitted(true,true))throw new Error('未获得写入权限，无法新建文件夹');
      const parent=await resolveLibraryFolder(root,pendingPath,{createDefault:true});
      let exists=false;try{await parent.getDirectoryHandle(name);exists=true;}catch(error){if(error.name!=='NotFoundError')throw error;}
      if(exists)throw new Error('此名称已存在，请选择该文件夹或换一个名称');
      await parent.getDirectoryHandle(name,{create:true});
      pickerExpanded.add(pendingPath);pendingPath=(pendingPath?pendingPath+'/':'')+name;pickerExpanded.add(pendingPath);expandTo(pendingPath);
      $('library-folder-name').value='';await refresh();folderMessage('文件夹已创建，可以继续新建子文件夹。');
    }catch(error){folderMessage(error.message||'无法创建文件夹',true);}
    finally{working=false;folderBusy=false;controls();picker();}
  };
  $('library-toggle').onclick=()=>sidebar($('library-sidebar').hidden);
  $('library-sidebar-close').onclick=()=>sidebar(false);
  $('library-sidebar-choose').onclick=()=>$('library-choose').click();
  $('library-sidebar-refresh').onclick=()=>$('library-refresh').click();
  $('library-sidebar-save').onclick=()=>$('library-open').click();
  $('library-tree-search').oninput=navigation;
  sidebar(innerWidth>1100);navigation();controls();
  matchMedia('(max-width:1100px)').addEventListener('change',event=>{if(event.matches)sidebar(false);});
  window.addEventListener('beforeunload',event=>{if(working){event.preventDefault();event.returnValue='';}});
  return {update:controls,setDocument(id){currentId=id;currentPath='';savePath='default';navigation();controls();}};
}
