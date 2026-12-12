CREATE TABLE IF NOT EXISTS users (
 id TEXT PRIMARY KEY, username TEXT, first_name TEXT NOT NULL, last_name TEXT, photo_url TEXT,
 balance INTEGER NOT NULL DEFAULT 1000 CHECK(balance >= 0), created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 server_number TEXT, nickname TEXT, welcome_credit_granted INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS transactions (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
 type TEXT NOT NULL CHECK(type IN ('topup','game','admin')), amount INTEGER NOT NULL,
 description TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_transactions_user_created ON transactions(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS support_tickets (
 id INTEGER PRIMARY KEY AUTOINCREMENT,user_id TEXT NOT NULL,title TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',created_at TEXT NOT NULL,updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS support_messages (
 id INTEGER PRIMARY KEY AUTOINCREMENT,ticket_id INTEGER NOT NULL,sender_id TEXT NOT NULL,sender_role TEXT NOT NULL,message TEXT,photo_file_id TEXT,created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON support_tickets(user_id,updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_messages_ticket ON support_messages(ticket_id,created_at ASC);

CREATE TABLE IF NOT EXISTS casino_rounds (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL, game TEXT NOT NULL, stake INTEGER NOT NULL,
 current_payout INTEGER NOT NULL, step INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL,
 created_at TEXT NOT NULL, mine_layout TEXT, picked_cells TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_casino_rounds_user_status ON casino_rounds(user_id,status,created_at DESC);
