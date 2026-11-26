// Native details/summary retain keyboard-accessible folder expansion. No paths
// from the filesystem are interpolated into HTML.
export function renderLibraryTree(host,{folders=[],entries=[],rootName='root',selected='',currentPath='',query='',chooseFolder,onOpen,onToggle,onMenu,onCreateFolder,onEditSubmit,onEditCancel,editing=null,expanded=new Set(['','default']),disabled=false}) {
  const nodes=new Map();
  const node=path=>{
    if(nodes.has(path))return nodes.get(path);
    const value={path,name:path.split('/').at(-1)||rootName,folders:[],files:[]};nodes.set(path,value);
    if(path)node(path.includes('/')?path.slice(0,path.lastIndexOf('/')):'').folders.push(value);
    return value;
  };
  node('');
  for(const folder of folders)node(folder.path);
  const needle=query.trim().toLocaleLowerCase();
  for(const entry of entries) {
    if(needle && !(entry.title+' '+entry.path).toLocaleLowerCase().includes(needle))continue;
    const parent=entry.path.includes('/')?entry.path.slice(0,entry.path.lastIndexOf('/')):'';
    node(parent).files.push(entry);
  }
  const visible=n=>!needle || n.files.length || n.folders.some(visible) || n.path.toLocaleLowerCase().includes(needle);
  function inlineInput(value,placeholder,label) {
    const wrap=document.createElement('span');wrap.className='library-tree-inline-wrap';
    const input=document.createElement('input');
    input.className='library-tree-inline';input.value=value;input.placeholder=placeholder;input.maxLength=80;input.spellcheck=false;input.setAttribute('aria-label',label);input.setAttribute('enterkeyhint','done');
    let finished=false;
    const finish=async()=>{
      if(finished)return;finished=true;input.disabled=true;
      try {
        const accepted=await onEditSubmit?.(editing,input.value);
        if(accepted===false&&input.isConnected){finished=false;input.disabled=false;input.focus();}
      }catch {if(input.isConnected){finished=false;input.disabled=false;input.focus();}}
    };
    const cancel=()=>{if(finished)return;finished=true;onEditCancel?.(editing);};
    const button=(label,title,action)=>{
      const control=document.createElement('button');control.type='button';control.className='library-tree-inline-control';control.textContent=label;control.title=title;control.setAttribute('aria-label',title);
      control.addEventListener('pointerdown',event=>{event.preventDefault();event.stopPropagation();});
      control.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();action();});
      return control;
    };
    input.addEventListener('input',()=>{if(editing){editing.value=input.value;editing.error='';}input.closest('details')?.querySelector('.library-tree-inline-error')?.remove();});
    input.addEventListener('keydown',event=>{
      if(event.isComposing || event.keyCode===229)return;
      if(event.key==='Enter'){event.preventDefault();event.stopPropagation();void finish();}
      else if(event.key==='Escape'){event.preventDefault();event.stopPropagation();cancel();}
    });
    input.addEventListener('blur',()=>{if(!finished)void finish();});
    input.addEventListener('pointerdown',event=>event.stopPropagation());
    input.addEventListener('click',event=>event.stopPropagation());
    wrap.append(input,button('✓','新建或确认（Enter）',()=>void finish()),button('×','取消（Esc）',cancel));
    return wrap;
  }
  function actions(path) {
    const box=document.createElement('span');box.className='library-tree-actions';
    const add=(action,label,title)=>{
      const button=document.createElement('button');button.type='button';button.className='library-tree-action';button.dataset.treeAction=action;button.textContent=label;button.title=title;button.setAttribute('aria-label',title);button.disabled=disabled;
      button.addEventListener('pointerdown',event=>event.stopPropagation());
      button.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();if(action==='new-folder')onCreateFolder?.(path);else onMenu?.({type:'folder',path},button);});
      box.append(button);
    };
    if(onCreateFolder)add('new-folder','+','新建文件夹');
    if(onMenu && path)add('menu','⋯','更多操作');
    return box.children.length?box:null;
  }
  const render=n=>{
    const details=document.createElement('details');details.className='library-tree-folder';details.dataset.path=n.path;
    details.open=!!needle || expanded.has(n.path) || (chooseFolder && (selected===n.path || selected.startsWith(n.path+'/')));
    const summary=document.createElement('summary');summary.dataset.treePath=n.path;summary.dataset.treeType='folder';summary.title=n.path?'root/'+n.path:'root';
    const renaming=editing?.mode==='rename' && editing.path===n.path;
    if(renaming) {
      summary.append(inlineInput(editing.value,n.name,'重命名文件夹'));
    } else {
      const label=document.createElement(chooseFolder?'button':'span');label.className='library-tree-folder-name';label.textContent=n.name;label.title=n.path?'root/'+n.path:'root';
      if(chooseFolder) {label.type='button';label.disabled=disabled;label.dataset.folderPath=n.path;label.setAttribute('aria-pressed',String(selected===n.path));label.onclick=event=>{event.preventDefault();event.stopPropagation();chooseFolder(n.path);};}
      summary.append(label);
      if(!chooseFolder) {
        const box=actions(n.path);if(box)summary.append(box);
      }
    }
    details.append(summary);
    if(editing?.mode==='create' && editing.parentPath===n.path) {
      const row=document.createElement('div');row.className='library-tree-inline-row';
      row.append(inlineInput(editing.value,'文件夹名称，Enter 新建','新建文件夹'));
      details.append(row);
    }
    if((editing?.mode==='create' && editing.parentPath===n.path) || renaming) {
      if(editing.error) {
        const error=document.createElement('p');error.className='library-tree-inline-error';error.setAttribute('role','alert');error.textContent=editing.error;
        details.append(error);
      }
    }
    details.addEventListener('toggle',()=>{if(details.open)expanded.add(n.path);else expanded.delete(n.path);onToggle?.();});
    for(const child of n.folders.sort((a,b)=>a.path==='default'?-1:b.path==='default'?1:a.name.localeCompare(b.name,'zh-CN',{numeric:true})))if(visible(child))details.append(render(child));
    if(!chooseFolder)for(const entry of n.files.sort((a,b)=>a.title.localeCompare(b.title,'zh-CN',{numeric:true}))) {
      const button=document.createElement('button');button.type='button';button.className='library-tree-file';button.dataset.path=entry.path;button.dataset.kind=entry.kind;button.disabled=disabled;
      button.title=entry.title+'\nroot/'+entry.path;button.setAttribute('aria-current',String(currentPath===entry.path));
      const title=document.createElement('span');title.textContent=entry.title;
      const meta=document.createElement('small');meta.textContent=entry.kind==='archive'?'译文 · 全文小结 · 笔记':'PDF';
      button.append(title,meta);button.onclick=()=>onOpen(entry);details.append(button);
    }
    return details;
  };
  host.replaceChildren(render(nodes.get('')));
  if(needle && !nodes.get('').folders.some(visible) && !nodes.get('').files.length) {const empty=document.createElement('p');empty.className='library-empty';empty.textContent='没有匹配的文件';host.append(empty);}
  if(editing) queueMicrotask(()=>{const input=host.querySelector('.library-tree-inline');input?.focus();input?.select();});
}

export function validateFolderName(name) {
  const value=name.trim();
  if(!value || value.length>80 || /[<>:"/\\|?*\u0000-\u001f]/.test(value) || /[. ]$/.test(value) || /^\.{1,2}$/.test(value) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value))throw new Error('请输入有效的文件夹名称，不含斜杠或特殊字符（最多 80 字）');
  return value;
}

export async function resolveLibraryFolder(root,path,{createDefault=false}={}) {
  if(!path)return root;
  const parts=path.split('/');let folder=root;
  for(const name of parts) {
    if(!name || name==='.' || name==='..' || /[\\\u0000]/.test(name))throw new Error('保存路径无效');
    folder=await folder.getDirectoryHandle(name,{create:createDefault && parts.length===1 && name==='default'});
  }
  return folder;
}
