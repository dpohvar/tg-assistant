import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {BrowseFiles,MAX_BYTES} from './files.mjs';
import {renderBrowse} from './render.mjs';
import {rulesText} from '../files/rules.mjs';
import {RULES_EFFECT} from '../panels/rules.mjs';
import {topicIdOf} from '../telegram/topics.mjs';
import {createPanelHost,PANEL_TTL,address,identity,sameAddress} from '../panels/host.mjs';
import {createInputRequests} from '../panels/input.mjs';
import {renderGit} from './render-git.mjs';
import {cleanTemp,tempStats} from '../files/cleanup.mjs';
import {formatSize} from './render.mjs';

const CACHE_BYTES=64*1024*1024;
const noop=()=>{};

export function createBrowse({db,config,telegram,fetchDocument,updateRules,git,peers,now=Date.now,onError=noop,run=(_bot,fn)=>fn()}){
  const operations=new Map();
  const gated=(bot,fn)=>{const job=(operations.get(bot)??Promise.resolve()).catch(noop).then(()=>run(bot,fn));operations.set(bot,job);job.finally(()=>{if(operations.get(bot)===job)operations.delete(bot);}).catch(noop);return job;};
  const role=(bot,user)=>{if(!db.getBot(bot)||!['admin','owner'].includes(db.role(bot,user)))throw new Error('Access denied. Admin or owner required.');};
  const host=createPanelHost({db,telegram,now,onError,prefix:'br',name:'Browse',again:'Send /browse again.',gate:gated,authorize:s=>role(s.botId,s.userId),draw,act:action,errorText,observe,
    onDispose:s=>{input.cancel(s);s.invitation=null;s.cache.clear();s.attachment=null;},
    // Telegram may reject one optional image preview; redraw without it.
    retryRejected(s,meta){
      const id=meta?.image;if(!id)return false;
      if(s.failedImages.size>=256)s.failedImages.delete(s.failedImages.values().next().value);
      s.failedImages.add(id);s.cache.delete(id);s.status='Image preview unavailable; the file can still be downloaded.';return true;
    }});
  const {assert,publish,operation}=host,input=createInputRequests({db,telegram,host,now,peers});
  const plural=(n,one)=>`${n} ${one}${n===1?'':'s'}`;
  const hasGit=s=>Boolean(git)&&s.private;
  // The panel opens at once; Git answers later and only adds its lines.
  async function readGit(s){
    try{s.git=await git.read(s.botId);}catch(error){onError(error);s.git={configured:true,error:'git_failed',description:'Git status could not be read.'};}
    return s.git;
  }
  function loadGit(s){
    if(!hasGit(s)||s.screen!=='git'&&s.path!=='.')return;
    const {view}=s;host.track(readGit(s).then(()=>{if(s.active&&s.view===view&&!s.busy&&(s.screen==='git'||s.path==='.'))return publish(s,{keep:true});}).catch(onError));
  }
  function show(s,target){input.cancel(s);s.screen='files';s.path=target;s.page=0;s.attachment=null;s.confirmation=null;}
  // Paths the session remembers follow the object that moved.
  function moved(s,plan){
    const follow=p=>p===plan.source||p?.startsWith(plan.source+'/')?plan.destination+p.slice(plan.source.length):p;
    if(s.cut&&!plan.open){s.clipboard=null;s.cut=false;}else s.clipboard=follow(s.clipboard);
    if(plan.open)show(s,plan.destination);else if(follow(s.path)!==s.path)show(s,follow(s.path));
    return `Moved: ${plan.source} → ${plan.destination}`;
  }
  async function change(s,plan,assert){
    if(plan.conflict){s.confirmation=plan;return;}
    await mutate(s,plan,assert);return plan.kind==='move'?moved(s,plan):'Done.';
  }
  async function syncGit(s,message){
    const result=await git.sync(s.botId,message);await readGit(s);clearMedia(s);
    if(result.push!=='ok')return `Failed: ${result.push==='failed'?`Git commit or push failed.${result.commit?` The local commit ${result.commit} was created.`:''} Check the changes and try again.`:result.description}`;
    return result.commit?`Synced. Commit ${result.commit}.`:'Pushed.';
  }
  function errorText(s,error){if(error.code==='ENOENT')return 'File or directory no longer exists.';if(error.code==='EACCES'||error.code==='EPERM')return 'File access denied.';return String(error.message??'Operation failed.').replaceAll(s.files.store.root,'[bot root]').slice(0,500);}
  function cache(s,id,item){
    const old=s.cache.get(id);if(old)return old;
    let size=[...s.cache.values()].reduce((n,e)=>n+e.bytes.length,0);
    for(const [key,value] of s.cache){if(size+item.bytes.length<=CACHE_BYTES)break;if(s.attachment===value)continue;s.cache.delete(key);size-=value.bytes.length;}
    if(size+item.bytes.length>CACHE_BYTES)throw new Error('Prepared media cache is full. Open another object and retry.');
    item={...item,key:id};s.cache.set(id,item);return item;
  }
  function observe(s,view,m){
    for(const entry of view.meta?.manifest??[]){
      const block=m.rich_message?.blocks?.[entry.index];let file=block?.[entry.role];
      if(Array.isArray(file))file=[...file].sort((a,b)=>(b.width??0)*(b.height??0)-(a.width??0)*(a.height??0))[0];
      if(file?.file_id&&s.cache.has(entry.key))s.cache.get(entry.key).fileId=file.file_id;
    }
  }
  function clearMedia(s){s.cache.clear();s.attachment=null;}
  async function mutate(s,plan,assert){try{await s.files.apply(plan,{assert});}finally{clearMedia(s);}}
  function draw(s,button){
      if(s.screen==='git')return {rich:renderGit({git:s.git,confirmation:s.confirmation,status:s.status},button)};
      let info;
      try{info=s.files.info(s.path);}catch(error){if(error.code!=='ENOENT'&&error.code!=='ENOTDIR')throw error;s.path=path.posix.dirname(s.path);s.page=0;s.attachment=null;info=s.files.info(s.path);}
      let entries=info.directory?s.files.list(s.path):[],preview=info.directory?null:s.files.preview(s.path),image;
      let gallery;
      if(!info.directory){
        const siblings=s.files.list(path.posix.dirname(info.path)),files=siblings.filter(entry=>!entry.directory);
        const index=files.findIndex(entry=>entry.path===info.path);
        if(index<0)throw new Error('Gallery file is no longer available. Refresh the directory.');
        gallery={index,total:files.length,previous:files[index-1]?.path,next:files[index+1]?.path,backPage:Math.floor(siblings.findIndex(entry=>entry.path===info.path)/10)};
      }
      s.page=Math.min(s.page,Math.max(0,Math.ceil(entries.length/10)-1));
      if(!info.directory){const id=`photo:${info.path}:${info.version}`;if(!s.failedImages.has(id)){image=s.cache.get(id);if(!image){const prepared=s.files.image(info.path);if(prepared)image=cache(s,id,prepared);}}}
      let clipboardDirectory=false;try{clipboardDirectory=s.clipboard&&s.files.info(s.clipboard).directory;}catch{}
      const manifest=[],uploads=[];
      const media=(entry,type,index)=>{
        manifest.push({key:entry.key,role:type,index});if(entry.fileId)return entry.fileId;
        const name='browse_media_'+uploads.length;uploads.push({name,bytes:entry.bytes,filename:entry.filename});return 'attach://'+name;
      };
      const rich=renderBrowse({info,entries,page:s.page,gallery,preview,image,attachment:s.attachment,clipboard:s.clipboard,cut:s.cut,clipboardDirectory,temp:info.path==='.temp'?tempStats(s.files.store.root):null,git:hasGit(s)?s.git??{}:null,confirmation:s.confirmation,status:s.status,busy:s.busy},button,media);
      return {rich,uploads,meta:{manifest,image:image?.key}};
  }
  async function invitation(s,cb,selected,view){
    if(s.view!==view)return;
    const info=s.files.info(selected),text=`Attach a document as a reply to THIS message to ${info.directory?'upload into':'replace'} ${selected}.`;
    const result=await host.say(s,view,cb,text);
    assert(s);if(s.view!==view)return;
    if(!result)throw new Error('Upload invitation address was not confirmed.');
    s.invitation={address:address(result),fingerprint:identity(result),target:info.path,targetDirectory:info.directory,targetVersion:info.version,topic:topicIdOf(result),expires:now()+PANEL_TTL,view};s.status='Reply to the upload invitation with a document.';
  }
  async function action(s,entry,cb){
    const files=s.files,selected=s.path,view=s.view;
    if(entry.action==='git'){input.cancel(s);s.screen='git';s.confirmation=null;s.status='';await publish(s);loadGit(s);return;}
    if(['open','page','refresh','copy','cut','cancel'].includes(entry.action)){
      if(entry.action==='open'){const info=files.info(entry.path);if(entry.file&&info.directory)throw new Error('Gallery file is no longer available.');show(s,entry.path);s.page=entry.page??0;}
      if(entry.action==='page')s.page=entry.page;
      if(['copy','cut'].includes(entry.action)){files.info(s.path);s.clipboard=s.path;s.cut=entry.action==='cut';}
      if(entry.action==='cancel')s.confirmation=null;
      s.status='';await publish(s);if(['open','refresh'].includes(entry.action))loadGit(s);return;
    }
    if(entry.action==='sync')return operation(s,'Checking changes…',async()=>{
      const state=await readGit(s);if(state.error)throw new Error(state.description);
      if(!state.configured)throw new Error('Git is not set up.');
      if(!state.files.length)return state.commits.length?syncGit(s,''):'Everything is already synced.';
      await input.ask(s,cb,{text:`Reply to THIS message with a commit message for ${plural(state.files.length,'changed file')}.`,status:'Syncing…',run:({text})=>syncGit(s,text)});
      return 'Reply to the request below with a commit message.';
    });
    if(entry.action==='clean')return operation(s,'Cleaning up…',async()=>{
      const {root}=files.store,before=tempStats(root),errors=cleanTemp(root),after=tempStats(root);clearMedia(s);
      return `Deleted: ${plural(before.files-after.files,'file')}, ${formatSize(before.bytes-after.bytes)}.${errors.length?` Not deleted: ${errors.length}. ${errors.slice(0,3).join('; ')}`:''}`;
    });
    if(entry.action==='move'){
      if(!s.clipboard||!s.cut)throw new Error('Nothing is cut.');const source=s.clipboard;
      return operation(s,'Moving…',async assert=>change(s,await files.planMove(source,selected==='.'?path.posix.basename(source):`${selected}/${path.posix.basename(source)}`),assert));
    }
    if(entry.action==='rename')return operation(s,'Preparing…',async()=>{
      files.info(selected);
      await input.ask(s,cb,{text:`Reply to THIS message with a new name for ${selected}.\nTo move it, send a path from the root, for example archive/${path.posix.basename(selected)}`,
        run:async({text})=>change(s,{...await files.planMove(selected,files.resolve(text,path.posix.dirname(selected))),open:true},()=>assert(s))});
      return 'Reply to the request below with a new name.';
    });
    if(entry.action==='edit')return operation(s,'Preparing…',async()=>{
      const info=files.info(selected);
      await input.ask(s,cb,{text:`Reply to THIS message with the new text of ${selected}. It replaces the whole file. Put Markdown or code in a code block; otherwise Telegram removes its markers.`,run:async({text})=>{
        if(files.missing(selected)||files.info(selected).version!==info.version)throw new Error('The file has changed since your request. Look at it and press Edit again.');
        // Telegram trims the final line break of a message.
        const ending=files.read(selected).at(-1)===10&&!text.endsWith('\n')?'\n':'';
        await mutate(s,await files.planUpload(selected,path.posix.basename(selected),Buffer.from(text+ending)),()=>assert(s));return 'Saved.';
      }});
      return 'Reply to the request below with the new text.';
    });
    if(entry.action==='create')return operation(s,'Preparing…',async()=>{
      await input.ask(s,cb,{text:`Reply to THIS message with a name for a new file in ${selected==='.'?'the root':selected}.\nTo create it elsewhere, send a path from the root.`,run:({text})=>{
        const target=files.resolve(text,selected);files.create(target);show(s,target);return 'Created. Press Edit to add text.';
      }});
      return 'Reply to the request below with a file name.';
    });
    if(entry.action==='upload')return operation(s,'Preparing upload invitation…',async()=>invitation(s,cb,selected,view));
    if(entry.action==='download'){
      s.attachment=null;
      return operation(s,files.info(selected).directory?'Creating archive…':'Uploading…',async assert=>{
        const media=await files.archive(selected,{assert});assert();
        for(const [key,value] of s.cache)if(value.path===selected&&key.startsWith('document:'))s.cache.delete(key);
        const id='document:'+selected+':'+randomBytes(8).toString('hex');const item=cache(s,id,{...media,path:selected});
        if(s.path===selected)s.attachment=item;
      });
    }
    if(entry.action==='rules')return operation(s,'Checking the file…',async()=>{
      const {version}=files.info(selected);rulesText(files.read(selected));
      if(s.view===view)s.confirmation={kind:'rules',source:selected,version,note:RULES_EFFECT};
    });
    if(entry.action==='delete')return operation(s,'Preparing deletion…',async assert=>{const plan=await files.planDelete(selected,{assert});if(s.view===view)s.confirmation=plan;});
    if(entry.action==='paste'){
      if(!s.clipboard)throw new Error('Clipboard is empty.');const source=s.clipboard,target=s.path;
      return operation(s,'Preparing copy…',async assert=>{const plan=await files.planCopy(source,target,{assert});if(plan.conflict){if(s.view===view)s.confirmation=plan;}else await mutate(s,plan,assert);});
    }
    if(entry.action==='confirm'){
      const plan=s.confirmation;if(!plan)throw new Error('Confirmation expired.');s.confirmation=null;
      if(plan.kind==='setup')return operation(s,'Cloning the repository…',async()=>{
        await git.setup(s.botId,plan.setup);clearMedia(s);s.clipboard=null;s.cut=false;s.path='.';s.page=0;await readGit(s);return 'The repository is connected. Agent contexts are cleared.';
      },{gated:false});
      if(plan.kind==='rules')return operation(s,'Updating the rules…',async assert=>{
        const text=await gated(s.botId,()=>{if(files.info(plan.source).version!==plan.version)throw new Error('The file has changed. Check it and repeat.');return rulesText(files.read(plan.source));});
        assert();await updateRules(s.botId,text);return 'Rules updated. Agent contexts are being cleared.';
      },{gated:false});
      return operation(s,plan.kind==='delete'?'Deleting…':plan.kind==='copy'?'Copying…':plan.kind==='move'?'Moving…':'Saving upload…',async assert=>{
        await mutate(s,plan,assert);if(plan.kind==='move')return moved(s,plan);
        if(plan.kind==='delete'&&(s.path===plan.source||s.path.startsWith(plan.source+'/'))){s.path=path.posix.dirname(plan.source);s.page=0;}
      });
    }
  }
  return {
    // `setup` holds the arguments of /git setup; `drop` deletes the command that carries
    // a token before anything else is sent.
    async open(botId,message,dir='.',{hint='',nearest=false,screen='files',setup,drop}={}){
      role(botId,message.from?.id);
      if(!config?.botsDir)throw new Error('Browse is unavailable here.');
      let confirmation=null;
      if(screen==='git'||setup)if(!git)throw new Error('Git is unavailable here.');
      if(setup){
        const plan=git.parse(botId,setup);message={...message,unquoted:true};
        if(!await drop())hint='The command could not be deleted. Delete it yourself: it may contain a token.';
        const state=await git.read(botId).catch(()=>({error:true}));
        const lost=!state.configured?'':state.error?' Local changes could not be counted.':` This discards ${plural(state.files.length,'changed file')} and ${plural(state.commits.length,'unpushed commit')}.`;
        screen='git';confirmation={kind:'setup',setup:plan,text:`Replace all files of this bot with branch ${plan.branch} of ${plan.remote}?${lost} Ignored files are deleted too; .temp stays. The contexts of all agents of this bot will be reset.`};
      }
      const opening=host.open(botId,message,()=>({files:new BrowseFiles(path.join(config.botsDir,botId)),cache:new Map(),failedImages:new Set(),page:0,path:'.',screen:'files',cut:false}),s=>{
        // Validate before replacing a working view. An invalid path is not root fallback.
        const target=s.files.initial(dir,{nearest});
        return ()=>{show(s,target);Object.assign(s,{screen,confirmation,private:message.chat.type==='private',invitation:null,git:null});if(!s.busy)s.status=hint;};
      });
      await opening;const s=host.get(botId,message.from.id);if(s?.active)loadGit(s);
    },
    callback:host.callback,
    async receive(botId,message){return await input.receive(botId,message)||await this.upload(botId,message);},
    async upload(botId,message){
      const s=host.get(botId,message.from?.id),entry=s?.invitation,quoted=message.reply_to_message;
      if(!entry||!message.document||!sameAddress(entry.address,quoted))return false;
      if(entry.expires<=now()){s.invitation=null;return true;}
      if(message.sender_chat||message.edit_date||quoted.sender_chat||quoted.edit_date||quoted.forward_origin||message.chat.id!==entry.address.chatId||topicIdOf(message)!==entry.topic||identity(quoted)!==entry.fingerprint)return true;
      try{
        assert(s);if(s.busy||s.unknown)return true;
        s.touched=now();
        await operation(s,'Receiving upload…',async assert=>{
          if(message.document.file_size>MAX_BYTES)throw new Error('Upload exceeds the 32 MiB browse limit.');
          if(s.files.info(entry.target).version!==entry.targetVersion)throw new Error('Upload target changed. Request a new invitation.');
          const bytes=await fetchDocument(botId,message.document,{maxBytes:MAX_BYTES});assert();
          // Admission consumed this exact invitation before the async fetch. A new
          // browse transfers the operation; it does not retarget or cancel it.
          if(s.files.info(entry.target).version!==entry.targetVersion)throw new Error('Upload target changed. Request a new invitation.');
          const plan=await s.files.planUpload(entry.target,message.document.file_name??'document',bytes,{assert});
          if(plan.conflict)s.confirmation=plan;else await mutate(s,plan,assert);
          s.invitation=null;
        });
      }catch(error){onError(error);}
      return true;
    },
    close:host.close,idle:host.idle,
  };
}
