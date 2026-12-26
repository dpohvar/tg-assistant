import {bold,clip} from '../panels/blocks.mjs';
import {addUsage,zeroUsage} from '../storage/usage.mjs';

export const integer=n=>n.toLocaleString('en-US');
export const fresh=c=>c.inputTokens-c.cachedInputTokens;
export const isEmpty=c=>!c.inputTokens&&!c.outputTokens&&!c.imageGenerations&&!c.imageBytes;
export const size=n=>n<1048576?`${(n/1024).toFixed(1)} KiB`:`${(n/1048576).toFixed(1)} MiB`;
export const minute=at=>new Date(at).toISOString().slice(0,16).replace('T',' ');
export function short(n){
  for(const [unit,suffix] of [[1e9,'B'],[1e6,'M'],[1e3,'K']])if(n>=unit*0.99995)return (n/unit).toFixed(1)+suffix;
  return String(n);
}
// 100% means that every input token was cached, never a rounded 99.6%.
export function cachedShare(c){
  if(!c.inputTokens)return '—';
  const share=Math.round(c.cachedInputTokens/c.inputTokens*100);
  return (share===100&&fresh(c)?99:share)+'%';
}
export const byFresh=(a,b)=>fresh(b.counters)-fresh(a.counters)||b.counters.outputTokens-a.counters.outputTokens||a.telegramId-b.telegramId;
export const sum=rows=>rows.reduce((total,r)=>addUsage(total,r.counters),zeroUsage());
export const botName=r=>clip(r.username,24)+(r.removed?' (removed)':'');

// `name(row)` gives the first cell; `sign` marks growth instead of absolute values.
export function usageTable(rows,{total,name,sign=''}){
  const amount=n=>n?sign+short(n):'—';
  const line=(first,c,head)=>[first,amount(fresh(c)),cachedShare(c),amount(c.outputTokens),amount(c.imageGenerations)].map((text,i)=>({text:head&&i?bold(text):text,align:i?'right':'left',valign:'middle',...(head?{is_header:!i}:{})}));
  return {type:'table',is_bordered:true,cells:[
    ['Bot','New in','Cached','Out','Images'].map((text,i)=>({text,is_header:true,align:i?'right':'left',valign:'middle'})),
    ...rows.map(r=>line(name(r),r.counters)),line('Total',total,true),
  ]};
}
