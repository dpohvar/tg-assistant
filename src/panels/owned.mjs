import {PAGE,bold,inline,p,pager,tail} from './blocks.mjs';

export const utc=time=>new Date(time).toISOString().slice(0,16).replace('T',' ')+' UTC';
const ICONS={sockets:['🌐','WebSocket'],widgets:['🧩','Widgets']};

// Chats whose agents own something, for example widgets, with the number of records.
// `count(botId,agentId)` belongs to the section.
export function createOwners({db,name}){
  const counts={};
  const rows=(s,of)=>db.sql.prepare('SELECT chats.*,agents.agentId FROM agents JOIN chats USING(botId,chatId) WHERE botId=?').all(s.botId)
    .map(c=>({chatId:c.chatId,label:c.chatId===s.home?'This chat':name(c),count:counts[of](s.botId,c.agentId)})).filter(c=>c.count)
    .sort((a,b)=>a.label.localeCompare(b.label)||a.chatId-b.chatId);
  return {
    counts,others:(s,of,chatId)=>rows(s,of).some(c=>c.chatId!==chatId),
    screen:{role:()=>'admin',draw(s,screen,button,v){
      const {items,total}=v.paged(rows(s,screen.of),PAGE),[icon,title]=ICONS[screen.of],blocks=[p([icon+' ',bold(`${title} · chats`)])];
      if(!total)blocks.push(p('No chat has any.'));
      for(const c of items)blocks.push(p([inline(button(c.label,{go:{name:screen.of,chatId:c.chatId,page:0,back:screen}},'link')),`  ${c.count}`]));
      blocks.push(pager({screen,total,size:PAGE},button));return tail(blocks,v,button,[]);
    }},
  };
}
// The way to other chats from a list, unless the list was opened from there.
export const elsewhere=(owners,s,screen,button)=>!screen.back&&owners.others(s,screen.name,screen.chatId)?[button('💬 Other chats',{go:{name:'owners',of:screen.name,page:0,back:screen}})]:[];
