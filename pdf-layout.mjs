/* Conservative PDF layout analysis. Unknown regions stay as original pixels. */
export const intersects = (a, b, pad = 0) => a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;
const union = (a, b) => ({ x: Math.min(a.x,b.x), y: Math.min(a.y,b.y), w: Math.max(a.x+a.w,b.x+b.w)-Math.min(a.x,b.x), h: Math.max(a.y+a.h,b.y+b.h)-Math.min(a.y,b.y) });
export function mergeRegions(regions, pad = 3) {
  const out = [];
  for (const region of regions) {
    let box = { ...region };
    for (let i = 0; i < out.length;) {
      if (intersects(box, out[i], pad)) { box = union(box, out.splice(i, 1)[0]); i = 0; }
      else i++;
    }
    out.push(box);
  }
  return out;
}

export function graphicsRegions(operatorList, viewport, lib) {
  const { OPS, Util } = lib;
  let matrix = [1,0,0,1,0,0], path = null;
  const stack = [], boxes = [], rules = [];
  const transformBox = (rect, m = matrix) => {
    const t = Util.transform(viewport.transform, m);
    const p = [[rect[0],rect[1]],[rect[2],rect[1]],[rect[0],rect[3]],[rect[2],rect[3]]].map(v => Util.applyTransform(v,t));
    const xs = p.map(v=>v[0]), ys = p.map(v=>v[1]);
    return { x:Math.min(...xs), y:Math.min(...ys), w:Math.max(...xs)-Math.min(...xs), h:Math.max(...ys)-Math.min(...ys) };
  };
  const add = (box, image = false) => {
    if (!box || !Object.values(box).every(Number.isFinite)) return;
    // Clipped backgrounds can report a transform far outside the visible page.
    // Keeping them would crop the header and body text along with a figure.
    if (box.x < -8 || box.y < -8 || box.x + box.w > viewport.width + 8 || box.y + box.h > viewport.height + 8) return;
    // Ignore page backgrounds and tiny punctuation-like paths.
    if (!image && box.w > viewport.width * .94 && box.h > viewport.height * .94) return;
    if (!image && box.h <= 5 && box.w >= Math.max(16,box.h*12)) { rules.push({...box,kind:'rule'});return; }
    if (box.w >= 16 || box.h >= 16) boxes.push({ x:box.x-2,y:box.y-2,w:box.w+4,h:box.h+4 });
  };
  const paints = new Set([OPS.stroke,OPS.closeStroke,OPS.fill,OPS.eoFill,OPS.fillStroke,OPS.eoFillStroke,OPS.closeFillStroke,OPS.closeEOFillStroke]);
  for (let i=0; i<operatorList.fnArray.length; i++) {
    const fn=operatorList.fnArray[i], args=operatorList.argsArray[i];
    if (fn === OPS.save) stack.push(matrix.slice());
    else if (fn === OPS.restore) matrix=stack.pop() || [1,0,0,1,0,0];
    else if (fn === OPS.transform) matrix=Util.transform(matrix,args);
    else if (fn === OPS.paintFormXObjectBegin) { stack.push(matrix.slice()); if (args[0]) matrix=Util.transform(matrix,args[0]); }
    else if (fn === OPS.paintFormXObjectEnd) matrix=stack.pop() || [1,0,0,1,0,0];
    else if (fn === OPS.constructPath && args[2]) { const box=transformBox(args[2]); path=path?union(path,box):box; }
    else if (paints.has(fn)) { add(path); path=null; }
    else if (fn === OPS.endPath) path=null;
    else if ([OPS.paintImageXObject,OPS.paintInlineImageXObject,OPS.paintImageMaskXObject,OPS.paintSolidColorImageMask].includes(fn)) add(transformBox([0,0,1,1]),true);
    else if (fn === OPS.paintImageXObjectRepeat) {
      const positions=args[3];
      for (let j=0;j<positions.length;j+=2) add(transformBox([0,0,1,1],Util.transform(matrix,[args[1],0,0,args[2],positions[j],positions[j+1]])),true);
    }
    else if (fn === OPS.paintImageMaskXObjectRepeat) {
      const positions=args[5];
      for(let j=0;j<positions.length;j+=2) add(transformBox([0,0,1,1],Util.transform(matrix,[args[1],args[2],args[3],args[4],positions[j],positions[j+1]])),true);
    }
  }
  // Connect table rules and neighboring strokes before testing text intersections.
  return [...mergeRegions(boxes, 12).map(b=>({x:b.x-8,y:b.y-12,w:b.w+16,h:b.h+22})),...rules];
}

