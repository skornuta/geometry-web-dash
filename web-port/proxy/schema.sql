-- generated from SCHEMA in accounts.js: npm run gen:schema
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  email_hash TEXT NOT NULL,
  pass_hash TEXT NOT NULL,
  pass_salt TEXT NOT NULL,
  created INTEGER NOT NULL,
  banned INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS resets (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS scores (
  user_id INTEGER NOT NULL,
  level_key TEXT NOT NULL,
  percent INTEGER NOT NULL,
  verified INTEGER NOT NULL,
  stars INTEGER NOT NULL DEFAULT 0,
  rank INTEGER NOT NULL DEFAULT 0,
  level_name TEXT NOT NULL DEFAULT '',
  coins INTEGER NOT NULL DEFAULT 0,
  run TEXT,
  updated INTEGER NOT NULL,
  PRIMARY KEY (user_id, level_key)
);
CREATE TABLE IF NOT EXISTS limits (key TEXT PRIMARY KEY, win INTEGER NOT NULL, count INTEGER NOT NULL);
-- what a profile shows that is not earned on the board: the player's icons
CREATE TABLE IF NOT EXISTS profiles (user_id INTEGER PRIMARY KEY, icons TEXT NOT NULL, updated INTEGER NOT NULL);
-- the account's backed-up save data (AccountLayer's Save and Load)
CREATE TABLE IF NOT EXISTS cloud (user_id INTEGER PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL);
-- the level server's answers, kept so they are served while no host is connected (bridge.js)
CREATE TABLE IF NOT EXISTS upstream (key TEXT PRIMARY KEY, body TEXT NOT NULL, fetched INTEGER NOT NULL);
-- indexes, so the board, a level's board, the waiting runs and the clear-out read only the rows they need
CREATE INDEX IF NOT EXISTS scores_done ON scores (user_id, rank, stars) WHERE verified = 1 AND percent = 100;
CREATE INDEX IF NOT EXISTS scores_level ON scores (level_key, verified, percent DESC);
CREATE INDEX IF NOT EXISTS scores_waiting ON scores (updated) WHERE verified = 0;
CREATE INDEX IF NOT EXISTS scores_parked ON scores (updated) WHERE run IS NOT NULL;
CREATE INDEX IF NOT EXISTS upstream_fetched ON upstream (fetched);
