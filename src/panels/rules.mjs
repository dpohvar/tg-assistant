import fs from 'node:fs';
import path from 'node:path';
import {RULES_MAX_BYTES,rulesText} from '../files/rules.mjs';
import {formatSize} from '../browse/render.mjs';
import {bold,off,p,table,tail} from './blocks.mjs';

const LINES=20,CHARS=1500;
export const RULES_EFFECT='The contexts of all agents of this bot will be reset. Notes, history and tasks stay.';
function preview(text){
  const lines=text.replace(/\r\n?/g,'\n').split('\n'),chars=[...lines.slice(0,LINES).join('\n')];
  return {text:chars.slice(0,CHARS).join('')||' ',short:lines.length>LINES||chars.length>CHARS};
}

// The bot rules (AGENTS.md) shared by all agents of the bot.
export function createRulesSection({config,host,input,effect,updateRules,fetchDocument}){
  function read(s){
    const file=path.join(config.dataDir,'rules',s.botId,'AGENTS.md');
    try{const bytes=fs.readFileSync(file);return {bytes,mtime:fs.statSync(file).mtime};}catch(error){if(error.code!=='ENOENT')throw error;return null;}
  }
  function draw(s,_screen,button,v){
    const draft=v.confirmation?.draft,current=read(s),text=draft??current?.bytes.toString('utf8');
    const blocks=[p(['📜 ',bold(draft===undefined?'Bot rules':'New bot rules')])];
    if(text===undefined)blocks.push(p('No rules are set.'));
    else{
      const shown=preview(text);
      blocks.push(table([['Size',formatSize(Buffer.byteLength(text))],...(draft===undefined?[['Updated',current.mtime.toISOString().slice(0,16).replace('T',' ')+' UTC']]:[])]),{type:'pre',text:shown.text});
      if(shown.short)blocks.push({type:'footer',text:'Preview of the beginning.'});
    }
    return tail(blocks,v,button,[[current?button('Download',{do:'rules.download'}):off('Download'),button('Replace',{do:'rules.replace'}),button('🔄',{do:'refresh'},'success')]]);
  }
  return {
    screens:{rules:{role:()=>'admin',draw}},
    actions:{
      'rules.download'(s,_entry,cb){
        const {view}=s;
        return effect(s,'admin','Sending…',async()=>{
          const current=read(s);if(!current)throw new Error('No rules are set.');
          if(!await host.send(s,view,cb,'sendDocument',{document:'attach://rules'},{uploads:[{name:'rules',filename:'AGENTS.md',bytes:current.bytes}]}))throw new Error('Telegram did not confirm the document.');
          return 'The rules are sent as a file.';
        });
      },
      'rules.replace'(s,_entry,cb){
        return effect(s,'admin','Preparing…',async()=>{
          await input.ask(s,cb,{documents:true,text:'Reply to THIS message with the new rules: a UTF-8 document, or text in one message. Put Markdown text in a code block; otherwise Telegram removes its markers.',run:async({text,document})=>{
            if(document?.file_size>RULES_MAX_BYTES)throw new Error('Rules exceed the 256 KiB limit.');
            const draft=rulesText(document?await fetchDocument(s.botId,document,{maxBytes:RULES_MAX_BYTES}).catch(error=>{throw /byte limit/.test(error.message)?new Error('Rules exceed the 256 KiB limit.'):new Error('The document could not be downloaded.');}):Buffer.from(text,'utf8'));
            s.confirmation={draft,text:`Replace the bot rules with this text? ${RULES_EFFECT}`,role:'admin',status:'Saving…',run:async()=>{await updateRules(s.botId,draft);return 'Rules updated. Agent contexts are being cleared.';}};
          }});
          return 'Reply to the request below with the new rules.';
        });
      },
    },
  };
}
