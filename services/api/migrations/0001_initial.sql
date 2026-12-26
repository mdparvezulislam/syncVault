-- SyncVault D1 Schema — Zero-Knowledge Metadata & Opaque Ciphertexts Only
-- Never store plaintext passwords, usernames, URLs, notes, bookmark titles, or vault keys.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  auth_password_hash TEXT NOT NULL,
  auth_password_salt TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  platform TEXT NOT NULL,
  browser_version TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  last_sync_at TEXT,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_devices_user ON devices(user_id);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON auth_sessions(user_id);

CREATE TABLE IF NOT EXISTS pairing_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  initiator_device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  initiator_public_key TEXT NOT NULL,
  responder_public_key TEXT,
  responder_device_name TEXT,
  nonce TEXT NOT NULL,
  wrapped_dek_envelope TEXT,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | responded | confirmed | completed | expired | cancelled
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pairing_user_exp ON pairing_sessions(user_id, expires_at);

CREATE TABLE IF NOT EXISTS sync_accounts (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  current_cursor INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_operations (
  cursor INTEGER NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  op_id TEXT NOT NULL,
  record_id TEXT NOT NULL,
  record_type TEXT NOT NULL,
  device_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  base_version INTEGER NOT NULL,
  action TEXT NOT NULL,
  envelope_json TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  client_timestamp TEXT NOT NULL,
  server_received_at TEXT NOT NULL,
  PRIMARY KEY (user_id, op_id)
);
CREATE INDEX IF NOT EXISTS idx_sync_ops_cursor ON sync_operations(user_id, cursor);

CREATE TABLE IF NOT EXISTS recovery_metadata (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  vault_id TEXT NOT NULL,
  key_id TEXT NOT NULL,
  kdf_json TEXT NOT NULL,
  wrapped_dek_json TEXT NOT NULL,
  recovery_wrapped_dek_json TEXT,
  recovery_key_hint TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS security_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id TEXT,
  event_type TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_security_events_user ON security_events(user_id, created_at);
