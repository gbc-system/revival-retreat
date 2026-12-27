const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('node:assert/strict');
const root=path.resolve(process.env.REVIVAL_SITE||'site-overrides'),RV=require(root+'/js/core.js');
const source=fs.readFileSync(root+'/js/admin.js','utf8');
const handler=source.slice(source.indexOf("$('preview').onclick="),source.indexOf("\n$('confirmChanges').onclick="));
async function preview(people,groups){
 const elements={};const node=()=>({textContent:'',hidden:true,children:[],append(...v){this.children.push(...v)},replaceChildren(){this.children=[]}});
 const $=id=>elements[id]??=(id==='mapping'?{querySelectorAll:()=>[]}:node());$('headerRow').value='1';$('sheet').value='fixture';
 const dataset={people,resources:{groups,rooms:{},lectures:{}}};
 const context={$,RV,book:{},state:null,staged:null,Store:{set:async()=>{}},Excel:{rows:()=>[],convert:()=>dataset},UI:{node,toast(){}},renderCloud(){},run:fn=>fn};vm.createContext(context);vm.runInContext(handler,context);await $('preview').onclick();return $('dataWarnings').textContent;
}
(async()=>{
 const a=RV.unassignedResource('groups','VIRTUAL_A'),b=RV.unassignedResource('groups','VIRTUAL_B');
 assert.equal(await preview([{id:'VIRTUAL_A',group:a.id,leader:false},{id:'VIRTUAL_B',group:b.id,leader:false}],{[a.id]:a.value,[b.id]:b.value}),'');
 const message=await preview([{id:'VIRTUAL_A',group:a.id,leader:false},{id:'VIRTUAL_B',group:'INTERNAL_NAMED_GROUP',leader:false}],{[a.id]:a.value,INTERNAL_NAMED_GROUP:{name:'초원지기단'},UNUSED:{name:'사용하지 않는 조'}});
 assert(message.includes('초원지기단(0명)'));assert(!message.includes(a.id));assert(!message.includes('INTERNAL_NAMED_GROUP'));assert(!message.includes('사용하지 않는 조'));
 console.log('PASS actual preview handler: unassigned/unused groups excluded; assigned group warnings use readable names');
})().catch(e=>{console.error(e);process.exitCode=1});
