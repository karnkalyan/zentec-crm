import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import { openDb } from '../server/db.mjs';
import { importWorkbook, previewWorkbook } from '../server/import.mjs';
import { createApp } from '../server/index.mjs';

test('Excel import preserves original rows, optional data, dates, and retry safety', async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Test');
  sheet.addRow(['Date', 'Name', 'Address', 'Phone', 'Phone 1', 'Email', 'Email 1', 'Customer product', 'Qty', 'Tracking', 'Age']);
  sheet.addRow([new Date('2026-04-22'), 'Example Customer', '1 Sample St', '555-0100', '555-0101', '', '', '50 years old', '', 'REF-10']);
  sheet.addRow(['4/23/2026', 'Example Customer', '1 Sample St', '', 'extra@example.com', '', '', 'Widget', 3]);
  const bytes = Buffer.from(await workbook.xlsx.writeBuffer());
  const db = openDb(':memory:');
  try {
    assert.deepEqual(await importWorkbook(db, bytes, 'example.xlsx'), { orders: 2, customers: 1, duplicate: false, source: '' });
    assert.deepEqual(await importWorkbook(db, bytes, 'copy.xlsx'), { orders: 2, customers: 0, duplicate: true, source: '' });
    const preview = await previewWorkbook(bytes);
    assert.equal(preview.rowCount, 2);
    assert.equal(preview.suggestedMapping.date, 'Date');
    const customer = db.prepare('SELECT * FROM customers').get();
    assert.equal(customer.phone_alt, '555-0101');
    assert.equal(customer.email, 'extra@example.com');
    assert.equal(customer.age, '50 years old');
    const orders = db.prepare('SELECT * FROM orders ORDER BY id').all();
    assert.deepEqual(orders.map(row => row.order_date), ['2026-04-22', '2026-04-23']);
    assert.equal(orders[0].tracking, 'REF-10');
    assert.equal(JSON.parse(orders[0].source_json).fields['Customer product'], '50 years old');
    const item = db.prepare('SELECT * FROM items').get();
    assert.equal(item.order_id, orders[1].id);
    assert.equal(item.quantity, 3);
  } finally { db.close(); }
});

