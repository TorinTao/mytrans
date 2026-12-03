import assert from 'node:assert/strict';
import { analyzeLayout, graphicsRegions, validateTranslations, parseObject } from '../pdf-layout.mjs';
import { OPS, Util } from '../vendor/pdfjs/build/pdf.mjs';
const viewport={width:600,height:800,scale:1,rotation:0,transform:[1,0,0,-1,0,800]};
const item=(str,x,y,w,fontName='body')=>({str,width:w,height:10,fontName,transform:[10,0,0,10,x,800-y]});
const content=items=>({items,styles:{body:{ascent:.85},math:{ascent:.85}}});
const names=n=>n==='math'?'CMMI10':n==='bold'?'Times-Bold':'Times-Roman';
let count=0;
function test(name,fn){fn();count++;console.log('PASS',name);}
test('Figure labels inside a graphics box never become translation text',()=>{
 const data=analyzeLayout(content([item('This diagram label has several words',90,110,200),item('This prose paragraph should be translated normally.',70,200,400)]),viewport,[{x:70,y:70,w:300,h:80}],names);
 assert.ok(!data.text.includes('diagram label'));assert.ok(data.text.includes('prose paragraph'));assert.ok(data.blocks.some(b=>b.kind==='original'));
});
test('Display equations remain original',()=>{
 const data=analyzeLayout(content([item('Attention(Q,K,V) = softmax(QK)',90,220,200,'math')]),viewport,[],names);
 assert.equal(data.text,'');assert.ok(data.blocks.every(b=>b.kind==='original'));
});
test('Inline math is replaced by a crop token',()=>{
 const data=analyzeLayout(content([item('The model uses a hidden size of ',70,200,170),item('d',240,200,8,'math'),item(' for every layer in the network.',250,200,170)]),viewport,[],names);
 assert.match(data.text,/⟦M0⟧/);assert.ok(data.blocks.find(b=>b.kind==='text').maths.length);
});
test('Multi-cell table rows remain original',()=>{
 const data=analyzeLayout(content([item('Model description has many words',70,200,150),item('0.9',270,200,20),item('1.2',350,200,20)]),viewport,[],names);
 assert.equal(data.text,'');
});
test('Two-column paragraphs do not concatenate across the gutter',()=>{
 const items=[];for(let n=0;n<8;n++){items.push(item('Left column contains ordinary prose.',50,100+n*14,240),item('Right column contains other prose.',310,100+n*14,240));}
 const data=analyzeLayout(content(items),viewport,[],names);assert.equal(data.twoColumns,true);
 assert.ok(data.blocks.filter(b=>b.kind==='text').every(b=>!(b.text.includes('Left')&&b.text.includes('Right'))));
});
test('Clipped graphics far outside the page never become a protected crop',()=>{
 const lib={OPS,Util};
 const ops={fnArray:[
   OPS.transform,OPS.paintImageXObject,
   OPS.transform,OPS.paintImageXObject
 ],argsArray:[
   [200,0,0,100,50,100],['inside',0],
   [1000,0,0,400,45,-28],['clipped',0]
 ]};
 const regions=graphicsRegions(ops,viewport,lib);
 assert.equal(regions.length,1);
 assert.ok(regions[0].x>=0&&regions[0].y>=0&&regions[0].x+regions[0].w<=viewport.width&&regions[0].y+regions[0].h<=viewport.height);
});
test('Scanned and rotated pages fall back to original',()=>{
 assert.equal(analyzeLayout(content([]),viewport,[],names).blocks[0].kind,'original');
 assert.equal(analyzeLayout(content([item('Some normal text to translate',70,100,200)]),{...viewport,rotation:90},[],names).text,'');
});
test('Missing, duplicated or fabricated math tokens reject the response',()=>{
 const blocks=[{id:'b0',text:'Value ⟦M0⟧'}];
 for(const t of ['值','值 ⟦M0⟧ ⟦M0⟧','值 ⟦M2⟧']) assert.throws(()=>validateTranslations(JSON.stringify({translations:{b0:t}}),blocks));
 assert.equal(validateTranslations('{"translations":{"b0":"值 ⟦M0⟧"}}',blocks).b0,'值 ⟦M0⟧');
});
test('Empty, invalid and missing translations reject instead of silently dropping text',()=>{
 for(const raw of ['', 'broken','[]','{"translations":{}}','{"translations":{"b0":" "}}']) assert.throws(()=>validateTranslations(raw,[{id:'b0',text:'text'}]));
 assert.equal(parseObject('```json\n{"ok":true}\n```').ok,true);
});
test('Title-page separators do not become figures; metadata is folded',()=>{
 const title=item('A Useful Research Paper',100,80,280);title.transform[0]=18;title.transform[3]=18;title.height=18;
 const abstract=item('Abstract',250,200,50);
 const data=analyzeLayout(content([title,item('Alice Smith alice@example.com',100,140,280),abstract,item('This is the complete abstract with several useful findings.',70,225,440)]),viewport,[{kind:'rule',x:70,y:50,w:460,h:4},{kind:'rule',x:70,y:100,w:460,h:1}],names,{pageNumber:1});
 assert.ok(data.blocks.some(b=>b.role==='title'));assert.ok(data.blocks.some(b=>b.role==='heading'&&b.text==='Abstract'));
 assert.equal(data.blocks.filter(b=>b.kind==='original').length,0);assert.ok(!data.text.includes('example.com'));assert.ok(data.supplements.length);
});
test('Rotated margin stamps cannot cut through body paragraphs',()=>{
 const stamp=item('arXiv:1706.03762v7',30,210,500);stamp.transform=[0,18,-18,0,30,590];
 const data=analyzeLayout(content([stamp,item('The first line of a continuous paragraph',70,200,400),item('and the second line with its complete ending.',70,214,400)]),viewport,[],names);
 assert.equal(data.blocks.filter(b=>b.kind==='text').length,1);assert.ok(data.text.endsWith('complete ending.'));
});
test('Inline superscript markers do not protect the line they annotate',()=>{
 const data=analyzeLayout(content([
   item('We release RuleChef as open-source software under an Apache 2.0',70,200,400),
   item('license.',70,211,40),
   {...item('1',104,207,4),height:7,transform:[7,0,0,7,104,587]}
 ]),viewport,[],names,{pageNumber:1});
 assert.equal(data.blocks.filter(b=>b.kind==='original').length,0);
 assert.match(data.text,/open-source software/);assert.match(data.text,/license/);
});
test('Figure captions are not section headings',()=>{
 const caption={...item('Figure 6: Refinement coordinator prompt. Issued af-',70,200,400),height:12,transform:[12,0,0,12,70,600]};
 const data=analyzeLayout(content([caption]),viewport,[],names);
 assert.equal(data.blocks[0].role,'paragraph');
});
test('A wrapped section heading continuation stays translatable',()=>{
  const data=analyzeLayout(content([
    item('3.4 Stage 2: Cycle-Aware Reinforcement',70,100,220),
    item('Learning',95,111,60),
    item('Body text follows the heading here.',70,130,220)
  ]),viewport,[],names);
  assert.match(data.text,/Learning/);
});
test('Page numbers and reference years are not section headings',()=>{
 const data=analyzeLayout(content([
   item('2013. Rule-based information extraction is dead!',70,200,400),
   item('100. A leave-one-out pass measures each rule’s',70,220,400),
   item('35.6 F1), while on the other two criticized classes',70,240,400),
   item('5.1 Rule system performance',70,260,200)
 ]),viewport,[],names);
 assert.deepEqual(data.blocks.map(b=>b.role),['paragraph','paragraph','paragraph','heading']);
});
test('A tall inline glyph does not turn a paragraph into a heading',()=>{
 const body=item('synthesizes a rule set and evaluates the result',70,200,240);
 const tall={...item('tail',70,200,20),height:20,transform:[20,0,0,20,70,600]};
 const data=analyzeLayout(content([body,tall]),viewport,[],names);
 assert.equal(data.blocks.length,1);assert.equal(data.blocks[0].role,'paragraph');
});
test('A hyphenated wrapped word stays in prose',()=>{
 const data=analyzeLayout(content([item('The main contributions of this paper are the fol-',70,200,400),item('lowing:',70,211,34)]),viewport,[],names);
 assert.equal(data.blocks.filter(b=>b.kind==='original').length,0);
 assert.equal(data.blocks.length,1);assert.match(data.blocks[0].text,/following:/);
});
test('Compound hyphens survive a wrapped line',()=>{
 const data=analyzeLayout(content([item('Additional experiments on the human-in-the-',70,200,400),item('loop repair process.',70,211,120)]),viewport,[],names);
 assert.equal(data.blocks.length,1);assert.match(data.blocks[0].text,/human-in-the-loop repair/);
});
test('A left-column footnote rule does not swallow right-column body text',()=>{
 const data=analyzeLayout(content([
   item('Left column body text with enough words to be ordinary prose.',70,600,240),
   item('Right column body text with enough words to stay in the reading flow.',306,660,240),
   {...item('A footnote line with enough words and a marker.',70,660,180),height:8.5,transform:[8.5,0,0,8.5,70,140]},
   {...item('1',70,654,3),height:5,transform:[5,0,0,5,70,146]}
 ]),viewport,[{kind:'rule',x:70,y:640,w:220,h:1}],names);
 assert.match(data.text,/Right column body text/);assert.match(data.text,/Left column body text/);
 assert.ok(!data.text.includes('A footnote line'));
});
test('Footnotes with separate superscript markers are supplementary',()=>{
 const note=item('Equal contribution to this paper is acknowledged.',100,660,350);note.height=8;note.transform[0]=note.transform[3]=8;
 const marker=item('∗',95,656,4);marker.height=5;marker.transform[0]=marker.transform[3]=5;
 const data=analyzeLayout(content([item('This important body text should remain in the reading flow with enough words to determine body size.',70,500,450),marker,note]),viewport,[{kind:'rule',x:70,y:640,w:220,h:1}],names);
 assert.ok(!data.text.includes('Equal contribution'));assert.ok(data.text.includes('important body'));assert.ok(data.supplements.length);
});
test('Citation-heavy wrapped endings stay in the complete paragraph',()=>{
 for(const ending of ['architectures [38, 24, 15].','[38, 24, 15].','architectures [1–8, 13, 24].']) {
  const data=analyzeLayout(content([item('Numerous efforts improve the boundaries of encoder-decoder',70,200,440),item(ending,70,210.9,130)]),viewport,[],names);
  assert.equal(data.blocks.length,1);assert.equal(data.blocks[0].kind,'text');
  assert.equal(data.text,'Numerous efforts improve the boundaries of encoder-decoder '+ending);
 }
});
test('Author-year citation continuations stay in prose',()=>{
 const cases=[
  ['Early NLP systems were dominated by rule-based methods (Chiticariu et al., 2013; Valenzuela-Escárcega','et al., 2020; Kovács et al., 2022). The shift to'],
  ['Early NLP systems adopted rules from prior work (Chiticariu et al., 2013;','et al., 2020).']
 ];
 for(const [previous,ending] of cases) {
  const data=analyzeLayout(content([item(previous,70,200,440),item(ending,70,211,440)]),viewport,[],names);
  assert.equal(data.blocks.length,1);
  assert.equal(data.blocks[0].kind,'text');
  assert.equal(data.text,previous+' '+ending);
 }
});
test('Separately linked citation digits do not turn a sentence into a formula',()=>{
 const parts=['Prior work establishes these methods [','1',', ','2',', ','3',', ','4','].'];
 let x=70;const items=parts.map(text=>{const p=item(text,x,200,text.length*4);x+=p.width;return p;});
 const data=analyzeLayout(content(items),viewport,[],names);
 assert.equal(data.blocks.length,1);assert.equal(data.text,parts.join(''));
});
test('Citation removal does not expose formulas or table cells for translation',()=>{
 const data=analyzeLayout(content([item('x = y [1, 2, 3].',70,200,120),item('0.9 [1, 2, 3].',70,240,120)]),viewport,[],names);
 assert.equal(data.text,'');assert.ok(data.blocks.every(b=>b.kind==='original'));
});
test('Wrapped lines join while natural paragraph spacing is preserved',()=>{
 const data=analyzeLayout(content([item('This first paragraph begins on one line',70,200,400),item('and ends with a reference [38, 24, 15].',70,211,240),item('The next paragraph begins after a larger gap.',70,227,400),item('Its own continuation belongs here.',70,238,230)]),viewport,[],names);
 assert.equal(data.blocks.length,2);
 assert.equal(data.blocks[0].text,'This first paragraph begins on one line and ends with a reference [38, 24, 15].');
 assert.equal(data.blocks[1].text,'The next paragraph begins after a larger gap. Its own continuation belongs here.');
});
test('Formula rows do not union neighboring prose into a full-width crop',()=>{
  const items=[];
  for(let n=0;n<7;n++) items.push(item('Left column prose line number '+n,50,100+n*14,240));
  for(let n=0;n<4;n++) {
    items.push(item('formula',310,100+n*14,18,'math'));
    items.push(item('pieces',335,100+n*14,20,'math'));
    items.push(item('more',360,100+n*14,20,'math'));
  }
  const data=analyzeLayout(content(items),viewport,[],names);
  assert.match(data.text,/Left column prose/);
  assert.ok(data.blocks.filter(b=>b.kind==='original').every(b=>b.x>=viewport.width*.48-5),'formula crop must not span the gutter');
});
test('A prose line that only grazes a formula crop stays translatable',()=>{
  const data=analyzeLayout(content([item('This prose sentence must still be translated.',70,200,450)]),viewport,[{x:70,y:210.5,w:450,h:30}],names);
  assert.match(data.text,/must still be translated/);
});
test('Tall inline math does not swallow surrounding prose',()=>{
  const tall={str:'A',width:8,height:14,fontName:'math',transform:[14,0,0,14,135,800-200]};
  const sub={str:'i',width:4,height:7,fontName:'math',transform:[7,0,0,7,144,800-201]};
  const data=analyzeLayout(content([
    item('to prevent reward hacking.',70,200,60),
    tall,sub,
    item('is the advantage',150,200,100)
  ]),viewport,[],names);
  assert.match(data.text,/to prevent reward hacking/);
  assert.match(data.text,/is the advantage/);
});
test('Subscript fragments join the prose line they belong to',()=>{
  const math=(str,x,w,h,baseline)=>({str,width:w,height:h,fontName:'g_d1_f5',transform:[h,0,0,h,x,800-baseline]});
  const data=analyzeLayout(content([
    math('π',70,6,10.9,200),
    math('θ',76,4,7.97,201.5),
    math('old',80,7.6,5.98,202.8),
    item('. The objective function is formulated as:',88,200,180)
  ]),viewport,[],names);
  assert.match(data.text,/objective function/);
  assert.equal(data.blocks.filter(b=>b.kind==='original').length,0);
});
test('A left-column table row does not swallow right-column prose',()=>{
  const items=[];
  for(let n=0;n<5;n++) {
    items.push(item('Models',50,100+n*14,40),item('Fmt.',100,100+n*14,30),item('Acc.',150,100+n*14,30));
    items.push(item('Right column prose line number '+n,310,100+n*14,220));
  }
  const data=analyzeLayout(content(items),viewport,[],names);
  assert.match(data.text,/Right column prose/);
  assert.ok(data.blocks.filter(b=>b.kind==='original').every(b=>b.x<viewport.width*.48));
});
test('A case formula row does not protect the left-column prose',()=>{
  const items=[
    item('Left column prose that must stay translatable.',50,100,240),
    item('1.0, if d <= 0.33',310,100,100),
    item('otherwise',415,100,60)
  ];
  const data=analyzeLayout(content(items),viewport,[],names);
  assert.match(data.text,/Left column prose/);
  assert.ok(data.blocks.filter(b=>b.kind==='original').every(b=>b.x>=viewport.width*.48-5));
});
test('A short paragraph ending beside the other column stays prose',()=>{
  const data=analyzeLayout(content([
    item('A long body line in the left column with enough words.',50,100,240),
    item('medical baselines.',50,112,73),
    item('A long body line in the right column with enough words.',310,113,220)
  ]),viewport,[],names);
  assert.ok(data.text.includes('medical baselines.'));
  assert.ok(data.blocks.filter(b=>b.kind==='original').every(b=>b.y<100||b.y>120));
});
test('A caption continuation is found across the other column',()=>{
  const data=analyzeLayout(content([
    item('Figure 2: Task-wise data distribution in the proposed',306,100,218),
    item('A left column prose line with enough words to remain body.',50,102,220),
    item('EchoMM-120K.',306,112,66)
  ]),viewport,[],names);
  assert.ok(data.text.includes('EchoMM-120K.'));
  assert.ok(data.blocks.filter(b=>b.kind==='original').every(b=>b.y<100||b.y>120));
});
test('A wrapped heading continuation beside the other column stays translatable',()=>{
  const data=analyzeLayout(content([
    item('3.4 Stage 2: Cycle-Aware Reinforcement',306,100,196),
    item('Learning',330,112,43),
    item('A left column body line with enough words to stay prose.',50,113,240)
  ]),viewport,[],names);
  assert.ok(data.text.includes('Learning'));
  assert.ok(data.blocks.filter(b=>b.kind==='original').every(b=>b.y<100||b.y>125));
});
test('Full-width figure captions stay translatable and outside the crop',()=>{
  const items=[
    item('Figure 1: A full-width architecture overview of the proposed pipeline.',70,300,460),
    item('The caption continues with enough words to stay in one block.',70,311,460)
  ];
  for(let n=0;n<8;n++) items.push(item('Left column contains ordinary prose.',70,350+n*16,220),item('Right column contains other prose.',310,350+n*16,220));
  const data=analyzeLayout(content(items),viewport,[{x:70,y:50,w:460,h:245}],names);
  const caption=data.blocks.find(b=>b.kind==='text');
  const figure=data.blocks.find(b=>b.kind==='original');
  assert.equal(data.twoColumns,true);
  assert.ok(caption?.text.startsWith('Figure 1:'));
  assert.match(caption.text,/stay in one block/);
  assert.ok(figure.y+figure.h<=caption.y+1,'The figure crop must stop above its caption');
  assert.ok(data.blocks.indexOf(figure)<data.blocks.indexOf(caption));
  assert.ok(data.blocks.indexOf(caption)<data.blocks.findIndex(b=>b.text?.startsWith('Left column')));
});
test('Fig. abbreviated captions are recognized like Figure captions',()=>{
  const items=[
    item('Fig. 1: A wide illustration of the proposed method.',70,300,460),
    item('The abbreviation must not split the caption at the gutter.',70,311,460)
  ];
  for(let n=0;n<8;n++) items.push(item('Left column contains ordinary prose.',70,350+n*16,220),item('Right column contains other prose.',310,350+n*16,220));
  const data=analyzeLayout(content(items),viewport,[],names);
  const caption=data.blocks.find(b=>b.kind==='text');
  assert.equal(data.twoColumns,true);
  assert.ok(caption?.text.startsWith('Fig. 1:'));
  assert.match(caption.text,/must not split/);
});
test('Centered folio numbers are page furniture, not column figures',()=>{
  const data=analyzeLayout(content([item('20054',285,780,27)]),viewport,[],names);
  assert.equal(data.blocks.length,0);
  assert.equal(data.supplements.length,1);
});
test('A short formula introduction stays prose beside a table-like row',()=>{
  const data=analyzeLayout(content([
    item('A left column body line with enough words to stay prose.',70,200,220),
    item('the ground-truth duration ',310,200,110),item('B',420,200,8,'math'),item(':',430,200,3)
  ]),viewport,[],names);
  assert.match(data.text,/ground-truth duration/);
});
test('An ordinary word next to inline math is not swallowed into the crop',()=>{
  const data=analyzeLayout(content([
    item('Accuracy (',70,200,50),item('R',120,200,8,'math'),item('i',129,200,3,'math'),
    item(').',132,200,6),item('For',146,200,15),item('R',166,200,8,'math'),item('t',174,200,3,'math'),
    item(', we apply a stratified thresholding function.',187,200,180)
  ]),viewport,[],names);
  assert.match(data.text,/\bFor\b/);
  assert.doesNotMatch(data.text,/⟦M\d+⟧, we apply/);
});
test('A formula crop that only grazes a prose line does not absorb it',()=>{
  const data=analyzeLayout(content([
    item('A prose line with enough words to translate correctly.',70,200,220)
  ]),viewport,[{x:285,y:199,w:5,h:10}],names);
  assert.match(data.text,/prose line with enough words/);
});
test('Bold standalone section headings stay translatable',()=>{
  const data=analyzeLayout(content([
    item('Limitation',70,200,50,'bold'),
    item('Despite the strong empirical performance of the model, several limits remain.',70,220,220),
    item('This body line provides the surrounding prose for the page.',70,240,220)
  ]),viewport,[],names);
  assert.match(data.text,/Limitation/);
});
test('A heading sharing a baseline with the other column stays translatable',()=>{
  const items=[
    {...item('Acknowledgement',70,200,94,'bold'),height:12,transform:[12,0,0,12,70,600]},
    item('the ACL Ethics Policy and potential implications are described here.',310,198,220)
  ];
  for(let n=0;n<8;n++) items.push(item('Left column contains ordinary prose.',70,240+n*16,220),item('Right column contains other prose.',310,240+n*16,220));
  const data=analyzeLayout(content(items),viewport,[],names);
  assert.match(data.text,/Acknowledgement/);
  assert.match(data.text,/ACL Ethics Policy/);
});
test('A hyphenated word split by the column break is joined',()=>{
  const items=[];
  for(let n=0;n<5;n++) items.push(item('Left column body text with enough words to stay prose.',70,600+n*14,220));
  items.push(item('privacy regulations. Consequently, EchoMLLM re-',70,670,220));
  items.push(item('lies on a task-decomposed formulation for the model.',310,100,220));
  for(let n=0;n<5;n++) items.push(item('Right column body text with enough words to stay prose.',310,114+n*14,220));
  const data=analyzeLayout(content(items),viewport,[],names);
  assert.equal(data.twoColumns,true);
  assert.match(data.text,/relies on a task-decomposed/);
  assert.doesNotMatch(data.text,/re-\n/);
});
test('A bold run-in sentence label is not a section heading',()=>{
  const data=analyzeLayout(content([
    item('Clinical Similarity Reward (',70,200,150,'bold'),
    item('R',220,200,8,'math'),item('sim',228,200,12,'math'),
    item('). To ensure physiological fidelity, we employ models.',240,200,280)
  ]),viewport,[],names);
  assert.equal(data.blocks[0].role,'paragraph');
  assert.match(data.text,/To ensure physiological fidelity/);
});
test('A tiny inline crop does not split a wrapped paragraph',()=>{
  const data=analyzeLayout(content([
    item('Extract clinical metrics (LVID, IVS,',70,200,220),
    item('LVPW, LV Area) from the predicted frame.',70,211,220)
  ]),viewport,[{x:285,y:210,w:5,h:10}],names);
  assert.equal(data.blocks.filter(b=>b.kind==='text').length,1);
  assert.match(data.text,/LVPW, LV Area\) from the predicted frame/);
});
test('Conference copyright footers are page furniture',()=>{
  const data=analyzeLayout(content([
    item('A normal body paragraph with enough words to stay prose.',70,200,400),
    item('Findings of the Association for Computational Linguistics: ACL 2026, pages 20053–20071',100,720,400),
    item('July 2-7, 2026 ©2026 Association for Computational Linguistics',120,731,300)
  ]),viewport,[],names);
  assert.doesNotMatch(data.text,/Findings|Association for Computational/);
  assert.ok(data.supplements.length);
});
test('A paragraph continues across the column break without a hyphen',()=>{
  const items=[];
  for(let n=0;n<5;n++) items.push(item('Left column body text with enough words to stay prose.',70,600+n*14,220));
  items.push(item('clinical diagnosis imposes a',70,670,220));
  items.push(item('dual requirement: rigorous quantitative analysis.',310,100,220));
  for(let n=0;n<5;n++) items.push(item('Right column body text with enough words to stay prose.',310,114+n*14,220));
  const data=analyzeLayout(content(items),viewport,[],names);
  assert.equal(data.twoColumns,true);
  assert.match(data.text,/imposes a dual requirement/);
});
test('Numbered section headings expose three distinct levels',()=>{
  const items=[
    item('3 Methodology',70,180,150,'bold'),
    item('3.1 Task Definition',70,210,170,'bold'),
    item('3.1.1 Detailed Pipeline',70,240,190,'bold'),
    item('The body paragraph explains the proposed method in enough detail.',70,280,400)
  ];
  for(let n=0;n<5;n++) items.push(item('More body text that keeps the page prose-sized and readable.',70,294+n*14,400));
  const data=analyzeLayout(content(items),viewport,[],names);
  const headings=data.blocks.filter(block=>block.role==='heading');
  assert.deepEqual(headings.map(block=>block.headingLevel),[1,2,3]);
});
test('Reference entries beside a bibliography heading are not translated',()=>{
  const items=[];
  for(let n=0;n<6;n++) items.push(item('Left column body text with enough words to stay prose.',70,260+n*14,220));
  items.push(item('References',70,200,80,'bold'));
  for(let n=0;n<6;n++) items.push(item('Gow, B. et al. MIMIC-IV-ECHO: a large echocardiography dataset.',310,100+n*14,230));
  const data=analyzeLayout(content(items),viewport,[],names);
  assert.equal(data.references,true);
  assert.doesNotMatch(data.text,/MIMIC-IV-ECHO|Gow, B/);
});
console.log(count+' layout/protection tests passed');
