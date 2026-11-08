// 08/11 (Panuzza's): design.groupLabels rinomina SOLO il titolo di un gruppo automatico della pagina pubblica.
// Ordine e id dei gruppi restano quelli dei titoli automatici; senza etichette tutto identico; con l'ordine manuale ignorate.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {runInNewContext} from 'node:vm';import {transform} from 'esbuild';import {createRequire} from 'node:module'
const require=createRequire(new URL('../../apps/web/package.json',import.meta.url));const React=require('react');const {renderToStaticMarkup}=require('react-dom/server')
async function lib(file){const ctx={module:{exports:{}},Intl,Date,require:createRequire(new URL('../../'+file,import.meta.url))};runInNewContext((await transform(readFileSync(file,'utf8'),{loader:'ts',format:'cjs'})).code,ctx);return ctx.module.exports}
const pages=await lib('apps/web/src/lib/menu-category-pages.ts')
const libs=['menu-copy','menu-coming-soon','menu-name-copy','menu-price','menu-sales-copy','menu-fixed-price','menu-day-order','menu-motion','menu-category-pages','menu-palette']
async function component(){const source=readFileSync('apps/web/src/components/WorkspaceMenuRenderer.tsx','utf8');const stripped=source.replace(/^import .*$/gm,'').replace('export function WorkspaceMenuRenderer','function WorkspaceMenuRenderer');const ctx={module:{exports:{}},headerStyles:new Proxy({},{get:(_,k)=>String(k)}),MenuHeaderControls:()=>null,AnimatedMenuLogo:p=>React.createElement('img',{src:p.src,alt:p.alt}),TakoLoading:()=>React.createElement('div',{role:'status'}),formatEuro:v=>`${v} €`,...React,...require('framer-motion'),React};for(const l of libs)Object.assign(ctx,await lib(`apps/web/src/lib/${l}.ts`));ctx.categoryGroups=ctx.macroCategoryGroups;runInNewContext((await transform(stripped+'\nmodule.exports=WorkspaceMenuRenderer',{loader:'tsx',jsx:'transform'})).code,ctx);return ctx.module.exports}
const item=(id,name)=>({id,name,price:10,available:true,description:'',allergens:[],tags:[],additives:[],translations:{}})
// Come Panuzza's: Smash burger, Pulled pork e Panini finiscono in «Secondi e panini».
const sections=()=>[{id:'a',name:'Antipasti',items:[item('a1','Bruschetta')]},{id:'s',name:'Smash burger',items:[item('s1','Classic')]},{id:'p',name:'Pulled pork burger',items:[item('p1','Pork')]},{id:'n',name:'Panini',items:[item('n1','Club')]},{id:'d',name:'Dolci',items:[item('d1','Tiramisù')]},{id:'b',name:'Bevande',items:[item('b1','Acqua')]}]
const plain=g=>JSON.parse(JSON.stringify(g))
const view=gs=>Array.from(gs,g=>({id:g.id,name:g.section.name,children:Array.from(g.children,c=>c.id)}))

test('etichetta applicata al gruppo automatico, sottomenu dentro invariati',()=>{
 const groups=view(pages.macroCategoryGroups(sections(),{'Secondi e panini':'Panini'}))
 const g=groups.find(x=>x.name==='Panini');assert.ok(g);assert.equal(g.id,'s');assert.deepEqual(g.children,['p','n'])
 assert.ok(!groups.some(x=>x.name==='Secondi e panini'))
})
test('ordine e id invariati (etichetta applicata dopo l\'ordinamento)',()=>{
 const auto=view(pages.macroCategoryGroups(sections())),labeled=view(pages.macroCategoryGroups(sections(),{'Secondi e panini':'Zzz ultimo','Antipasti e sfiziosità':'Aaa primo'}))
 assert.deepEqual(labeled.map(g=>g.id),auto.map(g=>g.id));assert.deepEqual(labeled.map(g=>g.children),auto.map(g=>g.children))
 assert.deepEqual(labeled.map(g=>g.name),auto.map(g=>({'Secondi e panini':'Zzz ultimo','Antipasti e sfiziosità':'Aaa primo'})[g.name]||g.name))
})
test('etichette assenti, vuote o di gruppi inesistenti = identico',()=>{
 const auto=plain(pages.macroCategoryGroups(sections()))
 for(const labels of [undefined,null,{},{'Pizze e pinse':'Pizze'},{'Secondi e panini':'   '},{'Secondi e panini':'Secondi e panini'}])assert.deepEqual(plain(pages.macroCategoryGroups(sections(),labels)),auto,JSON.stringify(labels))
 // Le sezioni originali non vengono toccate.
 const src=sections(),before=JSON.stringify(src);pages.macroCategoryGroups(src,{'Secondi e panini':'Panini'});assert.equal(JSON.stringify(src),before)
 // visibleSectionOrder e pageSections lavorano per id: non cambiano.
 assert.deepEqual(Array.from(pages.visibleSectionOrder(sections())),['a','s','p','n','d','b'])
})
test('renderer: pillola rinominata solo con i gruppi automatici; ordine manuale ignora le etichette',async()=>{
 const R=await component(),menu={id:'m',name:'Carta',sections:sections()}
 const pills=html=>[...html.matchAll(/data-category="([^"]+)"[^>]*>([^<]*)</g)].map(m=>[m[1],m[2]])
 const auto=pills(renderToStaticMarkup(React.createElement(R,{menu,design:{},readOnly:true})))
 const labeled=pills(renderToStaticMarkup(React.createElement(R,{menu,design:{groupLabels:{'Secondi e panini':'Panini'}},readOnly:true})))
 assert.ok(auto.some(([id,n])=>id==='s'&&n==='Secondi e panini'))
 assert.deepEqual(labeled.map(p=>p[0]),auto.map(p=>p[0]));assert.deepEqual(labeled,auto.map(([id,n])=>[id,id==='s'?'Panini':n]))
 const manualPlain=renderToStaticMarkup(React.createElement(R,{menu,design:{manualOrder:true},readOnly:true}))
 const manualLabeled=renderToStaticMarkup(React.createElement(R,{menu,design:{manualOrder:true,groupLabels:{'Secondi e panini':'Panini','Smash burger':'X'}},readOnly:true}))
 assert.equal(manualLabeled,manualPlain);assert.ok(pills(manualPlain).some(([id,n])=>id==='s'&&n==='Smash burger'))
 // Senza etichette il markup è identico a un design senza il campo.
 assert.equal(renderToStaticMarkup(React.createElement(R,{menu,design:{groupLabels:{}},readOnly:true})),renderToStaticMarkup(React.createElement(R,{menu,design:{},readOnly:true})))
})
