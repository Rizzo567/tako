// Segmentatore del v3 (SPEC v3 §1.13): dove taglia e, soprattutto, dove NON taglia.
import {describe,expect,it} from 'vitest'
import {segment} from '../../apps/server/src/bot-v3/segment.js'

describe('segment',()=>{
 it('una richiesta sola resta intera',()=>{
  for(const t of ['togli la lasagna','i primi sono carbonara, lasagne','fagiolini e patate','nei contorni del menu cena metti spinaci, levante e insalata mista','nei dolci metti torta e alzatina di frutta','mandorle caramellate e mandarini','pane e salame è finito','nei contorni inserisci fagiolini e patate, piselli','mandami il menu cena','togli la lasagna e la carbonara','I contorni sono fagiolini e patate, piselli in umido, melanzane fritte con aglio'])
   expect(segment(t),t).toEqual([t])})
 it('taglia davanti a un verbo di comando dopo «e», «poi», virgola, a capo, punto e virgola, punto',()=>{
  expect(segment('togli la lasagna e mandami il menu')).toEqual(['togli la lasagna','mandami il menu'])
  expect(segment('togli la lasagna, poi mandami il menu cena')).toEqual(['togli la lasagna','mandami il menu cena'])
  expect(segment('svuota i primi\nmandami il pdf')).toEqual(['svuota i primi','mandami il pdf'])
  expect(segment('svuota i primi; nei primi inserisci carbonara, amatriciana')).toEqual(['svuota i primi','nei primi inserisci carbonara, amatriciana'])
  expect(segment('Togli la bruschetta. Stampami il menu')).toEqual(['Togli la bruschetta','Stampami il menu'])
  expect(segment('il merluzzo è finito e mandami il menu giorno')).toEqual(['il merluzzo è finito','mandami il menu giorno'])
  expect(segment('Ciao, togli le carote')).toEqual(['Ciao','togli le carote'])
  expect(segment('annulla e togli la bruschetta')).toEqual(['annulla','togli la bruschetta'])
  expect(segment('ok perfetto, adesso togli il merluzzo e mandami il menù')).toEqual(['ok perfetto','togli il merluzzo','mandami il menù'])
  expect(segment('nel menu giorno togli il merluzzo e nel menu cena togli le zucchine')).toEqual(['nel menu giorno togli il merluzzo','nel menu cena togli le zucchine'])})
 it('«togli X e metti Y» si taglia (poi decide il motore: l’intero legge la sostituzione e vince)',()=>{
  expect(segment('togli la lasagna e metti i rigatoni')).toEqual(['togli la lasagna','metti i rigatoni'])})
 it('i numeri con il punto non tagliano',()=>{
  expect(segment('metti il completo a 16.90 e mandami il menu')).toEqual(['metti il completo a 16.90','mandami il menu'])
  expect(segment('la margherita a 8.50')).toEqual(['la margherita a 8.50'])})
 it('i nomi restano come scritti (accenti e maiuscole)',()=>{
  expect(segment('Togli il Merluzzo in umido e mandami il Menù Giorno')).toEqual(['Togli il Merluzzo in umido','mandami il Menù Giorno'])})
})

describe('segmentatore — vocali (06/11 giro 3)',()=>{
 const cases:[string,string[]][]=[
  ['togli la caprese metti la bruschetta a 7 mandami il menu cena',['togli la caprese','metti la bruschetta a 7','mandami il menu cena']],
  ['non togli la margherita segna finita la marinara',['non togli la margherita','segna finita la marinara']],
  ['nei dolci metti tiramisù a 5 e il fritto misto a 15',['nei dolci metti tiramisù a 5','il fritto misto a 15']],
  ['nei dolci del menu giorno metti il tiramisù togli la caprese',['nei dolci del menu giorno metti il tiramisù','togli la caprese']],
  ['svuota i primi del menu cena metti carbonara amatriciana',['svuota i primi del menu cena','metti carbonara amatriciana']],
  ['togli la caprese la margherita a 8',['togli la caprese','la margherita a 8']],
  ['nei primi del menu giorno metti la carbonara la margherita a 8',['nei primi del menu giorno metti la carbonara','la margherita a 8']],
  ['nei primi metti la carbonara a 10',['nei primi metti la carbonara a 10']],
  ['metti la bruschetta a 7',['metti la bruschetta a 7']],
  ['la siciliana è finita il merluzzo in umido è finito',['la siciliana è finita','il merluzzo in umido è finito']],
  ['togli le zucchine trifolate dal menu cena le carote prezzemolate sono finite',['togli le zucchine trifolate dal menu cena','le carote prezzemolate sono finite']],
  ['segna finita la marinara',['segna finita la marinara']],
  ['togli la caprese nei contorni del menu cena metti patate lesse',['togli la caprese','nei contorni del menu cena metti patate lesse']],
  ['la bruschetta a 7 la margherita a 8 mandami il menu cena',['la bruschetta a 7','la margherita a 8','mandami il menu cena']],
  ['togli le zucchine trifolate dal menu cena togli la bruschetta',['togli le zucchine trifolate dal menu cena','togli la bruschetta']],
  ['togli le zucchine trifolate dal menu cena e togli la marinara',['togli le zucchine trifolate dal menu cena','togli la marinara']],
  ['togli la caprese e nei dolci metti il tiramisù',['togli la caprese','nei dolci metti il tiramisù']],
  ['mandami il menu alla carta nei dolci metti il tiramisù a 5',['mandami il menu alla carta','nei dolci metti il tiramisù a 5']],
  ['nei contorni del menu cena metti patate lesse il merluzzo in umido è finito svuota i contorni del menu giorno',['nei contorni del menu cena metti patate lesse','il merluzzo in umido è finito','svuota i contorni del menu giorno']],
  ['nei primi del menu giorno metti la carbonara la tagliata rucola e grana a 22',['nei primi del menu giorno metti la carbonara','la tagliata rucola e grana a 22']]]
 for(const [t,want] of cases)it(t,()=>{expect(segment(t,{voice:true})).toEqual(want)})
 it('senza voce non si taglia sul verbo nudo',()=>{expect(segment('togli la caprese metti la bruschetta a 7')).toEqual(['togli la caprese metti la bruschetta a 7'])})})

