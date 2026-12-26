import assert from 'node:assert/strict';

// Wraps a fake Telegram client so that controller panels get native-looking rich
// messages, and presses their buttons the way a user would.
export function withPanels(telegram={call:async()=>({})},{botUserId=42,date=()=>1}={}){
  let next=9000,current;const panels=new Map();
  const call=async(bot,method,args={},options)=>{
    const result=await telegram.call(bot,method,args,options);
    const ephemeral=args.ephemeral_message_parameters?.receiver_user_id;
    const native=()=>({message_id:ephemeral?0:++next,...(ephemeral?{ephemeral_message_id:++next,receiver_user:{id:ephemeral}}:{}),date:date(),from:{id:botUserId,is_bot:true},chat:{id:args.chat_id,type:args.chat_id>0?'private':'supergroup'}});
    if(method==='sendRichMessage'){current={...native(),rich_message:structuredClone(args.rich_message)};panels.set(current.ephemeral_message_id??current.message_id,current);return structuredClone(current);}
    if((method==='editMessageText'||method==='editEphemeralMessageText')&&args.rich_message){
      const old=panels.get(args.ephemeral_message_id??args.message_id);
      if(old){old.rich_message=structuredClone(args.rich_message);return structuredClone(old);}
    }
    if(method==='sendMessage'&&!result?.message_id&&!result?.ephemeral_message_id)return {...native(),text:args.text};
    return result;
  };
  const walk=(value,visit)=>{if(!value||typeof value!=='object')return;visit(value);for(const child of Object.values(value))walk(child,visit);};
  const buttons=()=>{const out=[];walk(current?.rich_message,v=>{if(typeof v.text==='string'&&(v.callback_data||v.disabled))out.push(v);});return out;};
  const find=name=>buttons().find(b=>b.text===name)??buttons().find(b=>b.text.includes(name));
  const text=value=>typeof value==='string'?value:Array.isArray(value)?value.map(text).join(''):value&&typeof value==='object'?value.type==='button'?`[${value.button.text}]`:value.buttons?value.buttons.map(b=>`[${b.text}]`).join(' '):value.cells?value.cells.map(r=>r.map(c=>text(c.text)).join(' | ')).join('\n'):text(value.text??value.blocks??''):'';
  return {
    telegram:{...telegram,call},buttons,find,
    get current(){return current;},
    text:()=>(current?.rich_message.blocks??[]).map(text).join('\n'),
    // Opens the panel with a command, presses one button and confirms if asked.
    async command(target,name,{user=1,chat=user,command='/agent',bot='b',message={}}={}){
      await target.receive(bot,{message:{message_id:++next,date:date(),from:{id:user},chat:{id:chat,type:chat>0?'private':'supergroup'},text:command,...message}});
      await this.press(target,name,{bot,user});if(find('Confirm')?.callback_data)await this.press(target,'Confirm',{bot,user});
    },
    async press(target,name,{bot='b',user=1,data,view}={}){
      // The model list is filled in after the card opens.
      for(let i=0;i<100&&!data&&!find(name)&&/Loading the model list/.test(this.text());i++)await new Promise(r=>setTimeout(r,5));
      const button=data?null:find(name);if(!data){assert(button,`missing button: ${name}\n${this.text()}`);assert(button.callback_data,`disabled button: ${name}`);}
      const callback={id:'cb-'+(++next),from:{id:user},data:data??button.callback_data,message:structuredClone(view??current)};
      return target.receive?target.receive(bot,{callback_query:callback}):target.callback(bot,callback);
    },
  };
}
