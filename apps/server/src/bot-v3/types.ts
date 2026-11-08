/** Bot titolare v3 — contratto (docs/bot-v3/SPEC.md). Il v3 EREDITA il v2 (`../bot-v2/`): stesse schede `Intent`, stesso `step()`, stesse
 * risposte. Qui c'è solo ciò che il v3 aggiunge: il piano (più passi per un messaggio con più richieste), la domanda sul piano letto dal modello
 * e la coda delle domande scavalcate. Modulo puro: niente node:*, niente DB. */
import type {Intent,Saved,State,StepResult} from '../bot-v2/types.js'
export type {Intent,Snapshot,State,StepResult,Reader,Recent,Saved} from '../bot-v2/types.js'

/** Tetto dei passi in un messaggio (§1.12): oltre → «Mandamelo in due messaggi», nessuna azione. */
export const MAX_STEPS=6
/** §1.17: piano letto dal modello con più passi → si mostra numerato e si scrive solo al «sì». `prev` = proposta / sottomenu appena svuotato da ripristinare. */
export type AskPlan={kind:'ask_plan',steps:Intent[],question:string,prev?:State,/** quando è stato mostrato: al «sì» la cronologia vale solo fino a qui (A21) */at?:number}
export type State3=State|AskPlan
/** §1.16: domanda posta in questo turno e scavalcata da un comando successivo dello stesso messaggio: si ripropone appena il bot è libero. */
export type Pending={/** la scheda che ha fatto la domanda: quando torna si rigioca A SECCO (solo per il testo fresco; se scriverebbe, vale lo stato salvato) */intent?:Intent,/** lo stato da rimettere (senza il contesto di allora) */state:State3,/** solo i paragrafi della domanda */question:string,/** Menu di contesto quando è stata posta: il rigioco usa quello, non quello creato dai passi dopo */ctxMenuId?:string,/** quando è stata posta: vale 10 minuti come le altre domande (§7.28) */at:number}
export type Saved3=Omit<Saved,'state'>&{state:State3,pending?:Pending[]}
/** Lettore a piano: testo → passi (uno solo = come v2). Il lettore Haiku del v3 restituisce `steps`; un lettore v2 si adatta con `adaptReader`. */
export type PlanReader={readPlan(text:string,snap:import('../bot-v2/types.js').Snapshot,state:State3):Promise<Intent[]>}
export type PlanResult=Omit<StepResult,'state'>&{state:State3,/** 06/11 (rev. 7 A8): le regole hanno risposto «Non trovo il piatto»: prima si prova il modello; questa risposta vale se nemmeno lui legge */toModel?:true,/** 08/11: piano appena eseguito (per «volevo fare solo la 1 e la 3»): il route lo salva 10 minuti */lastPlan?:import('../bot-v2/types.js').LastPlan,/** note della piega (annulla nel piano, domanda informativa, Menu eliminato): un piano vocale le porta con sé */notes?:string[],/** domande scavalcate ancora da porre (dopo quella già rimessa in `state`) */pending:Pending[],/** passi eseguiti o proposti (1 = percorso v2) */steps:number}
