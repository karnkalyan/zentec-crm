import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export const customerFields = ['name', 'address', 'city', 'state', 'postal_code', 'phone', 'phone_alt', 'email', 'email_alt', 'age', 'notes', 'card_brand', 'card_last4', 'data_source'];
export const statuses = ['Unspecified', 'Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];
export const clean = value => String(value ?? '').trim();
export const identity = customer => customerFields.slice(0, 5)
  .map(key => clean(customer[key]).toLowerCase().replace(/\s+/g, ' ')).join('|');

export function openDb(file = process.env.CRM_DB || resolve('data/zentech.sqlite')) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY, identity TEXT NOT NULL, name TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT '',
      postal_code TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', phone_alt TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '', email_alt TEXT NOT NULL DEFAULT '', age TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS customer_identity ON customers(identity);
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
      order_date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Unspecified',
      tracking TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
      source_json TEXT, source_file TEXT, source_row INTEGER
    );
    CREATE INDEX IF NOT EXISTS orders_date ON orders(order_date DESC, id DESC);
    CREATE INDEX IF NOT EXISTS orders_customer ON orders(customer_id);
    CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product TEXT NOT NULL DEFAULT '', quantity INTEGER CHECK(quantity IS NULL OR quantity > 0)
    );
    CREATE INDEX IF NOT EXISTS items_order ON items(order_id);
    CREATE TABLE IF NOT EXISTS imports (
      id INTEGER PRIMARY KEY,
      hash TEXT NOT NULL,
      data_source TEXT NOT NULL DEFAULT '',
      filename TEXT NOT NULL,
      row_count INTEGER NOT NULL,
      imported_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(hash, data_source)
    );
  `);
  migratePayments(db);
  migrateAuth(db);
  migrateSources(db);
  return db;
}

export function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function saveCustomer(db, customer, id) {
  const values = customerFields.map(key => clean(customer[key]));
  if (id) {
    db.prepare(`UPDATE customers SET identity=?, ${customerFields.map(key => key + '=?').join(', ')} WHERE id=?`)
      .run(identity(customer), ...values, id);
    return id;
  }
  return Number(db.prepare(`INSERT INTO customers (identity, ${customerFields.join(', ')})
    VALUES (${Array(values.length + 1).fill('?').join(', ')})`).run(identity(customer), ...values).lastInsertRowid);
}

function migratePayments(db) {
  transaction(db, () => {
    db.exec(`CREATE TABLE IF NOT EXISTS payment_methods (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE
    );`);
    const additions = {
      customers: { card_brand: "TEXT NOT NULL DEFAULT ''", card_last4: "TEXT NOT NULL DEFAULT ''" },
      orders: { amount_cents: 'INTEGER CHECK(amount_cents IS NULL OR amount_cents >= 0)',
        currency: "TEXT NOT NULL DEFAULT 'USD'", payment_method_id: 'INTEGER REFERENCES payment_methods(id)' },
    };
    for (const [table, columns] of Object.entries(additions)) {
      const existing = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name));
      for (const [column, definition] of Object.entries(columns)) {
        if (!existing.has(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
      }
    }
    const addMethod = db.prepare('INSERT OR IGNORE INTO payment_methods(name) VALUES (?)');
    for (const name of ['PayPal', 'Zelle', 'Venmo', 'Card']) addMethod.run(name);
  });
}

function migrateAuth(db) {
  transaction(db, () => {
    db.exec(`CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL COLLATE NOCASE UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`);
    db.exec(`CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );`);
    const existing = db.prepare("SELECT value FROM app_meta WHERE key='jwt_secret'").get();
    if (!existing) {
      db.prepare("INSERT INTO app_meta(key, value) VALUES ('jwt_secret', ?)").run(randomBytes(48).toString('hex'));
    }
    const { count } = db.prepare('SELECT COUNT(*) AS count FROM users').get();
    const hasEnvAdmin = Boolean(clean(process.env.ADMIN_EMAIL) || process.env.ADMIN_PASSWORD);
    const email = clean(process.env.ADMIN_EMAIL || 'sujan@zentek.com').toLowerCase();
    const name = clean(process.env.ADMIN_NAME || 'Zentech Admin');
    const password = String(process.env.ADMIN_PASSWORD || '123456');
    const sig = hasEnvAdmin ? createHash('sha256').update(`${email}\0${password}`).digest('hex') : '';
    const prevSig = db.prepare("SELECT value FROM app_meta WHERE key='admin_env_sig'").get()?.value || '';

    if (count === 0) {
      const hash = bcrypt.hashSync(password, 10);
      db.prepare('INSERT INTO users(name, email, password_hash, role) VALUES (?,?,?,?)').run(name, email, hash, 'admin');
      if (sig) db.prepare("INSERT OR REPLACE INTO app_meta(key, value) VALUES ('admin_env_sig', ?)").run(sig);
    } else if (hasEnvAdmin && sig !== prevSig) {
      const existingUser = db.prepare('SELECT id FROM users WHERE email=? COLLATE NOCASE').get(email);
      if (!existingUser) {
        const hash = bcrypt.hashSync(password, 10);
        db.prepare('INSERT INTO users(name, email, password_hash, role) VALUES (?,?,?,?)').run(name, email, hash, 'admin');
      } else if (prevSig || password !== '123456') {
        const hash = bcrypt.hashSync(password, 10);
        db.prepare("UPDATE users SET password_hash=?, role='admin' WHERE id=?").run(hash, existingUser.id);
      }
      db.prepare("INSERT OR REPLACE INTO app_meta(key, value) VALUES ('admin_env_sig', ?)").run(sig);
    }
  });
}

export function getJwtSecret(db) {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16) return process.env.JWT_SECRET;
  return db.prepare("SELECT value FROM app_meta WHERE key='jwt_secret'").get().value;
}

function migrateSources(db) {
  transaction(db, () => {
    for (const table of ['customers', 'orders']) {
      const cols = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name));
      if (!cols.has('data_source')) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN data_source TEXT NOT NULL DEFAULT ''`);
      }
    }
    const importCols = new Set(db.prepare('PRAGMA table_info(imports)').all().map(c => c.name));
    if (!importCols.has('data_source')) {
      db.exec(`
        CREATE TABLE imports_new (
          id INTEGER PRIMARY KEY,
          hash TEXT NOT NULL,
          data_source TEXT NOT NULL DEFAULT '',
          filename TEXT NOT NULL,
          row_count INTEGER NOT NULL,
          imported_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(hash, data_source)
        );
        INSERT INTO imports_new (hash, data_source, filename, row_count, imported_at)
          SELECT hash, '', filename, row_count, imported_at FROM imports;
        DROP TABLE imports;
        ALTER TABLE imports_new RENAME TO imports;
      `);
    }
    db.exec(`
      CREATE INDEX IF NOT EXISTS orders_source ON orders(data_source);
      CREATE INDEX IF NOT EXISTS customers_source ON customers(data_source);
      CREATE INDEX IF NOT EXISTS customers_identity_source ON customers(identity, data_source);
    `);
  });
}
