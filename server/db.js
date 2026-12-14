import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'manager' CHECK (role IN ('admin','manager')),
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS companies (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  industry   TEXT,
  website    TEXT,
  phone      TEXT,
  email      TEXT,
  address    TEXT,
  notes      TEXT,
  owner_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS contacts (
  id         INTEGER PRIMARY KEY,
  first_name TEXT NOT NULL,
  last_name  TEXT,
  email      TEXT,
  phone      TEXT,
  position   TEXT,
  company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  status     TEXT NOT NULL DEFAULT 'lead' CHECK (status IN ('lead','client','partner','inactive')),
  source     TEXT,
  notes      TEXT,
  owner_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS stages (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  position    INTEGER NOT NULL,
  probability INTEGER NOT NULL DEFAULT 0,
  kind        TEXT NOT NULL DEFAULT 'open' CHECK (kind IN ('open','won','lost'))
);

CREATE TABLE IF NOT EXISTS deals (
  id             INTEGER PRIMARY KEY,
  title          TEXT NOT NULL,
  amount         REAL NOT NULL DEFAULT 0,
  stage_id       INTEGER NOT NULL REFERENCES stages(id),
  contact_id     INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  company_id     INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  owner_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  expected_close TEXT,
  closed_at      TEXT,
  notes          TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tasks (
  id          INTEGER PRIMARY KEY,
  title       TEXT NOT NULL,
  description TEXT,
  due_date    TEXT,
  priority    TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high')),
  done        INTEGER NOT NULL DEFAULT 0,
  done_at     TEXT,
  owner_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  contact_id  INTEGER REFERENCES contacts(id) ON DELETE CASCADE,
  company_id  INTEGER REFERENCES companies(id) ON DELETE CASCADE,
  deal_id     INTEGER REFERENCES deals(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS activities (
  id         INTEGER PRIMARY KEY,
  type       TEXT NOT NULL CHECK (type IN ('note','call','email','meeting','system')),
  body       TEXT NOT NULL,
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE CASCADE,
  company_id INTEGER REFERENCES companies(id) ON DELETE CASCADE,
  deal_id    INTEGER REFERENCES deals(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_contacts_company ON contacts(company_id);
CREATE INDEX IF NOT EXISTS idx_contacts_owner   ON contacts(owner_id);
CREATE INDEX IF NOT EXISTS idx_deals_stage      ON deals(stage_id);
CREATE INDEX IF NOT EXISTS idx_deals_owner      ON deals(owner_id);
CREATE INDEX IF NOT EXISTS idx_tasks_owner_due  ON tasks(owner_id, done, due_date);
CREATE INDEX IF NOT EXISTS idx_act_contact      ON activities(contact_id);
CREATE INDEX IF NOT EXISTS idx_act_company      ON activities(company_id);
CREATE INDEX IF NOT EXISTS idx_act_deal         ON activities(deal_id);
`;

export const DEFAULT_STAGES = [
  { name: 'Новая',             probability: 10,  kind: 'open' },
  { name: 'Квалификация',      probability: 25,  kind: 'open' },
  { name: 'Предложение',       probability: 50,  kind: 'open' },
  { name: 'Переговоры',        probability: 75,  kind: 'open' },
  { name: 'Успешно',           probability: 100, kind: 'won' },
  { name: 'Проиграна',         probability: 0,   kind: 'lost' },
];

export function openDb(file = ':memory:') {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  db.function('ulower', { deterministic: true }, (s) => (s === null ? null : String(s).toLowerCase()));
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);

  const { n } = db.prepare('SELECT COUNT(*) AS n FROM stages').get();
  if (n === 0) {
    const ins = db.prepare('INSERT INTO stages (name, position, probability, kind) VALUES (?, ?, ?, ?)');
    DEFAULT_STAGES.forEach((s, i) => ins.run(s.name, i + 1, s.probability, s.kind));
  }
  return db;
}

/** Run fn inside a transaction. */
export function tx(db, fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
