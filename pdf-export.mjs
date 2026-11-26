import { PDFDocument } from './vendor/pdf-lib/pdf-lib.mjs';
import { writeFile } from './pdf-archive-store.mjs';
import { renderNoteMarkdown } from './pdf-notes.mjs';

const escape=text=>String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const blobOf=(canvas,type='image/png',quality)=>new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('无法生成页面图像')),type,quality));
function crop(canvas,box,scale) {
  const result=document.createElement('canvas');
  const x=Math.max(0,Math.floor(box.x*scale)),y=Math.max(0,Math.floor(box.y*scale));
  result.width=Math.max(1,Math.min(canvas.width-x,Math.ceil(box.w*scale)));result.height=Math.max(1,Math.min(canvas.height-y,Math.ceil(box.h*scale)));
  result.getContext('2d').drawImage(canvas,x,y,result.width,result.height,0,0,result.width,result.height);return result;
}
// Rasterize each laid-out page at 150 dpi so CJK text renders offline on every
// PDF viewer without shipping a large CJK font. HTML/Markdown retain text copy.
class PdfPages {
  constructor(pdf,title) {this.pdf=pdf;this.title=title;this.width=1240;this.height=1754;this.margin=88;this.bottom=1660;this.canvas=null;}
  async start(number,partial) {await this.flush();this.number=number;this.partial=partial;this.newPage();}
  newPage() {
    this.canvas=document.createElement('canvas');this.canvas.width=this.width;this.canvas.height=this.height;this.ctx=this.canvas.getContext('2d');
    this.ctx.fillStyle='#fff';this.ctx.fillRect(0,0,this.width,this.height);this.ctx.fillStyle='#777';this.ctx.font='18px sans-serif';this.ctx.textBaseline='top';
    this.ctx.fillText(this.title.slice(0,50),this.margin,38);this.ctx.fillText(`原文第 ${this.number} 页${this.partial?' · 未完成部分保留原文':''}`,this.margin,this.height-52);
    this.y=90;
  }
  async flush() {
    if(!this.canvas)return;
    const image=await this.pdf.embedJpg(await (await blobOf(this.canvas,'image/jpeg',.94)).arrayBuffer());
    const page=this.pdf.addPage([595.28,841.89]);page.drawImage(image,{x:0,y:0,width:595.28,height:841.89});
    this.canvas.width=1;this.canvas.height=1;this.canvas=null;
  }
  async room(height) {if(this.y+height>this.bottom){await this.flush();this.newPage();}}
  async image(canvas) {
    const scale=Math.min(1.2,(this.width-this.margin*2)/canvas.width,(this.bottom-100)/canvas.height);
    const w=canvas.width*scale,h=canvas.height*scale;await this.room(h+24);
    this.ctx.drawImage(canvas,(this.width-w)/2,this.y,w,h);this.y+=h+26;
  }
  async paragraph(text,role,maths=new Map()) {
    const fontSize=role==='title'?34:role==='heading'?28:24,weight=role==='paragraph'?'400':'600';
    const font=`${weight} ${fontSize}px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`;
    const max=this.width-2*this.margin;
    let line=[],width=0,lineHeight=fontSize*1.65;
    const flush=async()=>{
      if(!line.length)return;await this.room(lineHeight);
      this.ctx.font=font;this.ctx.fillStyle='#25212a';this.ctx.textBaseline='top';let x=this.margin;
      for(const item of line) {if(item.image)this.ctx.drawImage(item.image,x,this.y+(lineHeight-item.h)/2,item.w,item.h);else this.ctx.fillText(item.text,x,this.y+(lineHeight-fontSize)/2);x+=item.w;}
      this.y+=lineHeight;line=[];width=0;lineHeight=fontSize*1.65;
    };
    const add=async item=>{if(width+item.w>max && line.length)await flush();line.push(item);width+=item.w;lineHeight=Math.max(lineHeight,item.h+6);};
    for(const token of text.match(/⟦M\d+⟧|\r?\n|[A-Za-z0-9]+(?:[.,'-][A-Za-z0-9]+)*|[^\S\n]+|./gu)||[]) {
      if(token==='\n' || token==='\r\n'){await flush();continue;}
      if(maths.has(token)) {
        const image=maths.get(token),h=Math.min(fontSize*2.1,image.height*1.2),w=Math.min(max,image.width*h/image.height);await add({image,w,h});continue;
      }
      this.ctx.font=font;const w=this.ctx.measureText(token).width;
      if(w>max) {for(const char of token){this.ctx.font=font;await add({text:char,w:this.ctx.measureText(char).width,h:fontSize});}}
      else if(line.length || token.trim())await add({text:token,w,h:fontSize});
    }
    await flush();this.y+=role==='heading'?12:22;
  }
}
export async function exportReadingFiles(folder,snapshot,sourcePdf,onProgress=()=>{}) {
  const pdf=await PDFDocument.create();pdf.setTitle(snapshot.title+' · 译文');pdf.setCreator('Context Translate');
  const pages=new PdfPages(pdf,snapshot.title),assets=await folder.getDirectoryHandle('图像',{create:true});
  const completed=snapshot.pages.filter(p=>p.complete).length;
  const html=[`<h1>${escape(snapshot.title)}</h1><p class="meta">已完成 ${completed} / ${snapshot.totalPages} 页；未完成部分保留原文。</p>`];
  const markdown=[`# ${snapshot.title}\n\n已完成 ${completed} / ${snapshot.totalPages} 页；未完成部分保留原文。`];
  if(snapshot.summary?.trim()) {
    const host=document.createElement('div');renderNoteMarkdown(snapshot.summary,host);
    html.push(`<aside class="document-summary"><h2>全文小结</h2>${host.innerHTML}</aside>`);
    markdown.push(`## 全文小结\n\n${snapshot.summary}`);
  }
  const saved=new Map(snapshot.pages.map(p=>[p.number,p]));
  for(let number=1;number<=snapshot.totalPages;number++) {
    onProgress(`正在导出第 ${number} / ${snapshot.totalPages} 页…`);
    const page=await sourcePdf.getPage(number),viewport=page.getViewport({scale:2});
    const canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
    await page.render({canvasContext:canvas.getContext('2d'),viewport,annotationMode:0}).promise;
    const record=saved.get(number);await pages.start(number,!record?.complete);
    html.push(`<section><h2>第 ${number} 页${record?.complete?'':' · 未完成部分保留原文'}</h2>`);markdown.push(`\n## 第 ${number} 页${record?.complete?'':' · 未完成部分保留原文'}`);
    let assetIndex=0;
    const asset=async image=>{
      const name=`p${number}-${assetIndex++}.png`;await writeFile(assets,name,await blobOf(image));
      return {html:`<img src="图像/${name}" alt="原文保留区域">`,md:`![原文保留区域](图像/${name})`};
    };
    let supplementsRendered=false;
    const renderSupplements=async()=>{
      if(supplementsRendered || !record?.layout.supplements?.length || !Object.keys(record.translations).length)return;
      supplementsRendered=true;
      html.push('<details><summary>作者、注释与页脚</summary>');markdown.push('\n### 作者、注释与页脚');
      for(const box of record.layout.supplements){const image=crop(canvas,box,2),a=await asset(image);html.push(a.html);markdown.push(a.md);await pages.image(image);image.width=image.height=1;}html.push('</details>');
    };
    if(!record || !Object.keys(record.translations).length) {
      const a=await asset(canvas);html.push(a.html);markdown.push(a.md);await pages.image(canvas);
    } else for(const block of record.layout.blocks) {
      const translated=block.kind==='text'?record.translations[block.id]:null;
      if(!translated) {
        const image=crop(canvas,block,2),a=await asset(image);html.push(a.html);markdown.push(a.md);await pages.image(image);image.width=image.height=1;
      } else {
        let end=0,h='',md='';const maths=new Map();
        for(const match of translated.matchAll(/⟦M\d+⟧/g)) {
          h+=escape(translated.slice(end,match.index));md+=translated.slice(end,match.index);
          const box=block.maths.find(m=>m.token===match[0]);
          if(!box)throw new Error('公式位置缺失，无法导出此页');
          const image=crop(canvas,box,2),a=await asset(image);maths.set(match[0],image);
          h+=a.html.replace('<img','<img class="math"');md+=a.md;end=match.index+match[0].length;
        }
        h+=escape(translated.slice(end));md+=translated.slice(end);
        const tag=block.role==='title'?'h1':block.role==='heading'?'h3':'p';html.push(`<${tag}>${h}</${tag}>`);markdown.push((tag==='h1'?'### ':tag==='h3'?'#### ':'')+md);
        await pages.paragraph(translated,block.role,maths);for(const image of maths.values())image.width=image.height=1;
      }
      if(number===1 && block.role==='title')await renderSupplements();
    }
    await renderSupplements();
    html.push('</section>');canvas.width=canvas.height=1;
    await new Promise(resolve=>setTimeout(resolve,0));
  }
  await pages.flush();onProgress('正在生成译文文件…');
  await writeFile(folder,'译文.pdf',await pdf.save());
  await writeFile(folder,'译文.md',markdown.join('\n\n'));
  await writeFile(folder,'译文.html',`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(snapshot.title)} · 译文</title><style>body{max-width:820px;margin:40px auto;padding:0 24px;color:#28232b;font:16px/1.9 system-ui,sans-serif}p{white-space:pre-wrap}h1,h2,h3{line-height:1.5}section{border-top:1px solid #efdce8;margin-top:40px;padding-top:16px}img{display:block;max-width:100%;height:auto;margin:20px auto}.math{display:inline-block;vertical-align:middle;height:1.4em;width:auto;margin:0 2px}.meta,summary{color:#807780}aside{background:#fff8fc;padding:16px}@media print{section{break-before:page}body{margin:0}}</style>${html.join('\n')}</html>`);
  const full=snapshot.notes.find(n=>n.kind==='document');
  const notes=[`# ${snapshot.title} · 笔记\n`,full?.markdown||'（暂无全文笔记）','\n## 页内光点笔记'];
  for(const note of snapshot.notes.filter(n=>n.kind!=='document').sort((a,b)=>a.page-b.page || a.y-b.y))notes.push(`### 第 ${note.page} 页 · ${{red:'红色',yellow:'黄色',green:'绿色'}[note.color]}\n\n位置：横向 ${(note.x*100).toFixed(1)}%，纵向 ${(note.y*100).toFixed(1)}%\n\n${note.markdown||'（空白笔记）'}`);
  await writeFile(folder,'笔记.md',notes.join('\n\n'));
}
