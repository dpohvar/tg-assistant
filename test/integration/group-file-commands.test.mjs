import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {panelFixture,GROUP} from '../helpers/control-panel.mjs';

function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'group-files-')),wiki=path.join(root,'bots','b','wiki');
  fs.mkdirSync(path.join(wiki,'My notes'),{recursive:true});fs.writeFileSync(path.join(wiki,'source.txt'),'hello');fs.writeFileSync(path.join(wiki,'My notes','a b.txt'),'spaces');
  const f=panelFixture(t,{config:{botsDir:path.join(root,'bots'),dataDir:path.join(root,'data')}});t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const files=()=>fs.readdirSync(wiki,{recursive:true}).sort().map(n=>n+(fs.statSync(path.join(wiki,n)).isFile()?':'+fs.readFileSync(path.join(wiki,n),'utf8'):''));
  return {...f,files,root};
}

for(const chat of [GROUP,1])test(`former file commands open the browser and change nothing in ${chat<0?'a group':'a private chat'}`,async t=>{
  const f=fixture(t),before=f.files();
  for(const [text,shown,hint] of [['/ls wiki',/📄 source.txt/,/\/ls was replaced/],['/cat wiki/source.txt',/hello/,/\/cat was replaced/],['/download wiki/source.txt',/hello/,/Press “Download”/],
    ['/upload wiki/new.txt',/📄 source.txt/,/Press “Upload”/],['/mv wiki/source.txt wiki/b.txt',/hello/,/“Move here”/],['/rm wiki/source.txt',/hello/,/Press “Delete”/]]){
    await f.send(text,{chat});assert.match(f.text(),shown,text);assert.match(f.text(),hint,text);
  }
  const edit='/edit wiki/source.txt new';await f.send(edit,{chat,entities:[{type:'pre',offset:22,length:3}]});assert.match(f.text(),/Press “Edit”/);
  const spaced='/cat wiki/My notes/a b.txt';await f.send(spaced,{chat,entities:[{type:'code',offset:5,length:21}]});assert.match(f.text(),/spaces/);
  assert.deepEqual(f.files(),before);assert.equal(f.of('sendDocument').length,0);
  if(chat<0)for(const args of f.of('sendRichMessage'))assert.equal(args.ephemeral_message_parameters.receiver_user_id,1);
});

test('a document sent in reply to /upload is not saved but opens its folder',async t=>{
  const f=fixture(t),before=f.files(),chat={id:1,type:'private'};
  await f.send(undefined,{document:{file_id:'doc',file_name:'x.txt'},reply_to_message:{message_id:5,date:1,from:{id:1},chat,text:'/upload wiki/x.txt'}});
  assert.match(f.text(),/Press “Upload”/);assert.deepEqual(f.files(),before);
});

test('files require the current admin role, and paths outside the bot folder stay unreachable',async t=>{
  const f=fixture(t),before=f.files();fs.writeFileSync(path.join(f.root,'bots','outside.txt'),'outside');
  for(const user of [2,3])for(const text of ['/browse wiki','/ls wiki','/rm wiki/source.txt','/rules']){await f.send(text,{user,chat:GROUP});assert.match(f.lastText(),/Access denied/);}
  assert.equal(f.of('sendRichMessage').length,0);
  for(const text of ['/cat ../outside.txt','/rm .git/config','/browse ../outside.txt'])await f.send(text,{chat:GROUP});
  assert.equal(JSON.stringify(f.calls).includes('"outside"'),false);assert.deepEqual(f.files(),before);
  for(const text of ['/git','/temp','/git setup main https://e.com/r'])await f.send(text,{chat:GROUP}),assert.match(f.lastText(),/only in a private chat/);
});

test('/git and /temp open their screens in a private chat; former forms run nothing',async t=>{
  const f=fixture(t);await f.send('/git');assert.match(f.text(),/🌿 Git/);assert.match(f.text(),/not set up/);
  await f.send('/git sync A message');assert.match(f.text(),/Press “Sync”/);await f.send('/temp cleanup');assert.match(f.text(),/Path: \.temp|🏠/);
});

test('/browse documents its single form in help',async t=>{
  const f=fixture(t);await f.send('/help browse',{chat:GROUP});assert.match(f.lastText(),/\/browse \[PATH\]/);assert.doesNotMatch(f.lastText(),/\/ls|\/rm/);
});
