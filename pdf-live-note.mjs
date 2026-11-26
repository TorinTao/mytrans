import { marked } from './vendor/markdown/marked.mjs';
import DOMPurify from './vendor/markdown/purify.mjs';

const ALLOWED_TAGS=['p','br','hr','h1','h2','h3','h4','h5','h6','strong','b','em','i','del','s','blockquote','ul','ol','li','pre','code','a','img','table','thead','tbody','tr','th','td','input','div','span','u'];
const ALLOWED_ATTR=['href','src','alt','title','start','type','checked','disabled','align','class'];
const BLOCKS=new Set(['P','DIV','H1','H2','H3','H4','H5','H6','UL','OL','PRE','BLOCKQUOTE','TABLE','HR']);

function sanitize(markdown) {
  return DOMPurify.sanitize(marked.parse(markdown,{gfm:true,breaks:true}),{ALLOWED_TAGS,ALLOWED_ATTR,ALLOW_DATA_ATTR:false});
}
function escapeText(text) {
  return text.replace(/([\\`*_[\]<>])/g,'\\$1');
}
function fenceFor(text) {
  const runs=text.match(/`+/g)||[];let size=3;
  for(const run of runs)size=Math.max(size,run.length+1);
  return '`'.repeat(size);
}
function inline(node,inCode=false) {
  if(node.nodeType===3)return inCode?node.nodeValue:escapeText(node.nodeValue);
  if(node.nodeType!==1)return '';
  const tag=node.tagName;
  if(tag==='BR')return '\n';
  if(tag==='IMG')return `![${node.getAttribute('alt')||''}](${node.getAttribute('src')||''})`;
  if(tag==='INPUT')return '';
  const content=[...node.childNodes].map(child=>inline(child,inCode||tag==='CODE')).join('');
  if(tag==='STRONG'||tag==='B')return `**${content}**`;
  if(tag==='EM'||tag==='I')return `*${content}*`;
  if(tag==='DEL'||tag==='S'||tag==='STRIKE')return `~~${content}~~`;
  if(tag==='CODE') {
    if(node.parentElement?.tagName==='PRE')return node.textContent||'';
    const text=node.textContent||'',runs=text.match(/`+/g)||[];
    const tick='`'.repeat(Math.max(1,...runs.map(run=>run.length+1)));
    return `${tick}${text}${tick}`;
  }
  if(tag==='A') {
    const href=node.getAttribute('href')||'';
    return href?`[${content}](${href})`:content;
  }
  return content;
}
function inlineChildren(node) {return [...node.childNodes].map(child=>inline(child)).join('');}
function table(node) {
  const rows=[...node.querySelectorAll('tr')].map(row=>[...row.children].filter(cell=>cell.tagName==='TH'||cell.tagName==='TD').map(cell=>inlineChildren(cell).replace(/\|/g,'\\|').replace(/\n/g,'<br>').trim()));
  if(!rows.length)return '';
  const width=Math.max(...rows.map(row=>row.length));
  const line=row=>`| ${Array.from({length:width},(_,i)=>row[i]||'').join(' | ')} |`;
  return [line(rows[0]),`| ${Array(width).fill('---').join(' | ')} |`,...rows.slice(1).map(line)].join('\n');
}
function list(node,ordered,depth=0) {
  const items=[...node.children].filter(child=>child.tagName==='LI');
  return items.map((item,index)=>{
    let checkbox=null,content='',nested=[];
    for(const child of item.childNodes) {
      if(child.nodeType===1 && child.tagName==='INPUT') {checkbox=child;continue;}
      if(child.nodeType===1 && (child.tagName==='UL'||child.tagName==='OL')) {nested.push(list(child,child.tagName==='OL',depth+1));continue;}
      content+=inline(child);
    }
    const prefix=ordered?`${index+1}. `:'- ';
    const check=checkbox?`[${checkbox.checked?'x':' '}] `:'';
    const lines=content.trim().split('\n');
    let result=prefix+check+(lines.shift()||'');
    for(const line of lines)result+=`\n${' '.repeat(prefix.length)}${line}`;
    for(const block of nested)result+=`\n${block.split('\n').map(line=>'  '+line).join('\n')}`;
    return result;
  }).join('\n');
}
function block(node,out) {
  if(node.nodeType===3) {
    const text=node.nodeValue.replace(/\u00a0/g,' ');
    if(text.trim())out.push(escapeText(text.trim()));
    return;
  }
  if(node.nodeType!==1)return;
  const tag=node.tagName;
  if(/^H[1-6]$/.test(tag)) {
    const text=inlineChildren(node).trim();
    if(text)out.push(`${'#'.repeat(Number(tag[1]))} ${text}`);
    return;
  }
  if(tag==='P'||tag==='DIV') {
    if([...node.children].some(child=>BLOCKS.has(child.tagName))) {
      for(const child of node.childNodes)block(child,out);
      return;
    }
    const text=inlineChildren(node).trim();
    if(text)out.push(text);
    return;
  }
  if(tag==='UL'||tag==='OL') {const text=list(node,tag==='OL');if(text)out.push(text);return;}
  if(tag==='PRE') {
    const code=node.querySelector('code'),text=(code||node).textContent||'';
    const language=(code?.className.match(/(?:language-|lang-)([\w-]+)/)||[])[1]||'';
    const fence=fenceFor(text);
    out.push(`${fence}${language}\n${text.replace(/\n$/,'')}\n${fence}`);
    return;
  }
  if(tag==='BLOCKQUOTE') {
    const inner=[];for(const child of node.childNodes)block(child,inner);
    if(inner.length)out.push(inner.join('\n\n').split('\n').map(line=>`> ${line}`).join('\n'));
    return;
  }
  if(tag==='TABLE') {const text=table(node);if(text)out.push(text);return;}
  if(tag==='HR') {out.push('---');return;}
  if(tag==='BR')return;
  if(BLOCKS.has(tag)) {for(const child of node.childNodes)block(child,out);return;}
  const text=inlineChildren(node).trim();
  if(text)out.push(text);
}
export function bindNoteToolbar(root,live) {
  const labels={bold:'粗体',italic:'斜体',heading:'标题',list:'列表',quote:'引用',code:'代码块'};
  for(const button of root.querySelectorAll('button[data-command]')) {
    if(!button.getAttribute('aria-label'))button.setAttribute('aria-label',labels[button.dataset.command]||button.title);
    if(!button.title)button.title=button.getAttribute('aria-label');
  }
  root.addEventListener('mousedown',event=>{
    if(event.target.closest('button[data-command]'))event.preventDefault();
  });
  root.addEventListener('click',event=>{
    const button=event.target.closest('button[data-command]');
    if(!button)return;
    event.preventDefault();
    live.format(button.dataset.command);
  });
}
export function htmlToMarkdown(root) {
  const out=[];
  for(const child of root.childNodes)block(child,out);
  return out.join('\n\n').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim()+'\n';
}

export function createLiveNote({source,target,onChange=()=>{},placeholder='写下想法、疑问或阅读要点…'}) {
  let mode='live';
  target.classList.add('note-markdown','note-live');
  target.dataset.placeholder=placeholder;
  target.setAttribute('role','textbox');
  target.setAttribute('aria-multiline','true');
  target.setAttribute('aria-placeholder',placeholder);
  const paint=markdown=>{
    target.innerHTML=markdown.trim()?sanitize(markdown):'';
    target.classList.toggle('is-empty',!markdown.trim());
    for(const link of target.querySelectorAll('a')) {link.target='_blank';link.rel='noopener noreferrer';}
    for(const image of target.querySelectorAll('img')) {image.loading='lazy';image.referrerPolicy='no-referrer';}
    for(const input of target.querySelectorAll('input')) {input.type='checkbox';input.disabled=true;}
  };
  const sync=()=>{
    const markdown=htmlToMarkdown(target);
    source.value=markdown;
    target.classList.toggle('is-empty',!markdown.trim());
    onChange(markdown);
    return markdown;
  };
  target.addEventListener('input',()=>{if(mode==='live')sync();});
  source.addEventListener('input',()=>{
    paint(source.value);
    onChange(source.value);
  });
  const empty=()=>!target.textContent.replace(/\u200b/g,'').trim();
  const isMarkdownBlock=text=>!!text && /\n/.test(text) && /(^|\n)\s*(#{1,6} |[-*+] |\d+\. |> |```)/.test(text);
  const caretAtEnd=()=>{
    const range=document.createRange();range.selectNodeContents(target);range.collapse(false);
    const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
  };
  target.addEventListener('beforeinput',event=>{
    if(event.inputType==='insertFromPaste' || event.inputType==='insertFromDrop')return;
    const text=event.data;
    if(!empty() || !isMarkdownBlock(text))return;
    event.preventDefault();
    source.value=text;
    paint(text);
    onChange(text);
    caretAtEnd();
  });
  target.addEventListener('paste',event=>{
    const text=event.clipboardData?.getData('text/plain');
    event.preventDefault();
    if(!text)return;
    if(empty() && isMarkdownBlock(text)) {
      source.value=text;
      paint(text);
      onChange(text);
      caretAtEnd();
      return;
    }
    document.execCommand('insertText',false,text);
  });
  target.addEventListener('drop',event=>{
    event.preventDefault();
    const text=event.dataTransfer?.getData('text/plain');
    if(text)document.execCommand('insertText',false,text);
  });
  target.addEventListener('click',event=>{
    const link=event.target.closest('a');
    if(link && target.isContentEditable && !event.ctrlKey && !event.metaKey)event.preventDefault();
  });
  return {
    element:target,
    source,
    get value(){return source.value;},
    setValue(markdown,{focus=false}={}) {
      source.value=markdown||'';
      paint(source.value);
      if(focus)this.focus();
    },
    setMode(next) {
      if(next===mode)return;
      if(mode==='live')source.value=htmlToMarkdown(target);
      mode=next;
      target.hidden=mode==='source';
      source.hidden=mode!=='source';
      if(mode==='live')paint(source.value);
      else target.innerHTML='';
      if(mode==='source')source.focus({preventScroll:true});
      else {target.focus({preventScroll:true});caretAtEnd();}
    },
    get mode(){return mode;},
    setEditable(editable) {
      target.contentEditable=String(!!editable);
      target.spellcheck=!!editable;
      target.setAttribute('aria-readonly',String(!editable));
    },
    focus() {(mode==='source'?source:target).focus({preventScroll:true});},
    sync,
    format(command) {
      target.focus({preventScroll:true});
      const block=()=>{
        let node=getSelection()?.anchorNode;
        if(node?.nodeType===3)node=node.parentElement;
        return node?.closest?.('h1,h2,h3,h4,h5,h6,p,div,blockquote,li,pre')||null;
      };
      if(command==='bold')document.execCommand('bold');
      else if(command==='italic')document.execCommand('italic');
      else if(command==='heading')document.execCommand('formatBlock',false,/^H[1-6]$/.test(block()?.tagName)?'p':'h2');
      else if(command==='paragraph')document.execCommand('formatBlock',false,'p');
      else if(command==='quote')document.execCommand('formatBlock',false,block()?.closest('blockquote')?'p':'blockquote');
      else if(command==='list')document.execCommand('insertUnorderedList');
      else if(command==='code')document.execCommand('formatBlock',false,block()?.closest('pre')?'p':'pre');
      else return;
      sync();
    }
  };
}
