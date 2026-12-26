import {PERIODS} from '../storage/usage.mjs';
import {botName,byFresh,cachedShare,fresh,integer,isEmpty,short,size,sum,usageTable} from '../usage/format.mjs';
import {PAGE,bold,code,inline,p,pager,table,tail} from './blocks.mjs';

const TITLES={'24h':'24 hours','7d':'7 days','30d':'30 days','12m':'12 months',all:'All time'},WIDTH=10;
export const FIRST_PERIOD='7d';
const slotName=slot=>slot.length===13?`${slot.slice(5,10)} ${slot.slice(11)}:00`:slot.length===10?slot.slice(5):slot;

// Screens that compare bots over one window and break one bot down.
export function createUsageSection({store,now}){
  const tabs=(screen,button)=>PERIODS.map(period=>{
    const text=period==='all'?'All':period;
    return period===screen.period?button('• '+text,{do:'refresh'},'success'):button(text,{go:{...screen,period,...(screen.name==='usage'?{page:0}:{})}});
  });
  const since=at=>`since ${new Date(at).toISOString().slice(0,10)}`;
  function drawUsage(_s,screen,button,v){
    const all=store.summary(screen.period,now()),rows=all.filter(r=>!isEmpty(r.counters)).sort(byFresh),{items,total}=v.paged(rows,PAGE),idle=all.length-rows.length;
    const blocks=[p(['📊 ',bold('Usage'),` · ${TITLES[screen.period]}${screen.period==='all'?` (${since(store.startedAt())})`:''}`]),{type:'buttons',align:'center',buttons:tabs(screen,button)}];
    blocks.push(total?usageTable(items,{total:sum(rows),name:r=>inline(button(botName(r),{go:{name:'usagebot',id:r.telegramId,period:screen.period,back:screen}},'link'))}):p('No usage in this period.'));
    if(idle&&total)blocks.push(p(`${idle} bot${idle===1?'':'s'} without usage`));
    if(total>PAGE)blocks.push(pager({screen,total,size:PAGE},button));
    blocks.push({type:'footer',text:'UTC. New in is input without cached tokens.'});
    return tail(blocks,v,button,[[button('📍 Set mark',{do:'mark'}),button('🔄',{do:'refresh'},'success')]]);
  }
  function drawBot(_s,screen,button,v){
    const bot=store.summary(screen.period,now()).find(r=>r.telegramId===screen.id),c=bot.counters;
    const blocks=[p(['📊 ',bold(`@${bot.username}`+(bot.removed?' (removed)':'')),` · ${TITLES[screen.period]}`]),{type:'buttons',align:'center',buttons:tabs(screen,button)}];
    if(isEmpty(c))blocks.push(p('No usage in this period.'));
    else{
      const history=store.history(bot.telegramId,screen.period,now()),most=Math.max(1,...history.map(h=>fresh(h.counters)));
      blocks.push(table([
        ['New input',integer(fresh(c))],['Cached input',`${integer(c.cachedInputTokens)} (${cachedShare(c)})`],['All input',integer(c.inputTokens)],
        ['Output',integer(c.outputTokens)],['Reasoning in it',integer(c.reasoningOutputTokens)],['Images',c.imageGenerations||c.imageBytes?`${integer(c.imageGenerations)} · ${size(c.imageBytes)}`:'none'],
      ]));
      const lines=history.map(h=>{
        const n=fresh(h.counters),filled=n?Math.max(1,Math.round(n/most*WIDTH)):0;
        return `${slotName(h.slot)}  ${'█'.repeat(filled)}${'░'.repeat(WIDTH-filled)}  ${short(n)}${h.inProgress?' · in progress':''}`;
      });
      blocks.push(p('New input, UTC:'),{type:'pre',text:lines.join('\n')});
    }
    blocks.push({type:'footer',text:['Bot ID: ',code(bot.telegramId),` · counted ${since(bot.startedAt)}`]});
    return tail(blocks,v,button,[[button('↩️',{go:screen.back},'success'),button('🔄',{do:'refresh'},'success')]]);
  }
  return {usage:drawUsage,usagebot:drawBot};
}
