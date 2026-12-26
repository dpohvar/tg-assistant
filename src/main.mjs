import { ignoreHangup } from './service/signals.mjs';
import { verifyCodexVersion } from './codex/version.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { loadConfig } from './config.mjs';
import { openDatabase } from './storage/database.mjs';
import { createTelegram } from './telegram/api.mjs';
import { poll } from './telegram/polling.mjs';
import { CodexAgent } from './codex/threads.mjs';
import { reconcileModelSettings } from './codex/model-reconcile.mjs';
import { agentFailureDiagnostic } from './codex/diagnostics.mjs';
import { createController } from './controller.mjs';
import { retention } from './storage/retention.mjs';
import { acquireLock } from './service/lock.mjs';
import { Pollers } from './service/pollers.mjs';
import {createCommandMenus} from './commands/menus.mjs';
ignoreHangup();
const config = loadConfig(process.argv[2] ?? 'config.json');
await verifyCodexVersion(config.codexExecutable);
fs.mkdirSync(config.dataDir, { recursive: true }); const releaseLock = acquireLock(path.join(config.dataDir, 'controller.lock'));
const readyPath = path.join(config.dataDir, 'controller.ready');
const readyIdentity = fs.readFileSync(path.join(config.dataDir, 'controller.lock'), 'utf8');
fs.rmSync(readyPath, { force: true });
const db = openDatabase(path.join(config.dataDir, 'controller.sqlite'));
const tokens = new Map((config.initialBots ?? []).map(bot => [bot.botId, bot.tokenFile]));
const telegram = createTelegram({ getToken: botId => { const file = botId === 'master' ? config.masterTokenFile : tokens.get(botId) ?? db.getBot(botId)?.secretRef; return file ? fs.readFileSync(file, 'utf8').trim() : null; } });
({ id: config.masterTelegramId, username: config.masterUsername } = await telegram.call('master', 'getMe'));
for (const bot of config.initialBots ?? []) {
  const me = await telegram.call(bot.botId, 'getMe');
  if (me.id === config.masterTelegramId) throw new Error('Cannot register the master bot as a child.');
  if (!db.getBot(bot.botId)) db.registerBot({ botId: bot.botId, telegramId: me.id, username: me.username, ownerId: bot.ownerId ?? config.serviceOwnerId, defaultModel: config.defaultModel });
  db.sql.prepare('UPDATE bots SET secretRef=? WHERE botId=?').run(bot.tokenFile, bot.botId);
}
const agent = new CodexAgent({ db, config });
let modelReconcileJob, initialModelReconciliation = true, modelReconciliationStopped = false, pendingModelSettings = [];
const reconcileModels = () => {
  if (modelReconciliationStopped || modelReconcileJob) return modelReconcileJob;
  modelReconcileJob = reconcileModelSettings({db,models:()=>agent.models(),onlyUnresolved:!initialModelReconciliation,pending:pendingModelSettings,log:change=>console.info('model_setting_repaired',JSON.stringify(change))})
    .then(result=>{ initialModelReconciliation = false; pendingModelSettings = result.pending; if(result.unresolved) console.error('model_settings_unresolved',result.unresolved); })
    .catch(()=>console.error('model_catalog_unavailable'))
    .finally(()=>{modelReconcileJob=undefined;});
  return modelReconcileJob;
};
await Promise.race([reconcileModels(),new Promise(resolve=>setTimeout(resolve,2000))]);
const modelReconcileTimer = setInterval(reconcileModels,60000);
const keyPath = path.join(config.dataDir, 'secrets', 'cursor-key'); fs.mkdirSync(path.dirname(keyPath), { recursive: true, mode: 0o700 });
if (!fs.existsSync(keyPath)) fs.writeFileSync(keyPath, randomBytes(32), { flag: 'wx', mode: 0o600 });
const commandMenus = createCommandMenus({db,telegram,config,onError:({botId,scope,code})=>console.error('command_menu_failed',botId,scope,code)});
const controller = createController({ db, telegram, agent, config, commandMenus, cursorKey: fs.readFileSync(keyPath), onError: error => console.error('agent_failed',JSON.stringify(agentFailureDiagnostic(error))) });
await controller.ready;
const stop = new AbortController();
let cleanupJob;
const cleanupTimer = setInterval(() => { if (!cleanupJob) cleanupJob = retention({ db, config, telegram }).catch(() => console.error('cleanup_failed')).finally(() => { cleanupJob = null; }); }, 86400000);
controller.scheduler.recover();
const pollers = new Pollers((botId, signal) => poll({ botId, telegram, signal, getOffset: () => botId === 'master' ? Number(db.sql.prepare("SELECT value FROM controller_state WHERE key='master_offset'").get()?.value ?? 0) : db.getOffset(botId), setOffset: n => { if (botId === 'master') db.sql.prepare("INSERT INTO controller_state VALUES('master_offset',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(String(n)); else if (db.getBot(botId)) db.setOffset(botId, n); }, receive: controller.receive, onError: code => console.error(code) }), () => console.error('poll_failed'));
// Menus synchronize in the background; polling never waits for them.
const startBot = botId => { if(!stop.signal.aborted&&(botId==='master'||db.getBot(botId))){pollers.start(botId);commandMenus.start(botId);} };
config.onBotAdded = startBot;
config.onBotRemoved = botId => { commandMenus.close(botId); return pollers.remove(botId); };
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stop.abort(); commandMenus.close(); controller.close(); void pollers.close(); });
try {
  startBot('master'); for(const {botId} of db.sql.prepare('SELECT botId FROM bots').all())startBot(botId); fs.writeFileSync(readyPath, readyIdentity, { mode: 0o600 }); await pollers.wait();
} finally { modelReconciliationStopped=true; clearInterval(modelReconcileTimer); fs.rmSync(readyPath, { force: true }); clearInterval(cleanupTimer); commandMenus.close(); controller.close(); await pollers.close(); await commandMenus.idle(); await controller.idle(); await cleanupJob; await modelReconcileJob; db.close(); releaseLock(); }
