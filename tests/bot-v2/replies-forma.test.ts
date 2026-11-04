// 04/11 (decisione Manuel: «a volte mette testo disordinato, senza andare a capo»): forma delle risposte v2. Solo testo, niente motore.
import {describe,expect,it} from 'vitest'
import * as R from '../../apps/server/src/bot-v2/replies.js'

describe('articoli',()=>{
 it('il/lo/la/l’/i/gli/le, anche con le preposizioni',()=>{
  const t:[string,string,string][]=[['Antipasti','gli Antipasti','negli Antipasti'],['Primi','i Primi','nei Primi'],['Pizze','le Pizze','nelle Pizze'],['Spaghetti','gli Spaghetti','negli Spaghetti'],
   ['Insalata','l’Insalata','nell’Insalata'],['Dessert','i Dessert','nei Dessert'],['Pesce','il Pesce','nel Pesce'],['Carne','la Carne','nella Carne'],['Specialità','le Specialità','nelle Specialità']]
  for(const [w,a,inn] of t){expect(R.withArticle(w)).toBe(a);expect(R.withArticle(w,'in')).toBe(inn)}
  expect(R.withArticle('Secondi','da',true)).toBe('dai *Secondi*');expect(R.withArticle('Antipasti','di',true)).toBe('degli *Antipasti*')})
 it('«Gli *Antipasti* … sono già vuoti» e «negli antipasti inserisci»',()=>{
  expect(R.sectionsAlreadyEmpty(['Antipasti'],'Menu Giorno')).toBe('*Niente da svuotare*\n\nGli *Antipasti* del *Menu Giorno* sono già vuoti: non ho cambiato nulla.\n\nOra scrivimi i piatti nuovi, per esempio «negli antipasti inserisci bruschette, tagliere».')
  expect(R.sectionsAlreadyEmpty(['Pizze'],'Menu Giorno')).toContain('Le *Pizze* del *Menu Giorno* sono già vuote')})})

describe('forma',()=>{
 const samples=[R.notUnderstood('Menu Giorno'),R.greeting('Menu Cena'),R.confirmPrice('Carbonara',12),R.confirmCreateMenu('Menu Festa',['Primi','Secondi','Contorni','Antipasti'],[{name:'Completo',price:12},{name:'Solo primo',price:9},{name:'Solo secondo',price:10}]),
  R.photoMenuApplied('Menu Giorno',[{sec:'Primi',rows:[{name:'Risotto',price:null}]}],{fixed:true,doubts:['patate?'],missing:[]}),R.dishNotFound(['carbonara','gricia','amatriciana'],'Menu Giorno'),R.menuNotFound(['Menu Giorno','Menu Cena','Drinks'])]
 it('prima riga in grassetto, mai due grassetti attaccati, mai un elenco con una frase incollata sotto',()=>{
  for(const s of samples){expect(s.split('\n')[0],s).toMatch(/^\*[^*]+\*$/);expect(s,s).not.toMatch(/\* \*/)
   const lines=s.split('\n');lines.forEach((l,i)=>{if(l.startsWith('• ')&&lines[i+1]!==undefined&&lines[i+1]!==''&&!lines[i+1]!.startsWith('• '))throw new Error('frase sotto un elenco: '+s)})}})
 it('«Non ho capito» come lo vuole Manuel',()=>{
  expect(R.notUnderstood('Menu Giorno')).toBe('*Non ho capito*\n\nScrivimi per esempio:\n• «i primi sono carbonara, lasagne»\n• «mandami il menu giorno»')})
 it('più di due voci = puntini sotto «*Tolgo:*»; due voci in riga',()=>{
  expect(R.removeLine(['A','B','C'])).toBe('*Tolgo:*\n• A\n• B\n• C');expect(R.removeLine(['A','B'])).toBe('Tolgo A e B.')})
 it('ogni blocco del PDF nomina il PDF (il route li sostituisce se il link manca)',()=>{
  for(const b of (R.pdfReady(['Menu Giorno'])+R.pdfOtherHint('Menu Cena')).split('\n\n'))expect(b).toMatch(/\bPDF\b/)})})
