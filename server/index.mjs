import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { existsSync } from 'node:fs';
import { resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clean, customerFields, getJwtSecret, openDb, saveCustomer, statuses, transaction } from './db.mjs';
import { cleanSource, importFields, importWorkbook, isoDate, previewWorkbook } from './import.mjs';

function problem(status, message) {
  return Object.assign(new Error(message), { status });
}

const currencies = ['USD', 'NPR', 'EUR', 'GBP', 'CAD', 'AUD'];
const cardBrands = ['Visa', 'Mastercard', 'American Express', 'Discover', 'UnionPay', 'JCB', 'Other'];

function amountToCents(value) {
  const text = clean(value);
  if (!text) return null;
  const parts = text.match(/^(\d{1,9})(?:\.(\d{1,2}))?$/);
  if (!parts) throw problem(400, 'Enter a nonnegative amount with up to two decimal places.');
  return Number(parts[1]) * 100 + Number((parts[2] || '').padEnd(2, '0'));
}

const displayCode = id => 'ZT-' + String(id).padStart(5, '0');
const orderSelect = `SELECT o.id, o.customer_id, o.order_date, o.status, o.tracking, o.notes, o.data_source,
  c.name, c.city, c.state, c.phone, c.email, o.amount_cents, o.currency, o.payment_method_id, pm.name AS payment_method,
  (SELECT GROUP_CONCAT(NULLIF(product,''), ', ') FROM items WHERE order_id=o.id) AS products,
  (SELECT SUM(quantity) FROM items WHERE order_id=o.id) AS quantity,
  (SELECT COUNT(*) FROM items WHERE order_id=o.id) AS item_count
  FROM orders o JOIN customers c ON c.id=o.customer_id LEFT JOIN payment_methods pm ON pm.id=o.payment_method_id`;
const projectOrder = order => ({ ...order, code: displayCode(order.id) });
const escapeSearch = value => '%' + clean(value).replace(/[\\%_]/g, '\\$&') + '%';
const searchFields = fields => '(' + fields.map(field => field + " LIKE ? ESCAPE '\\'").join(' OR ') + ')';
const sourceFilter = value => {
  if (value === undefined || value === null || value === '') return null;
  return value === '__none__' ? '' : cleanSource(value);
};

function pagination(query) {
  const limit = Math.min(100, Math.max(1, Math.trunc(Number(query.limit)) || 15));
  const page = Math.min(1000000, Math.max(1, Math.trunc(Number(query.page)) || 1));
  return { limit, page, offset: (page - 1) * limit };
}

