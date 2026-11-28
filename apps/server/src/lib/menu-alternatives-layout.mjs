// Pure layout for two distinct fixed-price alternatives and optional third alternative.
export function alternativeLayout(menu, measure, W=595.28,H=841.89){
 const fs=menu.formulas||[],ids=fs.flatMap(f=>f.sectionIds||[]);
 if(menu.pricing!=='fisso'||![2,3].includes(fs.length)||new Set(ids).size!==ids.length||!fs.slice(0,2).every(f=>f.sectionIds?.length)||!menu.sections.every(s=>ids.includes(s.id)))return null;
 const ops=[];const line=(text,cx,y,size,font='regular',width=500)=>{text=String(text||'');const raw=measure(text,font,size)*.86;if(raw>width)size*=width/raw;ops.push({kind:'text',text,font,size,x:cx-measure(text,font,size)*.86/2,baseline:y,color:font==='regular'?'text':'heading'});};
 const wrap=(text,width,size)=>{let ls=[],s='';for(const word of String(text).split(/\s+/)){const n=s?s+' '+word:word;if(s&&measure(n,'regular',size)*.86>width){ls.push(s);s=word;}else s=n;}if(s)ls.push(s);return ls;};
 const sep=(y)=>ops.push({kind:'sep',cx:W/2,cy:y,scale:.6});
 const title=(menu.name||'').toLocaleUpperCase('it');line(title,W/2,156,32,'black',W-140);sep(180);
 const course=(s,cx,y,size)=>{const name=s.name.replace(/\s*·\s*[^·]+$/,'').toLocaleUpperCase('it');line(name,cx,y,17,'black',235);y+=19;for(const item of s.items||[]){for(const t of wrap(item.name,240,size)){line(t,cx,y,size,'regular',240);y+=size*1.25;}y+=1;}if(!s.items?.length)y+=19;return y+6;};
 const drawFormula=(f,cx)=>{line(f.name.toLocaleUpperCase('it'),cx,211,23,'black',240);line(String(f.price).replace('.',',')+' €',cx,240,24,'black',240);let y=271;for(const s of menu.sections.filter(s=>f.sectionIds.includes(s.id)))y=course(s,cx,y,15);return y;};
 const xs=[W*.265,W*.735],ends=fs.slice(0,2).map((f,i)=>drawFormula(f,xs[i]));let bottom=Math.max(...ends);
 if(fs[2]){const f=fs[2];sep(bottom+1);let y=bottom+32;line(f.name.toLocaleUpperCase('it')+' '+String(f.price).replace('.',',')+' €',W/2,y,23,'black');y+=23;if(f.note){line(f.note,W/2,y,15);y+=29;}const ys=[y,y];menu.sections.filter(s=>f.sectionIds?.includes(s.id)).forEach((s,i)=>{ys[i%2]=course(s,xs[i%2],ys[i%2],14.5);});bottom=Math.max(...ys);}
 if(menu.included){sep(H-81);line((fs[0].name+' E '+fs[1].name+' COMPRENDONO').toLocaleUpperCase('it'),W/2,H-55,18,'black',450);const t=String(menu.included).replace(/^I menu .*? includono\s+/i,'');const ls=wrap(t,460,15);ls.forEach((t,i)=>line(t,W/2,H-33+i*18,15));}
 // Overflow is handled by the existing renderer; no dishes are discarded.
 const usable=H-290;const maxPage=Math.max(0,Math.ceil((bottom- (H-100))/usable));
 return {ops,bottom,overflow:bottom>H-95,maxPage};
}
