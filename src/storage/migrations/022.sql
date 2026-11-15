ALTER TABLE bots ADD COLUMN defaultEffort TEXT;
ALTER TABLE agents ADD COLUMN effort TEXT;
INSERT INTO schema_migrations VALUES(22);
