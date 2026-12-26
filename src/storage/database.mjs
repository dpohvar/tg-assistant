import { richText } from '../telegram/short-message.mjs';
import {topicIdOf} from '../telegram/topics.mjs';
import {createTopicStore} from './topics.mjs';
import {createUsageStore} from './usage.mjs';
import { DatabaseSync } from 'node:sqlite';
import {migrateWidgets} from '../widgets/migrate.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export function openDatabase(filename) {
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  const sql = new DatabaseSync(filename, { timeout: 5000 });
  sql.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');
  try {
    sql.exec('BEGIN IMMEDIATE');
    sql.exec('CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY)');
    const version = sql.prepare('SELECT COALESCE(MAX(version),0) AS version FROM schema_migrations').get().version;
    if (version > 24) throw new Error('Database uses a newer schema than this controller supports.');
    for (let n = 1; n <= 20; n++) if (!sql.prepare('SELECT 1 FROM schema_migrations WHERE version=?').get(n)) {
      sql.exec(fs.readFileSync(new URL(`./migrations/${String(n).padStart(3, '0')}.sql`, import.meta.url), 'utf8'));
    }
    if(version<15)migrateWidgets(sql);
    if(version<11){
      const topics=createTopicStore({sql,getChat:(botId,chatId)=>sql.prepare('SELECT * FROM chats WHERE botId=? AND chatId=?').get(botId,chatId)});
      for(const row of sql.prepare('SELECT botId,json FROM messages WHERE topicId IS NOT NULL ORDER BY date,messageId').all())topics.observeMessage(row.botId,JSON.parse(row.json));
    }
    if (!sql.prepare('SELECT 1 FROM schema_migrations WHERE version=21').get())
      sql.exec(fs.readFileSync(new URL('./migrations/021.sql',import.meta.url),'utf8'));
    if (!sql.prepare('SELECT 1 FROM schema_migrations WHERE version=22').get())
      sql.exec(fs.readFileSync(new URL('./migrations/022.sql',import.meta.url),'utf8'));
    if (!sql.prepare('SELECT 1 FROM schema_migrations WHERE version=23').get())
      sql.exec(fs.readFileSync(new URL('./migrations/023.sql',import.meta.url),'utf8'));
    if (!sql.prepare('SELECT 1 FROM schema_migrations WHERE version=24').get())
      sql.exec(fs.readFileSync(new URL('./migrations/024.sql',import.meta.url),'utf8'));
    sql.exec('COMMIT');
  } catch (error) { try { sql.exec('ROLLBACK'); } finally { sql.close(); } throw error; }
  const getBot = botId => sql.prepare('SELECT * FROM bots WHERE botId=?').get(botId) ?? null;
  const chatObservers=new Set();
  const db = {
    sql, close: () => sql.close(),
    onChatObserved(fn){chatObservers.add(fn);return ()=>chatObservers.delete(fn);},
    transaction(fn) { sql.exec('BEGIN IMMEDIATE'); try { const result = fn(); if (result?.then) throw new Error('Transactions must be synchronous'); sql.exec('COMMIT'); return result; } catch (error) { sql.exec('ROLLBACK'); throw error; } },
    registerBot(bot) {
      sql.prepare('INSERT INTO bots(botId,telegramId,username,ownerId,defaultModel,defaultEffort) VALUES(?,?,?,?,?,?)').run(bot.botId, bot.telegramId, bot.username, bot.ownerId, bot.defaultModel ?? 'gpt-6.1-sol', bot.defaultEffort ?? null);
      createUsageStore(db).sync();
    },
    getBot,
    role(botId, userId) { if (getBot(botId)?.ownerId === userId) return 'owner'; return sql.prepare('SELECT role FROM roles WHERE botId=? AND userId=?').get(botId, userId)?.role ?? null; },
    // Telegram names a picked person only once, so an absent profile keeps the stored one.
    setRole(botId, userId, role, profile) {
      sql.prepare('INSERT INTO roles(botId,userId,role) VALUES(?,?,?) ON CONFLICT(botId,userId) DO UPDATE SET role=excluded.role').run(botId, userId, role);
      if (profile) sql.prepare('UPDATE roles SET name=?,username=? WHERE botId=? AND userId=?').run(profile.name ?? null, profile.username ?? null, botId, userId);
    },
    saveChat(botId, chat, {observeTopics=true} = {}) {
      for(const observe of chatObservers)observe(botId,chat);
      sql.prepare('INSERT INTO chats(botId,chatId,chatType,name,json) VALUES(?,?,?,?,?) ON CONFLICT(botId,chatId) DO UPDATE SET chatType=excluded.chatType,name=excluded.name,json=excluded.json').run(botId, chat.id, chat.type, chat.title ?? [chat.first_name, chat.last_name].filter(Boolean).join(' '), JSON.stringify(chat));
      if(observeTopics&&chat.is_forum)sql.prepare('INSERT OR IGNORE INTO topics(botId,chatId,topicId) VALUES(?,?,1)').run(botId,chat.id);
    },
    getChat(botId, chatId) { return sql.prepare('SELECT * FROM chats WHERE botId=? AND chatId=?').get(botId, chatId) ?? null; },
    agent(botId, chatId) { return sql.prepare('SELECT * FROM agents WHERE botId=? AND chatId=?').get(botId, chatId) ?? null; },
    ensureAgent(botId, chatId) {
      const existing = this.agent(botId, chatId); if (existing) return existing;
      sql.prepare('UPDATE chats SET agentEnabled=1 WHERE botId=? AND chatId=?').run(botId,chatId);
      const bot = getBot(botId); if (!bot) throw new Error('Unknown bot');
      const agentId = 'a' + randomUUID().replaceAll('-', '');
      sql.prepare('INSERT INTO agents(agentId,botId,chatId,model,effort,createdAt) VALUES(?,?,?,?,?,?)').run(agentId, botId, chatId, bot.defaultModel, bot.defaultEffort, Date.now());
      return this.agent(botId, chatId);
    },
    migrateChat(botId,oldId,chat) {
      const old=this.getChat(botId,oldId);if(!old)return;
      this.transaction(()=>{
        sql.exec('PRAGMA defer_foreign_keys=ON');
        const existing=this.getChat(botId,chat.id);
        if(existing && (this.agent(botId,chat.id)||sql.prepare('SELECT 1 FROM messages WHERE botId=? AND chatId=?').get(botId,chat.id)||sql.prepare('SELECT 1 FROM topics WHERE botId=? AND chatId=?').get(botId,chat.id)))throw new Error('Migration target already contains dialog data.');
        this.saveChat(botId,chat,{observeTopics:false});
        sql.prepare('UPDATE chats SET agentEnabled=?,triggers=? WHERE botId=? AND chatId=?').run(old.agentEnabled,old.triggers,botId,chat.id);
        for(const table of ['agents','messages','button_state','topics','button_rollbacks'])sql.prepare(`UPDATE ${table} SET chatId=? WHERE botId=? AND chatId=?`).run(chat.id,botId,oldId);
        const rewriteControlRoute=value=>{if(!value||typeof value!=='object')return;if(value.botId===botId&&value.chatId===oldId)value.chatId=chat.id;for(const child of Object.values(value))rewriteControlRoute(child);};
        for(const table of ['button_rollbacks','agent_control_replies','agent_compactions','agent_work']){
          const key={button_rollbacks:'eventId',agent_control_replies:'replyId',agent_compactions:'operationId',agent_work:'workId'}[table];
          for(const row of sql.prepare(`SELECT t.${key},t.data FROM ${table} t JOIN agents a ON a.agentId=t.agentId WHERE a.botId=?`).all(botId)){const data=JSON.parse(row.data);rewriteControlRoute(data);sql.prepare(`UPDATE ${table} SET data=? WHERE ${key}=?`).run(JSON.stringify(data),row[key]);}
        }
        for(const row of sql.prepare('SELECT viewId,message FROM widget_views WHERE botId=? AND chatId=?').all(botId,oldId)){
          const message=row.message?JSON.parse(row.message):null;if(message?.chat)message.chat={...message.chat,...chat};
          sql.prepare('UPDATE widget_views SET chatId=?,chatType=?,message=? WHERE viewId=?').run(chat.id,chat.type,message?JSON.stringify(message):null,row.viewId);
        }
        for(const candidate of sql.prepare('SELECT viewId,target FROM widget_publication_candidates WHERE botId=?').all(botId)){
          const target=JSON.parse(candidate.target);
          if(target.chatId===oldId){target.chatId=chat.id;sql.prepare('UPDATE widget_publication_candidates SET target=? WHERE viewId=?').run(JSON.stringify(target),candidate.viewId);}
        }
        if(chat.is_forum)sql.prepare('INSERT OR IGNORE INTO topics(botId,chatId,topicId) VALUES(?,?,1)').run(botId,chat.id);
        for(const row of sql.prepare('SELECT messageId,json FROM messages WHERE botId=? AND chatId=?').all(botId,chat.id)){const m=JSON.parse(row.json);m.chat={...m.chat,...chat};sql.prepare('UPDATE messages SET json=? WHERE botId=? AND chatId=? AND messageId=?').run(JSON.stringify(m),botId,chat.id,row.messageId);}
        sql.prepare('DELETE FROM chats WHERE botId=? AND chatId=?').run(botId,oldId);
      });
    },
    saveMessage(botId, m, receivedAt = Date.now(), {observeChat=true} = {}) {
      const known = this.getChat(botId, m.chat.id); if(observeChat||!known)this.saveChat(botId, m.chat);
      if (!known && m.chat.type === 'private') sql.prepare('UPDATE chats SET agentEnabled=1 WHERE botId=? AND chatId=?').run(botId,m.chat.id);
      const existing = this.messageRecord(botId, m.chat.id, m.message_id);
      const reactions = existing ? JSON.parse(existing.json).reactions : undefined;
      if (reactions && !m.reactions) m = { ...m, reactions };
      const sequence = existing?.receiptSeq ?? sql.prepare('UPDATE message_sequence SET value=value+1 RETURNING value').get().value;
      sql.prepare(`INSERT INTO messages(botId,chatId,messageId,receivedAt,date,editDate,senderId,replyTo,plainText,json,receiptSeq,topicId) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(botId,chatId,messageId) DO UPDATE SET date=excluded.date,editDate=excluded.editDate,senderId=excluded.senderId,replyTo=excluded.replyTo,plainText=excluded.plainText,json=excluded.json,topicId=COALESCE(excluded.topicId,messages.topicId)`)
        .run(botId, m.chat.id, m.message_id, receivedAt, m.date, m.edit_date ?? null, m.sender_chat?.id ?? m.from?.id ?? null, m.reply_to_message?.message_id ?? null, m.text ?? m.caption ?? richText(m.rich_message), JSON.stringify(m), sequence,topicIdOf(m));
      createTopicStore(this).observeMessage(botId,m);
    },
    messageRecord(botId, chatId, messageId) { return sql.prepare('SELECT * FROM messages WHERE botId=? AND chatId=? AND messageId=?').get(botId, chatId, messageId) ?? null; },
    getMessage(botId, chatId, messageId) { const row = this.messageRecord(botId, chatId, messageId); return row ? JSON.parse(row.json) : null; },
    setOffset(botId, offset) { sql.prepare('INSERT INTO polling_offsets VALUES(?,?) ON CONFLICT(botId) DO UPDATE SET offset=excluded.offset').run(botId, offset); },
    getOffset(botId) { return sql.prepare('SELECT offset FROM polling_offsets WHERE botId=?').get(botId)?.offset ?? 0; },
  };
  return db;
}
