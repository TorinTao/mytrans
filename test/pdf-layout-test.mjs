import assert from 'node:assert/strict';
import { analyzeLayout, validateTranslations, parseObject } from '../pdf-layout.mjs';
const viewport={width:600,height:800,scale:1,rotation:0,transform:[1,0,0,-1,0,800]};
const item=(str,x,y,w,fontName='body')=>({str,width:w,height:10,fontName,transform:[10,0,0,10,x,800-y]});
const content=items=>({items,styles:{body:{ascent:.85},math:{ascent:.85}}});
const names=n=>n==='math'?'CMMI10':'Times-Roman';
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
console.log(count+' layout/protection tests passed');
