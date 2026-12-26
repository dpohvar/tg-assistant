import test from 'node:test';
import assert from 'node:assert/strict';
import {menuFor,sectionsFor} from '../../src/commands/registry.mjs';
import {helpSections} from '../../src/commands/help.mjs';

const FILES=['browse','ls','cat','download','upload','edit','mv','rm'];
const PRIVATE_ADMIN=['help','start','agent','task','chat','rules','ws','widget','user','owner','git','temp','vault','mcp',...FILES];
const GROUP_ADMIN=['say','help','agent','task','chat','triggers','rules','ws','widget',...FILES];
const expected=[
  [{role:null},[]],
  [{role:'user'},['help','start','agent','task','chat']],
  [{role:'manager'},['help','start','agent','task','chat']],
  [{role:'admin'},PRIVATE_ADMIN],
  [{role:'owner'},PRIVATE_ADMIN],
  [{role:null,group:true},['say','help']],
  [{role:'user',group:true},['say','help']],
  [{role:'manager',group:true},['say','help','agent','task','chat','triggers']],
  [{role:'admin',group:true},GROUP_ADMIN],
  [{role:'owner',group:true},GROUP_ADMIN],
  [{master:true},['help','bot','usage']],
];
for(const [options,names] of expected)test(`command menu for ${JSON.stringify(options)}`,()=>{
  const menu=menuFor(options);
  assert.equal(menu.length,names.length);
  assert.deepEqual(new Set(menu.map(c=>c.command)),new Set(names));
  for(const entry of menu){
    assert(entry.description.length>=1&&entry.description.length<=256);
    if(options.group)assert.equal(entry.is_ephemeral,true);else assert(!('is_ephemeral' in entry));
  }
});
for(const [options] of expected)test(`help sections agree with the registry for ${JSON.stringify(options)}`,()=>{
  assert.deepEqual(new Set(Object.keys(helpSections(options))),sectionsFor(options));
});
