import type { DatabaseSync } from 'node:sqlite'

export function applyBusMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS bus_messages (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      sender_session_id TEXT NOT NULL,
      recipient_session_id TEXT NOT NULL,
      type TEXT NOT NULL,
      chain_id TEXT NOT NULL,
      causation_id TEXT,
      hop INTEGER NOT NULL DEFAULT 0,
      body TEXT NOT NULL,
      body_bytes INTEGER NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('queued','delivered','undeliverable')),
      request_id TEXT NOT NULL,
      ask_expires_at TEXT,
      ask_id TEXT,
      created_at TEXT NOT NULL,
      delivered_at TEXT,
      UNIQUE(sender_session_id, request_id)
    );
    CREATE INDEX IF NOT EXISTS bus_messages_inbox ON bus_messages(recipient_session_id,status,seq);
    CREATE INDEX IF NOT EXISTS bus_messages_retention ON bus_messages(delivered_at) WHERE status <> 'queued';
    CREATE TABLE IF NOT EXISTS bus_chain_resets (
      chain_id TEXT PRIMARY KEY,
      through_seq INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS bus_messages_chain ON bus_messages(chain_id,seq);
    CREATE TABLE IF NOT EXISTS bus_chains (
      id TEXT PRIMARY KEY,
      hop INTEGER NOT NULL DEFAULT 0,
      pair_a TEXT,
      pair_b TEXT,
      pair_turns INTEGER NOT NULL DEFAULT 0,
      stopped_reason TEXT CHECK(stopped_reason IN ('hop_limit','ping_pong')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `)
  const columns = db.prepare('PRAGMA table_info(bus_messages)').all() as {
    name: string
  }[]
  if (!columns.some(column => column.name === 'ask_state')) {
    db.exec('ALTER TABLE bus_messages ADD COLUMN ask_state TEXT')
  }
  db.exec(
    "CREATE INDEX IF NOT EXISTS bus_messages_asks ON bus_messages(ask_expires_at) WHERE ask_state='waiting'"
  )
}
