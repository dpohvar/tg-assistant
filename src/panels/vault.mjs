import {createVault} from '../storage/vault.mjs';
import {PAGE,bold,code,inline,p,pager,tail} from './blocks.mjs';

// Secret names. Values never enter this module.
export function createVaultSection({db,ask}){
  const vault=createVault(db),role=()=>'admin';
  function drawList(s,screen,button,v){
    const {items,total}=v.paged(vault.list(s.botId),PAGE),blocks=[p(['🔑 ',bold('Secrets')])];
    if(!total)blocks.push(p('No secrets are saved.'));
    for(const secret of items)blocks.push(p([inline(button(secret,{go:{name:'secret',secret,back:screen}},'link'))]));
    blocks.push(pager({screen,total,size:PAGE},button),p(['To add a secret: ',code('/vault set NAME VALUE')]));
    return tail(blocks,v,button,[]);
  }
  function drawCard(_s,screen,button,v){
    const blocks=[p(['🔑 ',bold(screen.secret)]),p(['To replace the value: ',code(`/vault set ${screen.secret} VALUE`)])];
    return tail(blocks,v,button,[[button('↩️',{go:screen.back},'success'),button('Delete',{do:'vault.delete'},'danger'),button('🔄',{do:'refresh'},'success')]]);
  }
  return {
    screens:{secrets:{role,draw:drawList},secret:{role,draw:drawCard,gone:(s,{secret})=>vault.list(s.botId).includes(secret)?'':'This secret no longer exists.'}},
    actions:{
      'vault.delete'(s){
        const {screen}=s,{secret}=screen;
        return ask(s,{text:`Delete the secret ${secret}? Agents of this bot lose access to it. The token itself stays valid at its service.`,role:'admin',status:'Deleting…',
          run:()=>{const found=vault.delete(s.botId,secret);if(s.screen===screen)s.screen=screen.back;return found?'Secret deleted.':'This secret no longer exists.';}});
      },
    },
  };
}