function customerValues(body, previous) {
  const values = Object.fromEntries(customerFields.map(key => [key, clean(body?.[key])]));
  if (!values.name) throw problem(400, 'Customer name is required.');
  for (const field of ['card_brand', 'card_last4', 'data_source']) {
    if (body?.[field] === undefined && previous) values[field] = previous[field];
  }
  values.data_source = cleanSource(values.data_source);
  if (values.card_brand && !cardBrands.includes(values.card_brand)) throw problem(400, 'Choose a card brand.');
  if (values.card_last4 && !/^\d{4}$/.test(values.card_last4)) throw problem(400, 'Enter exactly four digits for the card reference.');

  return values;
}

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', express.json({ limit: '256kb' }));
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  const jwtSecret = getJwtSecret(db);
  const signToken = user => jwt.sign(
    { sub: user.id, email: user.email, role: user.role },
    jwtSecret,
    { expiresIn: '7d' }
  );
  const publicUser = row => ({ id: row.id, name: row.name, email: row.email, role: row.role, created_at: row.created_at });
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  app.post('/api/auth/register', (_req, _res, next) => {
    next(problem(403, 'Public registration is disabled. Ask an administrator to create an account.'));
  });

  app.post('/api/auth/login', async (req, res, next) => {
    try {
      const email = clean(req.body?.email).toLowerCase();
      const password = String(req.body?.password ?? '');
      if (!email || !password) throw problem(400, 'Enter both your email and password.');
      const row = db.prepare('SELECT id, name, email, role, password_hash, created_at FROM users WHERE email=? COLLATE NOCASE').get(email);
      if (!row || !(await bcrypt.compare(password, row.password_hash))) {
        throw problem(401, 'Invalid email or password.');
      }
      const user = publicUser(row);
      res.json({ token: signToken(user), user });
    } catch (error) { next(error); }
  });

  app.post('/api/auth/logout', (_req, res) => res.json({ ok: true }));
  app.get('/api/health', (_req, res) => res.json({ ok: true }));

  app.use('/api', (req, _res, next) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) return next(problem(401, 'Sign in to access Zentech CRM.'));
    try {
      const payload = jwt.verify(token, jwtSecret);
      const row = db.prepare('SELECT id, name, email, role, created_at FROM users WHERE id=?').get(Number(payload.sub));
      if (!row) return next(problem(401, 'Session is no longer valid. Please sign in again.'));
      req.user = publicUser(row);
      next();
    } catch {
      next(problem(401, 'Your session expired. Please sign in again.'));
    }
  });

  app.get('/api/auth/me', (req, res) => res.json({ user: req.user }));

  app.put('/api/auth/password', async (req, res, next) => {
    try {
      const currentPassword = String(req.body?.currentPassword ?? '');
      const newPassword = String(req.body?.newPassword ?? '');
      if (!currentPassword) throw problem(400, 'Enter your current password.');
      if (newPassword.length < 6 || newPassword.length > 128) throw problem(400, 'New password must be 6–128 characters.');
      const row = db.prepare('SELECT id, password_hash FROM users WHERE id=?').get(req.user.id);
      if (!row || !(await bcrypt.compare(currentPassword, row.password_hash))) {
        throw problem(400, 'Current password is incorrect.');
      }
      const hash = await bcrypt.hash(newPassword, 10);
      db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hash, req.user.id);
      res.json({ ok: true });
    } catch (error) { next(error); }
  });

  const requireAdmin = (req, _res, next) => {
    if (req.user?.role !== 'admin') return next(problem(403, 'Admin permission required.'));
    next();
  };

  app.get('/api/users', requireAdmin, (_req, res) => {
    res.json(db.prepare('SELECT id, name, email, role, created_at FROM users ORDER BY id').all());
  });

  app.post('/api/users', requireAdmin, async (req, res, next) => {
    try {
      const name = clean(req.body?.name).replace(/\s+/g, ' ');
      const email = clean(req.body?.email).toLowerCase();
      const password = String(req.body?.password ?? '');
      const role = req.body?.role === 'admin' ? 'admin' : 'member';
      if (!name || name.length > 80) throw problem(400, 'Enter a full name (1–80 characters).');
      if (!emailPattern.test(email) || email.length > 160) throw problem(400, 'Enter a valid email address.');
      if (password.length < 6 || password.length > 128) throw problem(400, 'Password must be 6–128 characters.');
      if (db.prepare('SELECT id FROM users WHERE email=? COLLATE NOCASE').get(email)) {
        throw problem(409, 'A user with this email already exists.');
      }
      const hash = await bcrypt.hash(password, 10);
      const id = Number(db.prepare('INSERT INTO users(name, email, password_hash, role) VALUES (?,?,?,?)').run(name, email, hash, role).lastInsertRowid);
      res.status(201).json(publicUser(db.prepare('SELECT id, name, email, role, created_at FROM users WHERE id=?').get(id)));
    } catch (error) { next(error); }
  });

  app.put('/api/users/:id/password', requireAdmin, async (req, res, next) => {
    try {
      const targetId = Number(req.params.id);
      const target = db.prepare('SELECT id, name, email FROM users WHERE id=?').get(targetId);
      if (!target) throw problem(404, 'User not found.');
      const newPassword = String(req.body?.newPassword ?? '');
      if (newPassword.length < 6 || newPassword.length > 128) throw problem(400, 'Password must be 6–128 characters.');
      const hash = await bcrypt.hash(newPassword, 10);
      db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hash, target.id);
      res.json({ ok: true, id: target.id });
    } catch (error) { next(error); }
  });

  app.delete('/api/users/:id', requireAdmin, (req, res) => {
    const targetId = Number(req.params.id);
    if (targetId === req.user.id) throw problem(400, 'You cannot delete your own active account.');
    const target = db.prepare('SELECT id FROM users WHERE id=?').get(targetId);
    if (!target) throw problem(404, 'User not found.');
    db.prepare('DELETE FROM users WHERE id=?').run(targetId);
    res.json({ id: targetId, deleted: true });
  });
  const getCustomer = id => {
    const found = db.prepare('SELECT * FROM customers WHERE id=?').get(id);
    if (!found) throw problem(404, 'Customer not found.');
    const { identity, ...customer } = found;
    return customer;
  };
  const getOrder = id => {
    const order = db.prepare('SELECT * FROM orders WHERE id=?').get(id);
    if (!order) throw problem(404, 'Order not found.');
    const { source_json, ...fields } = order;
    return { ...projectOrder(fields), payment_method: fields.payment_method_id ? db.prepare('SELECT name FROM payment_methods WHERE id=?').get(fields.payment_method_id)?.name : null, customer: getCustomer(order.customer_id),
      items: db.prepare('SELECT id, product, quantity FROM items WHERE order_id=? ORDER BY id').all(id),
      source: source_json ? JSON.parse(source_json) : null };
  };

  app.get('/api/dashboard', (req, res) => {
    const src = sourceFilter(req.query.source);
    const oWhere = src === null ? '' : ' WHERE data_source=?';
    const oAnd = src === null ? '' : ' AND o.data_source=?';
    const oParams = src === null ? [] : [src];
    const totals = db.prepare(`SELECT COUNT(*) AS orders, MAX(order_date) AS latest,
      COUNT(CASE WHEN status IN ('Pending', 'Processing') THEN 1 END) AS active,
      COUNT(CASE WHEN tracking<>'' THEN 1 END) AS tracked FROM orders${oWhere}`).get(...oParams);
    const { customers } = db.prepare(`SELECT COUNT(*) AS customers FROM customers${oWhere}`).get(...oParams);
    const { units } = db.prepare(`SELECT SUM(i.quantity) AS units FROM items i JOIN orders o ON o.id=i.order_id${src === null ? '' : ' WHERE o.data_source=?'}`).get(...oParams);
    const monthly = totals.latest ? db.prepare(`SELECT SUBSTR(order_date,1,7) AS month, COUNT(*) AS count, COUNT(CASE WHEN tracking<>'' THEN 1 END) AS tracked
      FROM orders WHERE order_date>=DATE(?, 'start of month', '-11 months') AND order_date<=?${src === null ? '' : ' AND data_source=?'}
      GROUP BY month ORDER BY month`).all(totals.latest, totals.latest, ...oParams) : [];
    const status = db.prepare(`SELECT status, COUNT(*) AS count FROM orders${oWhere} GROUP BY status ORDER BY count DESC`).all(...oParams);
    const recent = db.prepare(orderSelect + (src === null ? '' : ' WHERE o.data_source=?') + ' ORDER BY o.order_date DESC, o.id DESC LIMIT 7').all(...oParams).map(projectOrder);
    const amounts = db.prepare(`SELECT currency, SUM(amount_cents) AS cents FROM orders WHERE amount_cents IS NOT NULL${src === null ? '' : ' AND data_source=?'} GROUP BY currency ORDER BY currency`).all(...oParams);
    res.json({ ...totals, customers, units, monthly, status, recent, amounts });
  });

  app.get('/api/orders', (req, res) => {
    const where = [], values = [];
    const filters = req.query;
    const src = sourceFilter(filters.source);
    if (src !== null) {
      where.push('o.data_source=?');
      values.push(src);
    }
    const search = clean(filters.q);
    if (search) {
      const columns = ['c.name', 'c.email', 'c.email_alt', 'c.phone', 'c.phone_alt', 'c.city', 'c.state', 'o.tracking', 'o.data_source', "printf('ZT-%05d',o.id)"];
      where.push('(' + searchFields(columns) + " OR EXISTS (SELECT 1 FROM items i WHERE i.order_id=o.id AND i.product LIKE ? ESCAPE '\\'))");
      values.push(...Array(columns.length + 1).fill(escapeSearch(search)));
    }
    for (const [field, op] of [['from', '>='], ['to', '<=']]) {
      if (filters[field]) {
        try { values.push(isoDate(filters[field])); } catch { throw problem(400, 'Enter a valid date filter.'); }
        where.push('o.order_date ' + op + ' ?');
      }
    }
    if (statuses.includes(filters.status)) {
      where.push('o.status=?');
      values.push(filters.status);
    }
    if (filters.customer) {
      where.push('o.customer_id=?');
      values.push(Number(filters.customer));
    }
    if (filters.from && filters.to && filters.from > filters.to) throw problem(400, 'The start date must be on or before the end date.');
    const clause = where.length ? ' WHERE ' + where.join(' AND ') : '';
    const { limit, page, offset } = pagination(filters);
    const { total } = db.prepare('SELECT COUNT(*) AS total FROM orders o JOIN customers c ON c.id=o.customer_id' + clause).get(...values);
    const sort = filters.sort === 'oldest' ? 'ASC' : 'DESC';
    const rows = db.prepare(orderSelect + clause + ` ORDER BY o.order_date ${sort}, o.id ${sort} LIMIT ? OFFSET ?`).all(...values, limit, offset).map(projectOrder);
    res.json({ rows, total, page, limit });
  });

  app.get('/api/customers', (req, res) => {
    const { limit, page, offset } = pagination(req.query);
    const columns = ['name', 'city', 'state', 'postal_code', 'phone', 'phone_alt', 'email', 'email_alt', 'data_source'];
    const whereParts = [], params = [];
    const src = sourceFilter(req.query.source);
    if (src !== null) {
      whereParts.push('data_source=?');
      params.push(src);
    }
    const search = clean(req.query.q);
    if (search) {
      whereParts.push(searchFields(columns));
      params.push(...Array(columns.length).fill(escapeSearch(search)));
    }
    const where = whereParts.length ? ' WHERE ' + whereParts.join(' AND ') : '';
    const { total } = db.prepare('SELECT COUNT(*) AS total FROM customers' + where).get(...params);
    const rows = db.prepare(`SELECT id,name,city,state,phone,email,data_source,
      (SELECT COUNT(*) FROM orders WHERE customer_id=c.id) AS orders,
      (SELECT MAX(order_date) FROM orders WHERE customer_id=c.id) AS latest
      FROM customers c${where} ORDER BY name COLLATE NOCASE,id LIMIT ? OFFSET ?`).all(...params, limit, offset);
    res.json({ rows, total, page, limit });
  });

  app.get('/api/customers/:id', (req, res) => {
    const customer = getCustomer(req.params.id);
    const orders = db.prepare(orderSelect + ' WHERE o.customer_id=? ORDER BY o.order_date DESC, o.id DESC')
      .all(customer.id).map(projectOrder);
    res.json({ ...customer, orders });
  });

  app.post('/api/customers', (req, res) => {
    const id = saveCustomer(db, customerValues(req.body));
    res.status(201).json(getCustomer(id));
  });

  app.put('/api/customers/:id', (req, res) => {
    const previous = getCustomer(req.params.id);
    const { id } = previous;
    saveCustomer(db, customerValues(req.body, previous), id);
    res.json(getCustomer(id));
  });

  const methodSelect = 'SELECT pm.id, pm.name, (SELECT COUNT(*) FROM orders WHERE payment_method_id=pm.id) AS orders FROM payment_methods pm';
  const methodName = body => {
    const name = clean(body?.name).replace(/\s+/g, ' ');
    if (!name || name.length > 40) throw problem(400, 'Enter a payment option name of 1–40 characters.');
    return name;
  };
  const getMethod = id => {
    const method = db.prepare(methodSelect + ' WHERE pm.id=?').get(Number(id));
    if (!method) throw problem(404, 'Payment option not found.');
    return method;
  };
  app.get('/api/payment-methods', (_req, res) => {
    res.json(db.prepare(methodSelect + ' ORDER BY pm.name COLLATE NOCASE').all());
  });
  app.post('/api/payment-methods', (req, res) => {
    const name = methodName(req.body);
    const result = db.prepare('INSERT OR IGNORE INTO payment_methods(name) VALUES (?)').run(name);
    const method = db.prepare(methodSelect + ' WHERE pm.name=? COLLATE NOCASE').get(name);
    res.status(result.changes ? 201 : 200).json(method);
  });
  app.put('/api/payment-methods/:id', (req, res) => {
    const method = getMethod(req.params.id);
    const name = methodName(req.body);
    const clash = db.prepare('SELECT id FROM payment_methods WHERE name=? COLLATE NOCASE AND id<>?').get(name, method.id);
    if (clash) throw problem(409, `A payment option named “${name}” already exists.`);
    db.prepare('UPDATE payment_methods SET name=? WHERE id=?').run(name, method.id);
    res.json(getMethod(method.id));
  });
  app.delete('/api/payment-methods/:id', (req, res) => {
    const method = getMethod(req.params.id);
    if (method.orders) throw problem(409, `${method.name} is used by ${method.orders} order${method.orders === 1 ? '' : 's'}. Change those orders before deleting it.`);
    db.prepare('DELETE FROM payment_methods WHERE id=?').run(method.id);
    res.json({ id: method.id, deleted: true });
  });

  app.get('/api/orders/:id', (req, res) => res.json(getOrder(req.params.id)));
  function saveOrder(body, previous) {
    let id = previous?.id;
    const customerId = Number(body?.customer_id);
    if (!Number.isSafeInteger(customerId) || customerId <= 0) throw problem(400, 'Choose a customer.');
    getCustomer(customerId);
    let date;
    try { date = isoDate(body.order_date); } catch { throw problem(400, 'Enter a valid order date.'); }
    if (!statuses.includes(body.status)) throw problem(400, 'Choose a valid status.');
    if (!Array.isArray(body.items) || body.items.length > 100) throw problem(400, 'Enter up to 100 product lines.');
    const items = body.items.map(item => {
      const product = clean(item?.product);
      const qty = clean(item?.quantity);
      const quantity = qty === '' ? null : Number(qty);
      if (quantity !== null && (!Number.isSafeInteger(quantity) || quantity < 1)) {
        throw problem(400, 'Quantities must be positive whole numbers.');
      }
      return { product, quantity };
    }).filter(item => item.product || item.quantity !== null);
    const currency = body.currency === undefined ? previous?.currency || 'USD' : clean(body.currency);
    if (!currencies.includes(currency)) throw problem(400, 'Choose a supported currency.');
    const amount = body.total_amount === undefined ? previous?.amount_cents ?? null : amountToCents(body.total_amount);
    const methodValue = body.payment_method_id === undefined ? previous?.payment_method_id : body.payment_method_id;
    const methodId = clean(methodValue) ? Number(methodValue) : null;
    if (methodId !== null && (!Number.isSafeInteger(methodId) || !db.prepare('SELECT id FROM payment_methods WHERE id=?').get(methodId))) {
      throw problem(400, 'Choose an existing payment option.');
    }
    const dataSource = body.data_source === undefined ? (previous?.data_source ?? '') : cleanSource(body.data_source);
    const values = [customerId, date, body.status, clean(body.tracking), clean(body.notes), amount, currency, methodId, dataSource];
    return transaction(db, () => {
      if (id) {
        db.prepare('UPDATE orders SET customer_id=?,order_date=?,status=?,tracking=?,notes=?,amount_cents=?,currency=?,payment_method_id=?,data_source=? WHERE id=?').run(...values, id);
        db.prepare('DELETE FROM items WHERE order_id=?').run(id);
      } else {
        id = Number(db.prepare('INSERT INTO orders(customer_id,order_date,status,tracking,notes,amount_cents,currency,payment_method_id,data_source) VALUES (?,?,?,?,?,?,?,?,?)').run(...values).lastInsertRowid);
      }
      const insert = db.prepare('INSERT INTO items(order_id,product,quantity) VALUES (?,?,?)');
      for (const item of items) insert.run(id, item.product, item.quantity);
      return id;
    });
  }
  app.post('/api/orders', (req, res) => res.status(201).json(getOrder(saveOrder(req.body))));
  app.put('/api/orders/:id', (req, res) => {
    const previous = getOrder(req.params.id);
    res.json(getOrder(saveOrder(req.body, previous)));
  });

  app.get('/api/sources', (_req, res) => {
    const rows = db.prepare(`
      SELECT data_source AS name,
        (SELECT COUNT(*) FROM orders o WHERE o.data_source=s.data_source) AS orders,
        (SELECT COUNT(*) FROM customers c WHERE c.data_source=s.data_source) AS customers,
        (SELECT COUNT(*) FROM imports i WHERE i.data_source=s.data_source) AS imports
      FROM (
        SELECT data_source FROM orders
        UNION SELECT data_source FROM customers
        UNION SELECT data_source FROM imports
      ) s
      ORDER BY CASE WHEN data_source='' THEN 1 ELSE 0 END, data_source COLLATE NOCASE
    `).all();
    res.json(rows);
  });

  app.put('/api/sources', (req, res) => {
    const from = req.body?.from === '__none__' ? '' : cleanSource(req.body?.from);
    const to = req.body?.to === '__none__' ? '' : cleanSource(req.body?.to);
    if (!to) throw problem(400, 'Enter a new source name.');
    if (from === to) return res.json({ from, to, updated: 0 });
    const updated = transaction(db, () => {
      const o = db.prepare('UPDATE orders SET data_source=? WHERE data_source=?').run(to, from).changes;
      const c = db.prepare('UPDATE customers SET data_source=? WHERE data_source=?').run(to, from).changes;
      const existingHashes = new Set(db.prepare('SELECT hash FROM imports WHERE data_source=?').all(to).map(r => r.hash));
      const fromImports = db.prepare('SELECT id, hash FROM imports WHERE data_source=?').all(from);
      for (const imp of fromImports) {
        if (existingHashes.has(imp.hash)) db.prepare('DELETE FROM imports WHERE id=?').run(imp.id);
        else db.prepare('UPDATE imports SET data_source=? WHERE id=?').run(to, imp.id);
      }
      return o + c;
    });
    res.json({ from, to, updated });
  });

  app.delete('/api/sources', (req, res) => {
    const raw = req.query.name;
    if (raw === undefined) throw problem(400, 'Specify a data source name.');
    const target = raw === '__none__' ? '' : cleanSource(raw);
    const deleted = transaction(db, () => {
      const orders = db.prepare('DELETE FROM orders WHERE data_source=?').run(target).changes;
      const customers = db.prepare('DELETE FROM customers WHERE data_source=? AND NOT EXISTS (SELECT 1 FROM orders WHERE customer_id=customers.id)').run(target).changes;
      const imports = db.prepare('DELETE FROM imports WHERE data_source=?').run(target).changes;
      return { orders, customers, imports };
    });
    res.json({ name: target, ...deleted });
  });

  app.get('/api/imports', (_req, res) => res.json(db.prepare('SELECT id,filename,row_count,imported_at,data_source FROM imports ORDER BY imported_at DESC, id DESC').all()));
  app.post('/api/imports/preview', express.raw({ limit: '10mb', type: 'application/octet-stream' }), async (req, res) => {
    const filename = basename(clean(req.query.filename));
    if (!/\.xlsx$/i.test(filename) || !Buffer.isBuffer(req.body) || !req.body.length) throw problem(400, 'Choose an Excel .xlsx workbook.');
    try {
      const preview = await previewWorkbook(req.body);
      res.json({ ...preview, fields: importFields });
    } catch (error) {
      throw problem(400, error.message);
    }
  });
  app.post('/api/imports', express.raw({ limit: '10mb', type: 'application/octet-stream' }), async (req, res) => {
    const filename = basename(clean(req.query.filename));
    if (!/\.xlsx$/i.test(filename) || !Buffer.isBuffer(req.body) || !req.body.length) throw problem(400, 'Choose an Excel .xlsx workbook.');
    const source = cleanSource(req.query.source ?? '');
    let mapping = null;
    const rawMapping = req.headers['x-import-mapping'] || req.query.mapping;
    if (rawMapping) {
      try { mapping = JSON.parse(String(rawMapping)); }
      catch { throw problem(400, 'Invalid column mapping format.'); }
    }
    try {
      res.json(await importWorkbook(db, req.body, filename, { source, mapping }));
    } catch (error) {
      throw problem(400, error.message);
    }
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint not found.' }));
  const dist = resolve('dist');
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get('/{*path}', (_req, res) => res.sendFile(resolve(dist, 'index.html')));
  }
  app.use((error, _req, res, _next) => {
    const status = error.status || 500;
    if (status >= 500) console.error(error);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server.' : error.message });
  });
  return app;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 4173;
  const host = process.env.HOST || '127.0.0.1';
  createApp(openDb()).listen(port, host, () => console.log(`Zentech CRM → http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`));
}