export function analyzeLayout(content, viewport, graphics, fontName = () => '', options = {}) {
  if (viewport.rotation % 180 !== 0) return { blocks:[{kind:'original',x:0,y:0,w:viewport.width,h:viewport.height}], text:'' };
  const items = content.items.filter(i=>i.str?.trim()).map(i=>{
    // viewport rotation is 0/180 here; use the complete affine transform.
    const [a,b,c,d,e,f] = viewport.transform;
    const x=a*i.transform[4]+c*i.transform[5]+e, baseline=b*i.transform[4]+d*i.transform[5]+f;
    const h=Math.hypot(i.transform[2],i.transform[3])*viewport.scale || i.height*viewport.scale;
    const ascent=content.styles[i.fontName]?.ascent ?? .85;
    return {x,y:baseline-h*ascent,w:Math.abs(i.width*viewport.scale),h,baseline,text:i.str,font:fontName(i.fontName), rotated:Math.abs(i.transform[1])>.01 || Math.abs(i.transform[2])>.01};
  }).filter(i=>i.h>0 && Number.isFinite(i.x+i.y+i.w+i.h));
  if (!items.length || viewport.rotation !== 0) return {blocks:[{kind:'original',x:0,y:0,w:viewport.width,h:viewport.height}],text:''};
  const sizes=new Map();
  for(const i of items.filter(i=>!i.rotated && i.y>viewport.height*.3 && i.y<viewport.height*.85)) {
    const size=Math.round(i.h*2)/2;sizes.set(size,(sizes.get(size)||0)+i.text.length);
  }
  const bodySize=[...sizes].sort((a,b)=>b[1]-a[1])[0]?.[0] || 10;
  // A rotated arXiv stamp is a margin annotation, not a horizontal text box.
  const horizontal=items.filter(i=>!i.rotated);
  const rows=[];
  for(const item of horizontal.sort((a,b)=>a.baseline-b.baseline || a.x-b.x)) {
    let row=rows.findLast(r=>Math.abs(r.baseline-item.baseline)<Math.min(item.h*.28,3));
    if (!row) { row={baseline:item.baseline,items:[]};rows.push(row); }
    row.items.push(item);
  }
  const lines=[], tableRows=[];
  for (const row of rows) {
    let line=null, chunks=[];
    for (const item of row.items.sort((a,b)=>a.x-b.x)) {
      const gap = line ? item.x-line.x-line.w : 0;
      const crossesGutter = line && line.x < viewport.width*.48 && item.x >= viewport.width*.48 && gap > 8;
      if (!line || crossesGutter || gap>Math.max(14,item.h*1.5)) {
        line={...item,parts:[item]};chunks.push(line);
      } else {
        const gap=item.x-line.x-line.w;
        const box=union(line,item);
        line.text += (gap>item.h*.12?' ':'')+item.text;
        Object.assign(line,box);line.parts.push(item);
      }
    }
    // Multiple cells on the same baseline are not prose columns.
    if (chunks.length>=3) tableRows.push(chunks.reduce(union));
    lines.push(...chunks);
  }
  const abstract=lines.find(l=>/^abstract[.:]?$/i.test(l.text.trim()));
  const firstPage=options.pageNumber===1 || (options.pageNumber===undefined && !!abstract);
  const titles=firstPage && abstract ? lines.filter(l=>l.y<abstract.y && l.h>bodySize*1.3 && /[A-Za-z]{3}/.test(l.text) && !/@/.test(l.text)) : [];
  const rules=graphics.filter(g=>g.kind==='rule');
  const hasFootnoteMarker=line=>/^[*∗†‡\d]/.test(line.text.trim()) || horizontal.some(i=>/^[*∗†‡\d]{1,2}$/.test(i.text.trim()) && i.h<bodySize*.8 && Math.abs(i.baseline-line.baseline)<9 && i.x>=line.x-20 && i.x<=line.x+5);
  const footnoteRules=rules.filter(r=>r.y>viewport.height*.55 && r.w>viewport.width*.1 && r.w<viewport.width*.65 && lines.some(l=>l.y>r.y && l.y<r.y+30 && l.h<bodySize*.96 && hasFootnoteMarker(l) && ((l.text.match(/[A-Za-z]{2,}/g)||[]).length>=5 || /https?:\/\//.test(l.text))));
  const footnoteTop=footnoteRules.length?Math.min(...footnoteRules.map(r=>r.y)):viewport.height*.94;
  const footnoteColumn=line=>!footnoteRules.length || footnoteRules.some(r=>line.x<r.x+r.w && line.x+line.w>r.x);
  const tinyMarker=line=>/^[*∗†‡]$|^\d{1,2}$/.test(line.text.trim()) && line.h<bodySize*.8;
  const inlineMarker=line=>tinyMarker(line) && lines.some(other=>other!==line && other.h>=bodySize*.8 && other.y<=line.y+line.h && other.y+other.h>=line.y-1 && line.x>=other.x-1 && line.x<=other.x+other.w+4);
  const textHeight=line=>{const heights=line.parts.map(p=>p.h).sort((a,b)=>a-b);return heights[Math.floor((heights.length-1)/2)]||line.h;};
  for(const line of lines) {
    line.textHeight=textHeight(line);
    const numbered=line.text.match(/^(\d{1,2}(?:\.\d{1,2})?)\.?\s+[A-Z]/);
    const sectionLike=numbered && Number(numbered[1].split('.')[0])<=20 && line.text.split(/\s+/).length<13;
    const caption=/^(?:Figure|Table|Algorithm|Listing)\s+\d+[:.]/i.test(line.text.trim());
    const shortHeading=line.textHeight>bodySize*1.1 && line.text.split(/\s+/).length<15 && !caption && !/[.,;:]$/.test(line.text.trim());
    line.role=titles.includes(line)?'title':/^abstract[.:]?$/i.test(line.text.trim()) || sectionLike || shortHeading?'heading':'paragraph';
    line.inlineMarker=inlineMarker(line);
    line.supplement=(firstPage && abstract && line.y<abstract.y && line.role!=='title') || (line.y>=footnoteTop && footnoteColumn(line)) || line.y<20 || /@\S+\./.test(line.text) || line.inlineMarker;
  }
  const readingLines=lines.filter(l=>!l.supplement);
  const protectedBoxes=graphics.filter(g=>g.kind!=='rule');
  protectedBoxes.push(...tableRows.filter(r=>readingLines.some(l=>intersects(l,r))));
  // Horizontal rules alone are separators. Only rules enclosing data rows form a table.
  for(const top of rules) {
    const bottom=rules.filter(r=>r!==top && r.y>top.y+5 && r.y-top.y<160 && Math.abs(r.x-top.x)<12 && Math.abs(r.w-top.w)<30).sort((a,b)=>b.y-a.y)[0];
    if(!bottom) continue;
    const box=union(top,bottom);
    const inside=readingLines.filter(l=>l.y>top.y && l.y<bottom.y && l.x>=box.x-4 && l.x<box.x+box.w);
    if(inside.filter(l=>/\d/.test(l.text)).length>=2) protectedBoxes.push({x:box.x-3,y:box.y-3,w:box.w+6,h:box.h+6});
  }
  let mathId=0;
  const mathFont=i=>/CMMI|CMSY|CMEX|MSAM|MSBM|Math|Symbol|rsfs|cmmi|cmsy|cmex/i.test(i.font);
  const mathSymbol=t=>/[=∑∏∫√∞≤≥≠≈∂∇α-ωΑ-Ω]/u.test(t);
  for(const line of readingLines) {
    line.maths=[];
    if((line.text.match(/[A-Za-z]{2,}/g)||[]).length<4) continue;
    const flags=line.parts.map(i=>mathFont(i)||mathSymbol(i.text));
    // Include adjacent subscripts, scalar values and variable names in the same crop.
    for(let pass=0;pass<2;pass++) for(let i=0;i<flags.length;i++) {
      const part=line.parts[i];
      if((/^[\dA-Za-z.,()+−*/-]{1,4}$/.test(part.text.trim()) || /^[A-Za-z]+\($/.test(part.text.trim()) || part.h<line.h*.8) && (flags[i-1]||flags[i+1])) flags[i]=true;
    }
    if(!flags.some(Boolean) || line.parts.some((i,n)=>flags[n] && i.text.length>30)) continue;
    let text='';
    for(let i=0;i<line.parts.length;) {
      if(i && line.parts[i].x-line.parts[i-1].x-line.parts[i-1].w>line.h*.1) text+=' ';
      if(!flags[i]) { text+=line.parts[i++].text;continue; }
      let box={...line.parts[i++]};while(i<flags.length && flags[i]) box=union(box,line.parts[i++]);
      const token='⟦M'+mathId+++'⟧';
      line.maths.push({token,x:box.x-1,y:box.y-1,w:box.w+2,h:box.h+2});text+=token;
    }
    line.originalText=line.text;line.text=text;
  }
  const isProse=line=> {
    const t=line.text.trim();
    // Citation numbers are prose annotations, not evidence of a formula/table.
    // A wrapped last line can contain just one word followed by several references.
    const proseText=t.replace(/\[\s*\d+(?:\s*[,;–−-]\s*\d+)*\s*\]/g,'').trim();
    const words=proseText.match(/[A-Za-zÀ-ÖØ-öø-ÿ]{2,}/g)||[];
    if (line.parts.some(i=>i.rotated)) return false;
    if (!line.maths.length && line.parts.some(mathFont)) return false;
    if (mathSymbol(t)) return false;
    if(line.role==='title' || line.role==='heading') return true;
    // PDF text items may split ordinary words or linked citations into characters.
    // Count standalone symbols in the reconstructed prose, not PDF item fragments.
    if (!line.maths.length && words.length<4 && (proseText.match(/\b[A-Za-z0-9]\b/g)||[]).length>=4) return false;
    if (/^[\d\s.,%+−()/*:–-]+$/.test(t) || line.h<7) return false;
    if (line.y<22 || line.y>viewport.height-25) return false;
    const continuation=words.length<=1 && /[.!?]$/.test(t) && readingLines.some(other=>other!==line && other.y<line.y && line.y-other.y<20 && Math.abs(other.x-line.x)<18 && (other.text.match(/[A-Za-zÀ-ÖØ-öø-ÿ]{2,}/g)||[]).length>=4);
    const citationEnding=continuation && /^[.!?]$/.test(proseText) && proseText!==t;
    // A line directly under prose at the same column is a wrapped continuation.
    // This catches short author-year endings such as "et al., 2020)." that are
    // mostly punctuation and digits rather than letters.
    const followsProse=line.role==='paragraph' && readingLines.some(other=>other!==line && !other.maths?.length && other.y<line.y && line.y-(other.y+other.h)<Math.min(9,line.h*.45) && Math.abs(other.x-line.x)<18 && (other.text.match(/[A-Za-zÀ-ÖØ-öø-ÿ]{2,}/g)||[]).length>=4);
    const hyphenated=line.role==='paragraph' && /^[a-z][a-z-]*[:;]?$/.test(t) && readingLines.some(other=>other!==line && other.text.endsWith('-') && other.y<line.y && line.y-(other.y+other.h)<Math.min(9,line.h*.45) && Math.abs(other.x-line.x)<18);
    // Author-year citations and accented names have many punctuation/digit
    // characters, so a pure letter ratio undercounts otherwise ordinary prose.
    const citationDense=words.length>=4 && words.join('').length>=8;
    const letterRatio=words.join('').length / Math.max(1,proseText.length);
    return (citationEnding || hyphenated || ((words.length>=2 || continuation) && (letterRatio>.5 || citationDense || followsProse))) && line.w>20;
  };
  for(const line of readingLines) if (!isProse(line)) protectedBoxes.push({x:line.x-1,y:line.y-1,w:line.w+2,h:line.h+2});
  let protectedRegions=mergeRegions(protectedBoxes,3);
  // Absorb whole intersecting lines. Never translate half a formula or a diagram label.
  for (let pass=0;pass<2;pass++) {
    for(const line of readingLines) if(protectedRegions.some(b=>intersects(b,line))) protectedRegions.push({...line});
    protectedRegions=mergeRegions(protectedRegions,2);
  }
  const prose=readingLines.filter(l=>isProse(l) && !protectedRegions.some(b=>intersects(b,l)));
  const twoColumns=prose.filter(l=>l.x>viewport.width*.48).length>5 && prose.filter(l=>l.x<viewport.width*.3 && l.x+l.w<viewport.width*.56).length>5;
  const ordered=prose.sort((a,b)=> (twoColumns ? Number(a.x>viewport.width*.48)-Number(b.x>viewport.width*.48):0) || a.y-b.y || a.x-b.x);
  const paragraphs=[];
  for(const line of ordered) {
    const prev=paragraphs.at(-1);
    // Normal leading joins wrapped lines; the larger gap between paragraphs
    // must stay visible in the translation, even at small academic font sizes.
    const joinsPrevious=prev && line.y-(prev.y+prev.h)<Math.min(9,line.h*.45);
    if(prev && joinsPrevious && prev.role===line.role && line.role!=='heading' && (line.role==='title' || Math.abs(prev.x-line.x)<18) && line.y>=prev.y && prev.text.length<2400 && !protectedRegions.some(b=>intersects(b,union(prev,line)))) {
      const hyphen=prev.text.endsWith('-');
      const compound=hyphen && ((prev.text.match(/[A-Za-z]+(?:-[A-Za-z]+)+-$/)||[''])[0].match(/-/g)||[]).length>1;
      prev.text=(hyphen && !compound?prev.text.slice(0,-1):prev.text)+(hyphen?'':' ')+line.text;
      Object.assign(prev,union(prev,line));prev.maths.push(...line.maths);
    } else paragraphs.push({kind:'text',role:line.role,x:line.x,y:line.y,w:line.w,h:line.h,text:line.text,maths:[...line.maths]});
  }
  const blocks=[...paragraphs,...protectedRegions.map(b=>({kind:'original',x:Math.max(0,b.x),y:Math.max(0,b.y),w:Math.min(viewport.width-b.x,b.w),h:Math.min(viewport.height-b.y,b.h)}))];
  // Full-width figures divide reading into bands, each with left then right column.
  const barriers=blocks.filter(b=>twoColumns && b.w>viewport.width*.65 && b.h>18).sort((a,b)=>a.y-b.y);
  const band=b=>barriers.filter(r=>r!==b && r.y+r.h<=b.y+2).length*2+(barriers.includes(b)?1:0);
  blocks.sort((a,b)=>band(a)-band(b) || (twoColumns?Number(a.x>viewport.width*.48)-Number(b.x>viewport.width*.48):0) || a.y-b.y || a.x-b.x);
  blocks.forEach((b,i)=>b.id='b'+i);
  const supplements=mergeRegions(lines.filter(l=>l.supplement && !l.inlineMarker).map(l=>({x:l.x,y:l.y,w:l.w,h:l.h})),10);
  return {blocks,text:paragraphs.map(p=>p.text).join('\n\n'),twoColumns,supplements};
}

export function parseObject(raw) {
  const text=String(raw||'').trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
  if (!text) throw new Error('接口返回空内容，请重试');
  const value=JSON.parse(text);
  if(!value || Array.isArray(value) || typeof value!=='object') throw new Error('接口返回格式不正确');
  return value;
}
export function validateTranslations(raw, blocks) {
  const data=parseObject(raw), result={};
  for(const b of blocks) {
    const t=data.translations?.[b.id];
    if(typeof t!=='string' || !t.trim()) throw new Error('译文不完整，请重试');
    const tokens=t.match(/⟦M\d+⟧/g)||[];
    const expected=b.text.match(/⟦M\d+⟧/g)||[];
    if(tokens.length!==expected.length || expected.some(token=>tokens.filter(t=>t===token).length!==1)) throw new Error('公式占位符未被完整保留，请重试');
    result[b.id]=t.trim();
  }
  return result;
}