test('order editing replaces lines atomically and date filters return the expected rows', async () => {
  const db = openDb(':memory:');
  const server = await new Promise((resolve, reject) => {
    const app = createApp(db).listen(0, '127.0.0.1', () => resolve(app));
    app.on('error', reject);
  });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  let token = '';
  async function request(path, data, method = 'POST') {
    const headers = token ? { Authorization: 'Bearer ' + token } : {};
    if (data != null) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + path, {
      method: data == null ? 'GET' : method,
      headers,
      body: data == null ? undefined : JSON.stringify(data),
    });
    return { status: response.status, body: await response.json() };
  }
  try {
    assert.equal((await request('/orders')).status, 401);
    assert.equal((await request('/auth/register', { name: 'Public User', email: 'pub@zentech.local', password: 'secret123' })).status, 403);
    const storedAdmin = db.prepare('SELECT password_hash, role FROM users WHERE email=?').get('sujan@zentek.com');
    assert.equal(storedAdmin.role, 'admin');
    assert.ok(storedAdmin.password_hash.startsWith('$2'));
    assert.notEqual(storedAdmin.password_hash, '123456');
    assert.equal((await request('/auth/login', { email: 'sujan@zentek.com', password: 'wrong' })).status, 401);
    const loggedIn = await request('/auth/login', { email: 'sujan@zentek.com', password: '123456' });
    assert.equal(loggedIn.status, 200);
    token = loggedIn.body.token;
    assert.equal((await request('/auth/me')).body.user.email, 'sujan@zentek.com');
    const badMe = await fetch(base + '/auth/me', { headers: { Authorization: 'Bearer invalid.jwt.token' } });
    assert.equal(badMe.status, 401);

    // Change own password + admin user creation & password reset
    assert.equal((await request('/auth/password', { currentPassword: 'wrong', newPassword: 'newpass123' }, 'PUT')).status, 400);
    assert.equal((await request('/auth/password', { currentPassword: '123456', newPassword: 'newpass123' }, 'PUT')).status, 200);
    assert.equal((await request('/auth/login', { email: 'sujan@zentek.com', password: 'newpass123' })).status, 200);
    const createdMember = await request('/users', { name: 'Staff User', email: 'staff@zentek.com', password: 'staff123', role: 'member' });
    assert.equal(createdMember.status, 201);
    assert.equal((await request(`/users/${createdMember.body.id}/password`, { newPassword: 'reset999' }, 'PUT')).status, 200);
    assert.equal((await request('/auth/login', { email: 'staff@zentek.com', password: 'reset999' })).status, 200);
    assert.equal((await request(`/users/${createdMember.body.id}`, {}, 'DELETE')).status, 200);

    // Changing ADMIN_EMAIL / ADMIN_PASSWORD env vars syncs the configured admin on existing DB
    const tmpDir = mkdtempSync(join(tmpdir(), 'zentech-test-'));
    const tmpDbPath = join(tmpDir, 'test.sqlite');
    try {
      const db1 = openDb(tmpDbPath);
      db1.close();
      process.env.ADMIN_EMAIL = 'sujanbk@zentek.com';
      process.env.ADMIN_PASSWORD = 'envpass123';
      const db2 = openDb(tmpDbPath);
      const synced = db2.prepare('SELECT email, password_hash, role FROM users WHERE email=?').get('sujanbk@zentek.com');
      assert.equal(synced.role, 'admin');
      assert.equal(bcrypt.compareSync('envpass123', synced.password_hash), true);
      db2.close();
    } finally {
      delete process.env.ADMIN_EMAIL;
      delete process.env.ADMIN_PASSWORD;
      rmSync(tmpDir, { recursive: true, force: true });
    }

    const { body: customer } = await request('/customers', { name: 'Example Customer', phone_alt: '+1 555 0100' });
    assert.equal(customer.email, '');
    const payload = { customer_id: customer.id, order_date: '2026-06-11', status: 'Pending', items: [{ product: 'Widget', quantity: 2 }, { product: 'Cable' }] };
    const added = await request('/orders', payload);
    assert.equal(added.status, 201);
    assert.equal(added.body.items[1].quantity, null);
    const endpoint = '/orders/' + added.body.id;
    const rejected = await request(endpoint, { ...payload, items: [{ product: 'Widget', quantity: -1 }] }, 'PUT');
    assert.equal(rejected.status, 400);
    assert.equal((await request(endpoint)).body.items.length, 2);
    const updated = await request(endpoint, { ...payload, status: 'Shipped', items: [{ product: 'Widget', quantity: 7 }] }, 'PUT');
    assert.equal(updated.body.items.length, 1);
    assert.equal(updated.body.customer.phone_alt, '+1 555 0100');
    const matching = await request('/orders?from=2026-06-11&to=2026-06-11&status=Shipped&q=Widget');
    assert.equal(matching.body.total, 1);
    assert.equal(matching.body.rows[0].quantity, 7);
    assert.equal((await request('/orders?from=2026-06-12')).body.total, 0);
    assert.equal((await request('/customers/' + customer.id)).body.orders.length, 1);
    const methods = await request('/payment-methods');
    assert.ok(methods.body.some(method => method.name === 'Zelle'));
    const method = await request('/payment-methods', { name: 'Bank transfer' });
    assert.equal(method.status, 201);
    assert.equal((await request('/payment-methods', { name: 'bank transfer' })).body.id, method.body.id);
    const invalidCard = await request('/customers/' + customer.id, {
      ...customer, card_brand: 'Visa', card_last4: '00001234',
    }, 'PUT');
    assert.equal(invalidCard.status, 400);
    const masked = await request('/customers/' + customer.id, {
      ...customer, card_brand: 'Visa', card_last4: '0123',
    }, 'PUT');
    assert.equal(masked.body.card_last4, '0123');
    const badAmount = await request(endpoint, { ...payload, total_amount: '7.123' }, 'PUT');
    assert.equal(badAmount.status, 400);
    const paidOrder = await request(endpoint, {
      ...payload, total_amount: '45.60', currency: 'USD', payment_method_id: method.body.id,
    }, 'PUT');
    assert.equal(paidOrder.body.amount_cents, 4560);
    assert.equal(paidOrder.body.payment_method, 'Bank transfer');
    assert.equal((await request(endpoint, payload, 'PUT')).body.amount_cents, 4560);
    const dashboard = await request('/dashboard');
    assert.deepEqual(dashboard.body.amounts, [{ currency: 'USD', cents: 4560 }]);
    const inUse = (await request('/payment-methods')).body.find(item => item.id === method.body.id);
    assert.equal(inUse.orders, 1);
    assert.equal((await request('/payment-methods/' + method.body.id, {}, 'DELETE')).status, 409);
    assert.equal((await request('/payment-methods/' + method.body.id, { name: 'zelle' }, 'PUT')).status, 409);
    const renamed = await request('/payment-methods/' + method.body.id, { name: 'Wire transfer' }, 'PUT');
    assert.equal(renamed.body.name, 'Wire transfer');
    assert.equal((await request(endpoint)).body.payment_method, 'Wire transfer');
    const spare = await request('/payment-methods', { name: 'Cash' });
    assert.equal((await request('/payment-methods/' + spare.body.id, {}, 'DELETE')).body.deleted, true);
    assert.equal((await request('/payment-methods/' + spare.body.id, {}, 'DELETE')).status, 404);

    // Custom Excel column mapping + separated data sources + source management
    const customWb = new ExcelJS.Workbook();
    const customSheet = customWb.addWorksheet('Shop');
    customSheet.addRow(['Order Created', 'Buyer Full Name', 'Item Title', 'Units', 'Order Value', 'Pay Mode', 'Courier Ref']);
    customSheet.addRow(['2026-07-01', 'Alice Buyer', 'Herbal Tea', 3, '$29.50', 'Stripe', 'TRK-900']);
    const customBytes = Buffer.from(await customWb.xlsx.writeBuffer());
    const previewRes = await fetch(base + '/imports/preview?filename=shop.xlsx', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/octet-stream' },
      body: customBytes,
    });
    assert.equal(previewRes.status, 200);
    const previewBody = await previewRes.json();
    assert.deepEqual(previewBody.headers, ['Order Created', 'Buyer Full Name', 'Item Title', 'Units', 'Order Value', 'Pay Mode', 'Courier Ref']);
    const customMapping = {
      date: 'Order Created', name: 'Buyer Full Name', product: 'Item Title',
      quantity: 'Units', amount: 'Order Value', payment_method: 'Pay Mode', tracking: 'Courier Ref',
    };
    const importA = await fetch(base + '/imports?filename=shop.xlsx&source=Shopify', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/octet-stream',
        'X-Import-Mapping': JSON.stringify(customMapping),
      },
      body: customBytes,
    });
    assert.equal(importA.status, 200);
    const importABody = await importA.json();
    assert.deepEqual(importABody, { orders: 1, customers: 1, duplicate: false, source: 'Shopify' });

    // Same file imported under a different source creates separated records
    const importB = await fetch(base + '/imports?filename=shop.xlsx&source=Amazon', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/octet-stream',
        'X-Import-Mapping': JSON.stringify(customMapping),
      },
      body: customBytes,
    });
    assert.equal((await importB.json()).customers, 1);

    assert.equal((await request('/orders?source=Shopify')).body.total, 1);
    assert.equal((await request('/orders?source=Amazon')).body.total, 1);
    assert.equal((await request('/dashboard?source=Shopify')).body.orders, 1);
    assert.equal((await request('/sources')).body.some(s => s.name === 'Shopify' && s.orders === 1), true);

    const renamedSource = await request('/sources', { from: 'Shopify', to: 'Shopify US' }, 'PUT');
    assert.equal(renamedSource.status, 200);
    assert.equal((await request('/orders?source=Shopify%20US')).body.total, 1);

    const deletedSource = await request('/sources?name=Amazon', {}, 'DELETE');
    assert.equal(deletedSource.status, 200);
    assert.equal((await request('/orders?source=Amazon')).body.total, 0);
    assert.equal((await request('/orders?source=Shopify%20US')).body.total, 1);

  } finally {
    await new Promise(resolve => server.close(resolve));
    db.close();
  }
});
