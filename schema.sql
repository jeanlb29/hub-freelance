-- Même modèle que la base du prototype : des collections de documents JSON.
CREATE TABLE IF NOT EXISTS docs (
  collection TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (collection, id)
);
-- Virements reçus (et débits) récupérés chez Shine via Enable Banking.
CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  account_uid TEXT NOT NULL,
  booking_date TEXT,
  amount REAL NOT NULL,
  direction TEXT NOT NULL,         -- CRDT (reçu) ou DBIT (payé)
  label TEXT,
  counterparty TEXT,
  facture_id TEXT,                 -- facture rapprochée, null sinon
  ignored INTEGER NOT NULL DEFAULT 0,
  raw TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS tx_date ON transactions(booking_date);
-- Connexion bancaire (session Enable Banking, valable ~180 jours).
CREATE TABLE IF NOT EXISTS bank (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);
