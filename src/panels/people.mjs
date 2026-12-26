import {roles} from '../access/scope.mjs';
import {PAGE,bold,clip,code,inline,off,p,pager,table,tail} from './blocks.mjs';

const ICONS={owner:'👑',admin:'🛡',manager:'🔧',user:'👤'};
const CHOICES=['user','manager','admin'];

// Authorized people and the bot's owner. These screens open only in private chats.
export function createPeopleSection({db,input,quick,effect,ask,stopAgent,rolesChanged=()=>{}}){
  // A dialog with the bot gives the current name; otherwise use the one Telegram gave
  // when the person was picked.
  function person(botId,userId,picked){
    const chat=db.getChat(botId,userId),profile=chat?JSON.parse(chat.json):{},saved=picked??db.sql.prepare('SELECT name,username FROM roles WHERE botId=? AND userId=?').get(botId,userId);
    const name=chat?.name||saved?.name,username=profile.username??saved?.username;
    return clip([name,username&&'@'+username].filter(Boolean).join(' · ')||String(userId),60);
  }
  function people(botId){
    const {ownerId}=db.getBot(botId);
    return [{userId:ownerId,role:'owner'},...db.sql.prepare('SELECT userId,role FROM roles WHERE botId=? AND userId!=?').all(botId,ownerId)]
      .map(x=>({...x,label:person(botId,x.userId)})).sort((a,b)=>roles[b.role]-roles[a.role]||a.userId-b.userId);
  }
  // Why the viewer may not change this person, or null.
  function obstacle(s,userId,next){
    const actor=db.role(s.botId,s.userId),current=db.role(s.botId,userId);
    if(current==='owner')return 'The owner changes only through /owner.';
    if(actor!=='owner'&&userId===s.userId)return 'You cannot change your own role.';
    if(actor!=='owner'&&(current==='admin'||next==='admin'))return 'Only the owner manages admins.';
    return null;
  }
  const demand=(s,userId,next)=>{const text=obstacle(s,userId,next);if(text)throw new Error(text);};
  const link=(button,x,go)=>p([inline(button(`${ICONS[x.role]} ${x.label}`,go,'link')),`  ${x.role}`]);

  function drawUsers(s,screen,button,v){
    const {items,total}=v.paged(people(s.botId),PAGE);
    return tail([p(['👥 ',bold('Users')]),...items.map(x=>link(button,x,{go:{name:'user',userId:x.userId,back:screen}})),pager({screen,total,size:PAGE},button)],v,button,[[button('➕ Add',{do:'users.add'})]]);
  }
  function drawUser(s,screen,button,v){
    const {userId}=screen,role=db.role(s.botId,userId),connected=Boolean(db.getChat(s.botId,userId));
    const choices=CHOICES.map(name=>inline(name===role?button('✓ '+name,{do:'refresh'},'success'):obstacle(s,userId,name)?off(name):button(name,{do:'user.role',role:name})));
    const blocks=[p([`${ICONS[role]??'👤'} `,bold(person(s.botId,userId,screen.picked))]),table([
      ['Role',role==='owner'?'owner':[...(role?[]:['not authorized  ']),...choices.flatMap((x,i)=>i?[' ',x]:[x])]],['Dialog',connected?'connected':'none'],
    ]),{type:'footer',text:['User ID: ',code(userId)]}];
    const note=role&&obstacle(s,userId);if(note)blocks.push({type:'footer',text:note});
    return tail(blocks,v,button,[[note||!role&&!connected?off('Delete'):button('Delete',{do:'user.delete'},'danger')],[button('↩️',{go:screen.back},'success'),button('🔄',{do:'refresh'},'success')]]);
  }
  function drawOwner(s,_screen,button,v){
    const {ownerId}=db.getBot(s.botId);
    return tail([p(['👑 ',bold('Bot owner')]),table([['Owner',person(s.botId,ownerId)],['User ID',code(ownerId)]])],v,button,
      [[...(s.userId===ownerId?[button('Transfer ownership',{go:{name:'heirs',page:0,back:{name:'owner'}}},'danger')]:[]),button('🔄',{do:'refresh'},'success')]]);
  }
  function drawHeirs(s,screen,button,v){
    const {items,total}=v.paged(people(s.botId).filter(x=>x.role!=='owner'),PAGE);
    const blocks=[p(['👑 ',bold('Choose the new owner')]),...items.map(x=>link(button,x,{do:'owner.transfer',userId:x.userId}))];
    if(!total)blocks.push(p('No other authorized users. Add the person in /user first.'));
    blocks.push(pager({screen,total,size:PAGE},button));return tail(blocks,v,button,[]);
  }

  return {
    screens:{users:{role:()=>'admin',draw:drawUsers},user:{role:()=>'admin',draw:drawUser},owner:{role:()=>'admin',draw:drawOwner},heirs:{role:()=>'owner',draw:drawHeirs}},
    actions:{
      'users.add'(s,_entry,cb){
        const {screen}=s;
        return effect(s,'admin','Preparing…',async()=>{
          await input.ask(s,cb,{picker:true,text:'Press “Choose a person” below, or reply to THIS message with a numeric user ID.',run:({user,text})=>{
            const userId=user?.id??(/^\s*\d+\s*$/.test(text)?Number(text):NaN);
            if(!Number.isSafeInteger(userId)||userId<=0)throw new Error('A user ID is a positive number.');
            if(userId===db.getBot(s.botId).telegramId)throw new Error('This is the ID of the bot itself.');
            s.screen={name:'user',userId,...(user?{picked:{name:user.name,username:user.username}}:{}),back:screen};
            return db.role(s.botId,userId)?'This person is already authorized.':'Choose a role to give access.';
          }});
          return 'Choose a person or reply with an ID below.';
        });
      },
      'user.role'(s,{role}){
        const {userId,picked}=s.screen;
        return quick(s,'admin',()=>{demand(s,userId,role);db.setRole(s.botId,userId,role,picked);rolesChanged(s.botId,[userId]);return `Role: ${role}.`;});
      },
      'user.delete'(s){
        const {screen}=s,{userId}=screen,name=person(s.botId,userId,screen.picked);
        return ask(s,{text:`Delete ${name}? They will lose access. Their private agent's dialog, context, notes and tasks will be deleted.`,role:'admin',status:'Deleting…',run:async()=>{
          demand(s,userId);
          db.sql.prepare('DELETE FROM roles WHERE botId=? AND userId=?').run(s.botId,userId);rolesChanged(s.botId,[userId]);
          await stopAgent(s.botId,userId,{leave:false});
          if(s.screen===screen)s.screen=screen.back;return `Deleted: ${name}.`;
        }});
      },
      'owner.transfer'(s,{userId}){
        const {screen}=s,name=person(s.botId,userId);
        return ask(s,{text:`Transfer ownership to ${name}? You will become an admin, and only the new owner can give it back.`,role:'owner',status:'Transferring…',run:()=>{
          if(!db.role(s.botId,userId))throw new Error('This person is no longer authorized.');
          db.transaction(()=>{db.setRole(s.botId,s.userId,'admin');db.sql.prepare('UPDATE bots SET ownerId=? WHERE botId=?').run(userId,s.botId);});
          if(s.screen===screen)s.screen=screen.back;
          rolesChanged(s.botId,[s.userId,userId]);return `Ownership transferred to ${name}.`;
        }});
      },
    },
  };
}
