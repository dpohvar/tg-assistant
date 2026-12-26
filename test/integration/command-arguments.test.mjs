import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArguments } from '../../src/commands/arguments.mjs';
test('arguments preserve code/pre and split at entity boundaries', () => {
 assert.deepEqual(parseArguments('file 1 file 2', [{type:'code',offset:7,length:6}]).map(a=>a.value), ['file','1','file 2']);
 assert.deepEqual(parseArguments('file 1file 2', [{type:'code',offset:0,length:6}]).map(a=>a.value), ['file 1','file','2']);
 assert.deepEqual(parseArguments('😀 x\ny', [{type:'pre',offset:3,length:3}]), [{type:'text',value:'😀'},{type:'pre',value:'x\ny'}]);
});
test('arguments reject unsupported formatting but allow Telegram lexical entities', () => {
 assert.throws(()=>parseArguments('hello',[{type:'bold',offset:0,length:5}]), /formatting/i);
 assert.deepEqual(parseArguments('https://a.test',[{type:'url',offset:0,length:14}]),[{type:'text',value:'https://a.test'}]);
});
import { openDatabase } from '../../src/storage/database.mjs';
import { createCommands } from '../../src/commands/router.mjs';
test('router uses the same parser for paths and master commands',async t=>{
 const db=openDatabase(':memory:'); t.after(()=>db.close()); db.registerBot({botId:'b',telegramId:42,username:'test',ownerId:1});
 const calls=[],opened=[],replies=[];
 const router=createCommands({db,config:{serviceOwnerId:1},telegram:{call:async(_b,_m,a)=>replies.push(a)},browse:{receive:async()=>false,open:async(_b,_m,dir)=>opened.push(dir)},master:{add:async(...args)=>{calls.push(args);return 'b';}},masterPanel:{receive:async()=>false,open:async()=>{}}});
 const msg=text=>({text,message_id:1,chat:{id:1,type:'private'},from:{id:1}});
 await router.handle('b',{...msg('/browse file name.txt'),entities:[{type:'code',offset:8,length:13}]});assert.deepEqual(opened,['file name.txt']);
 await router.handle('b',msg('/browse file name.txt'));assert.equal(opened.length,1);assert.match(replies.at(-1).text,/code format/);
 await router.handle('master',{...msg('/bot add 123:abc'),entities:[{type:'code',offset:9,length:7}]});
 assert.deepEqual(calls.pop(),['123:abc',1]);
 await router.handle('b',{...msg('/browse a'),entities:[{type:'bold',offset:8,length:1}]});
 assert.equal(opened.length,1);assert.match(replies.at(-1).text,/Unsupported formatting/);
});

test('ordinary newlines split arguments; pre newlines remain intact',()=>{
 assert.deepEqual(parseArguments('one\ntwo\r\nthree\tfour').map(a=>a.value),['one','two','three','four']);
});
