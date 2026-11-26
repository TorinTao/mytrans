// Native details/summary retain keyboard-accessible folder expansion. No paths
// from the filesystem are interpolated into HTML.
export function renderLibraryTree(host,{folders=[],entries=[],rootName='root',selected='',currentPath='',query='',chooseFolder,onOpen,onToggle,expanded=new Set(['','default']),disabled=false}) {
  const nodes=new Map();
  const node=path=>{
    if(nodes.has(path))return nodes.get(path);
    const value={path,name:path.split('/').at(-1)||rootName,folders:[],files:[]};nodes.set(path,value);
    if(path)node(path.includes('/')?path.slice(0,path.lastIndexOf('/')):'').folders.push(value);
    return value;
  };
  node('');node('default');
  for(const folder of folders)node(folder.path);
  const needle=query.trim().toLocaleLowerCase();
  for(const entry of entries) {
    if(needle && !(entry.title+' '+entry.path).toLocaleLowerCase().includes(needle))continue;
    const parent=entry.path.includes('/')?entry.path.slice(0,entry.path.lastIndexOf('/')):'';
    node(parent).files.push(entry);
  }
  const visible=n=>!needle || n.files.length || n.folders.some(visible) || n.path.toLocaleLowerCase().includes(needle);
  const render=n=>{
    const details=document.createElement('details');details.className='library-tree-folder';details.dataset.path=n.path;
    details.open=!!needle || expanded.has(n.path) || (chooseFolder && (selected===n.path || selected.startsWith(n.path+'/')));
    const summary=document.createElement('summary');
    const label=document.createElement(chooseFolder?'button':'span');label.className='library-tree-folder-name';label.textContent=n.name;label.title=n.path?'root/'+n.path:'root';
    if(chooseFolder) {label.type='button';label.disabled=disabled;label.dataset.folderPath=n.path;label.setAttribute('aria-pressed',String(selected===n.path));label.onclick=event=>{event.preventDefault();event.stopPropagation();chooseFolder(n.path);};}
    summary.append(label);details.append(summary);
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
