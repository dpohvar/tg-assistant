CREATE TABLE command_menus(
  botId TEXT NOT NULL REFERENCES bots ON DELETE CASCADE,
  scope TEXT NOT NULL CHECK(scope IN ('chat','chat_member','group_cleanup')),
  chatId INTEGER NOT NULL,
  userId INTEGER NOT NULL DEFAULT 0,
  hash TEXT,
  PRIMARY KEY(botId,scope,chatId,userId)
);
INSERT INTO schema_migrations VALUES(23);
