'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {draftSteps}=require('../src/designMain');
const board=text=>({background:'#ffffff',height:400,layers:[
 {color:'#303030',x:10,y:10,width:160,height:60},
 {color:'#202020',x:10,y:80,width:160,height:60,text},
]});
const steps=(desktop,mobile)=>draftSteps({desktop:board(desktop),mobile:board(mobile)});
const textNodes=steps=>steps.filter(step=>step.params.type==='text').map(step=>step.params);
test('leading whitespace cannot hide both real headings behind the draft limit',()=>{
 const nodes=textNodes(steps(' '.repeat(500)+'Desktop',' '.repeat(500)+'Mobile'));
 assert.deepEqual(nodes.map(node=>[node.parent.$ref,node.text]),[['desktop','Desktop'],['mobile','Mobile']]);
});
test('a whitespace-only mobile board is still rejected',()=>{
 assert.throws(()=>steps('Desktop',' '.repeat(600)),/mobile requires/);
});
test('ordinary indented and multiline text is preserved verbatim',()=>{
 const desktop='  heading'+String.fromCharCode(10)+'  subtitle  ';
 assert.equal(textNodes(steps(desktop,' Mobile '))[0].text,desktop);
});
test('a supplementary character is not split by the UTF-16 limit',()=>{
 const emoji=String.fromCodePoint(0x1f680);
 const nodes=textNodes(steps('x'.repeat(499)+emoji+'tail','x'.repeat(498)+emoji+'tail'));
 assert.equal(nodes[0].text,'x'.repeat(499));
 assert.equal(nodes[1].text,'x'.repeat(498)+emoji);
});
test('the first 500 units remain unchanged when they already contain text',()=>{
 const exact=' '.repeat(499)+'x';
 const nodes=textNodes(steps(exact,exact+'later'));
 assert.deepEqual(nodes.map(node=>node.text),[exact,exact]);
});
test('a whitespace-only desktop board is rejected independently',()=>{
 assert.throws(()=>steps(' '.repeat(600),'Mobile'),/desktop requires/);
});
test('a padded title is never replaced with a colored rectangle when a sibling title exists',()=>{
 const desktop=board(' '.repeat(500)+'Primary');
 desktop.layers.push({color:'#202020',x:10,y:160,width:160,height:60,text:'Secondary'});
 const output=draftSteps({desktop,mobile:board('Mobile')});
 assert.deepEqual(textNodes(output).filter(node=>node.parent.$ref==='desktop').map(node=>node.text),['Primary','Secondary']);
 assert.equal(output.filter(step=>step.params.type==='rectangle'&&step.params.parent.$ref==='desktop').length,1);
});
test('a pair straddling a blank prefix is recovered, not emitted as blank',()=>{
 const emoji=String.fromCodePoint(0x1f6b2);
 const nodes=textNodes(steps(' '.repeat(499)+emoji,'Mobile'));
 assert.equal(nodes[0].text,emoji);
});
