import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RpcProcess } from '../../src/codex/rpc.mjs';
test('RPC correlates requests, notifications and rejects unattended approvals', async t => {
  const rpc = new RpcProcess({ executable: process.execPath, args: ['test/fixtures/rpc-server.mjs'], cwd: process.cwd(), env: process.env });
  t.after(() => rpc.close());
  assert.deepEqual(await rpc.request('echo', { n: 1 }), { n: 1 });
  const notification = rpc.waitFor(m => m.method === 'changed');
  await rpc.request('trigger'); assert.equal((await notification).params.value, 1);
  const rejection = rpc.waitFor(m => m.method === 'rejected');
  await rpc.request('permission'); await rejection;
});
test('background event wait allows two hours before timing out', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const rpc={waiters:new Set()};let outcome='pending';
  const result=RpcProcess.prototype.waitFor.call(rpc,()=>false).then(()=>{outcome='completed';},error=>{outcome=error.code;});
  t.mock.timers.tick(600001);await Promise.resolve();assert.equal(outcome,'pending');
  t.mock.timers.tick(6599998);await Promise.resolve();assert.equal(outcome,'pending');
  t.mock.timers.tick(1);await result;assert.equal(outcome,'codex_event_timeout');assert.equal(rpc.waiters.size,0);
});
