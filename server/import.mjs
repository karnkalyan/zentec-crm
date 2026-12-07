import ExcelJS from 'exceljs';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, clean, identity, saveCustomer, statuses, transaction } from './db.mjs';

export const importFields = [
  { key: 'date', label: 'Order date', required: true },
  { key: 'name', label: 'Customer name', required: true },
  { key: 'product', label: 'Product' },
  { key: 'quantity', label: 'Quantity' },
  { key: 'amount', label: 'Order total' },
  { key: 'currency', label: 'Currency' },
  { key: 'payment_method', label: 'Payment method' },
  { key: 'status', label: 'Order status' },
  { key: 'tracking', label: 'Tracking reference' },
  { key: 'phone', label: 'Primary phone' },
  { key: 'phone_alt', label: 'Additional phone' },
  { key: 'email', label: 'Primary email' },
  { key: 'email_alt', label: 'Additional email' },
  { key: 'address', label: 'Street address' },
  { key: 'city', label: 'City' },
  { key: 'state', label: 'State / Province' },
  { key: 'postal_code', label: 'Postal / ZIP code' },
  { key: 'age', label: 'Age' },
  { key: 'notes', label: 'Order notes' },
];

const tokens = {
  date: ['date', 'orderdate', 'createdat', 'purchasedate', 'invoicedate', 'ordercreated', 'txndate'],
  name: ['name', 'customername', 'fullname', 'buyer', 'buyername', 'client', 'clientname', 'recipient', 'customer'],
  address: ['address', 'street', 'streetaddress', 'address1', 'shippingaddress', 'billingaddress'],
  city: ['city', 'town'],
  state: ['state', 'province', 'region'],
  postal_code: ['postalcode', 'zip', 'zipcode', 'postcode', 'pincode'],
  phone: ['phone', 'phonenumber', 'mobile', 'mobilenumber', 'tel', 'telephone', 'contact', 'contactnumber'],
  phone_alt: ['phone1', 'additionalphone', 'alternatephone', 'altphone', 'phone2', 'secondaryphone'],
  email: ['email', 'emailaddress', 'mail', 'customeremail'],
  email_alt: ['email1', 'additionalemail', 'alternateemail', 'altemail', 'email2', 'secondaryemail'],
  product: ['customerproduct', 'product', 'productname', 'item', 'itemname', 'sku', 'medication', 'description', 'products'],
  quantity: ['qty', 'quantity', 'units', 'count', 'pcs', 'pieces'],
  amount: ['amount', 'total', 'totalamount', 'ordertotal', 'price', 'grandtotal', 'subtotal', 'value'],
  currency: ['currency', 'curr'],
  payment_method: ['payment', 'paymentmethod', 'paymentoption', 'paymode', 'paymenttype', 'paidvia'],
  status: ['status', 'orderstatus', 'fulfillmentstatus'],
  tracking: ['tracking', 'trackingnumber', 'trackingref', 'trackingreference', 'awb', 'waybill', 'courier'],
  age: ['age', 'customerage'],
  notes: ['notes', 'note', 'ordernotes', 'comment', 'comments', 'remarks'],
};

const supportedCurrencies = new Set(['USD', 'NPR', 'EUR', 'GBP', 'CAD', 'AUD']);
const normalize = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const isEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const isAge = s => /\b(?:years? old|yrs? old)\b/i.test(s);
const distinct = values => [...new Map(values.filter(Boolean).map(value => [value.toLowerCase(), value])).values()];

export function cleanSource(value) {
  return clean(value).replace(/\s+/g, ' ').slice(0, 60);
}

export function isoDate(value) {
  let iso;
  if (value instanceof Date && !Number.isNaN(value.valueOf())) iso = value.toISOString().slice(0, 10);
  else if (typeof value === 'number') iso = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000).toISOString().slice(0, 10);
  else {
    const text = clean(value);
    const us = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    iso = us ? `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}` : text;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new Error('Enter a valid order date.');
  const parsed = new Date(iso + 'T00:00:00Z');
  if (Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== iso) throw new Error('Enter a valid order date.');
  return iso;
}

function parseAmountCents(value, sheetName, rowNumber) {
  if (value == null || clean(value) === '') return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) throw new Error(`${sheetName}, row ${rowNumber}: amount must be non-negative.`);
    return Math.round(value * 100);
  }
  const stripped = clean(value).replace(/[$€£,\s]/g, '');
  if (!stripped) return null;
  const match = stripped.match(/^(\d{1,9})(?:\.(\d{1,2}))?$/);
  if (!match) throw new Error(`${sheetName}, row ${rowNumber}: invalid amount "${clean(value)}".`);
  return Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
}

function valueOf(cell) {
  if (cell.isMerged && cell.master.address !== cell.address) return '';
  const value = cell.value;
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return value.result ?? value.text ?? value.richText?.map(part => part.text).join('') ?? cell.text;
  }
  return value ?? '';
}

function extractHeaders(sheet) {
  const header = sheet.getRow(1);
  const headers = new Map();
  const exactMap = new Map();
  const lowerMap = new Map();
  const normMap = new Map();
  const headerList = [];
  header.eachCell((cell, col) => {
    const label = clean(valueOf(cell));
    if (label) {
      headers.set(col, label);
      headerList.push(label);
      if (!exactMap.has(label)) exactMap.set(label, col);
      const lower = label.toLowerCase();
      if (!lowerMap.has(lower)) lowerMap.set(lower, col);
      const norm = normalize(label);
      if (norm && !normMap.has(norm)) normMap.set(norm, col);
    }
  });
  return { headers, headerList, exactMap, lowerMap, normMap };
}

function resolveColumns(headerInfo, mapping) {
  const { headers, exactMap, lowerMap, normMap } = headerInfo;
  const cols = {};
  const mappedNames = {};
  for (const [key, aliases] of Object.entries(tokens)) {
    let col;
    if (mapping && Object.hasOwn(mapping, key)) {
      const target = clean(mapping[key]);
      if (target) {
        col = exactMap.get(target) ?? lowerMap.get(target.toLowerCase()) ?? normMap.get(normalize(target));
      }
    } else {
      col = aliases.map(alias => normMap.get(alias)).find(Boolean);
    }
    cols[key] = col || undefined;
    mappedNames[key] = col ? headers.get(col) : '';
  }
  return { cols, mappedNames };
}

function parseSheet(sheet, mapping) {
  const headerInfo = extractHeaders(sheet);
  const { headers } = headerInfo;
  const { cols } = resolveColumns(headerInfo, mapping);
  if (!cols.name || !cols.date) return null;
  const data = [];
  sheet.eachRow((row, number) => {
    if (number === 1) return;
    const raw = {};
    row.eachCell((cell, col) => {
      const value = valueOf(cell);
      if (value !== '') raw[headers.get(col) || `Column ${cell.address.replace(/\d+$/, '')}`] = value;
    });
    if (!Object.keys(raw).length) return;
    const field = key => cols[key] ? valueOf(row.getCell(cols[key])) : '';
    const customer = Object.fromEntries(['name', 'address', 'city', 'state', 'postal_code'].map(key => [key, clean(field(key))]));
    if (!customer.name) throw new Error(`${sheet.name}, row ${number}: customer name is missing.`);
    let date;
    try { date = isoDate(field('date')); } catch { throw new Error(`${sheet.name}, row ${number}: invalid order date.`); }
    const contacts = ['phone', 'phone_alt', 'email', 'email_alt', 'product', 'tracking', 'age'].map(key => clean(field(key)));
    const phones = distinct(contacts.slice(0, 2).filter(value => !isEmail(value) && !isAge(value)));
    const emails = distinct([...contacts.slice(2, 4).filter(value => !isAge(value) && !/^[-–—]+$/.test(value)), ...contacts.filter(isEmail)]);
    [customer.phone = '', customer.phone_alt = ''] = phones;
    [customer.email = '', customer.email_alt = ''] = emails;
    customer.age = distinct([contacts[6], ...contacts.filter(isAge)]).filter(value => value && !isEmail(value)).join(' · ');
    const product = isAge(contacts[4]) || isEmail(contacts[4]) ? '' : contacts[4];
    const tracking = isAge(contacts[5]) || isEmail(contacts[5]) ? '' : contacts[5];
    const quantityText = clean(field('quantity'));
    const quantity = quantityText ? Number(quantityText) : null;
    if (quantity !== null && (!Number.isSafeInteger(quantity) || quantity <= 0)) throw new Error(`${sheet.name}, row ${number}: quantity must be a positive whole number.`);
    const amount_cents = parseAmountCents(field('amount'), sheet.name, number);
    const rawCurrency = clean(field('currency')).toUpperCase();
    const currency = supportedCurrencies.has(rawCurrency) ? rawCurrency : 'USD';
    const payment_method = clean(field('payment_method')).replace(/\s+/g, ' ').slice(0, 40);
    const rawStatus = clean(field('status')).toLowerCase();
    const status = statuses.find(s => s.toLowerCase() === rawStatus) || 'Unspecified';
    const notes = clean(field('notes'));
    data.push({ number, sheet: sheet.name, customer, date, product, quantity, tracking, amount_cents, currency, payment_method, status, notes, raw, phones, emails });
  });
  return data;
}

export async function previewWorkbook(bytes) {
  const workbook = new ExcelJS.Workbook();
  try { await workbook.xlsx.load(bytes); }
  catch { throw new Error('The file could not be read as an Excel .xlsx workbook.'); }
  const sheet = workbook.worksheets.find(ws => ws.rowCount > 0 && extractHeaders(ws).headerList.length > 0);
  if (!sheet) throw new Error('No header row found in this Excel workbook.');
  const headerInfo = extractHeaders(sheet);
  const { mappedNames } = resolveColumns(headerInfo, null);
  const sampleRows = [];
  let dataRows = 0;
  for (const ws of workbook.worksheets) {
    ws.eachRow((row, number) => {
      if (number === 1) return;
      const obj = {};
      let nonEmpty = false;
      row.eachCell((cell, col) => {
        const val = valueOf(cell);
        if (val !== '') {
          nonEmpty = true;
          const label = headerInfo.headers.get(col) || `Column ${col}`;
          obj[label] = val instanceof Date ? val.toISOString().slice(0, 10) : String(val);
        }
      });
      if (nonEmpty) {
        dataRows++;
        if (sampleRows.length < 4 && ws === sheet) sampleRows.push(obj);
      }
    });
  }
  return {
    sheetName: sheet.name,
    sheetCount: workbook.worksheets.length,
    headers: headerInfo.headerList,
    suggestedMapping: mappedNames,
    sampleRows,
    rowCount: dataRows,
  };
}

export async function importWorkbook(db, bytes, filename, options = {}) {
  const dataSource = cleanSource(options.source ?? '');
  const mapping = options.mapping && typeof options.mapping === 'object' ? options.mapping : null;
  const hash = createHash('sha256').update(bytes).digest('hex');
  const getImport = db.prepare('SELECT row_count FROM imports WHERE hash=? AND data_source=?');
  const existing = getImport.get(hash, dataSource);
  if (existing) return { orders: existing.row_count, customers: 0, duplicate: true, source: dataSource };

  const workbook = new ExcelJS.Workbook();
  try { await workbook.xlsx.load(bytes); }
  catch { throw new Error('The file could not be read as an Excel .xlsx workbook.'); }
  const rows = workbook.worksheets.flatMap(sheet => parseSheet(sheet, mapping) ?? []);
  if (!rows.length) throw new Error('No records found. Map both Order date and Customer name columns to import.');

  return transaction(db, () => {
    const imported = getImport.get(hash, dataSource);
    if (imported) return { orders: imported.row_count, customers: 0, duplicate: true, source: dataSource };
    const findCustomer = db.prepare('SELECT * FROM customers WHERE identity=? AND data_source=? ORDER BY id LIMIT 1');
    const insertOrder = db.prepare('INSERT INTO orders(customer_id,order_date,status,tracking,notes,amount_cents,currency,payment_method_id,data_source,source_json,source_file,source_row) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
    const insertItem = db.prepare('INSERT INTO items(order_id,product,quantity) VALUES (?,?,?)');
    const addMethod = db.prepare('INSERT OR IGNORE INTO payment_methods(name) VALUES (?)');
    const findMethod = db.prepare('SELECT id FROM payment_methods WHERE name=? COLLATE NOCASE');
    let customers = 0;
    for (const row of rows) {
      const existingCustomer = findCustomer.get(identity(row.customer), dataSource);
      let id;
      if (existingCustomer) {
        const merged = { ...existingCustomer, data_source: dataSource };
        for (const [key, candidates] of [['phone', row.phones], ['email', row.emails]]) {
          [merged[key] = '', merged[key + '_alt'] = ''] = distinct([merged[key], merged[key + '_alt'], ...candidates]);
        }
        merged.age ||= row.customer.age;
        id = saveCustomer(db, merged, existingCustomer.id);
      } else {
        id = saveCustomer(db, { ...row.customer, data_source: dataSource });
        customers++;
      }
      let methodId = null;
      if (row.payment_method) {
        addMethod.run(row.payment_method);
        methodId = findMethod.get(row.payment_method)?.id ?? null;
      }
      const orderId = insertOrder.run(
        id, row.date, row.status, row.tracking, row.notes,
        row.amount_cents, row.currency, methodId,
        dataSource, JSON.stringify({ sheet: row.sheet, fields: row.raw }), filename, row.number
      ).lastInsertRowid;
      if (row.product || row.quantity !== null) insertItem.run(orderId, row.product, row.quantity);
    }
    db.prepare('INSERT INTO imports(hash,data_source,filename,row_count) VALUES (?,?,?,?)').run(hash, dataSource, filename, rows.length);
    return { orders: rows.length, customers, duplicate: false, source: dataSource };
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  const source = process.argv[3] || '';
  if (!file) {
    console.error('Usage: npm run import:excel -- "path/to/crm.xlsx" ["Source Name"]');
    process.exitCode = 1;
  } else {
    const db = openDb();
    try {
      const result = await importWorkbook(db, await readFile(file), basename(file), { source });
      console.log(result.duplicate ? `Workbook already imported (${result.orders} records).` :
        `Imported ${result.orders} order records and ${result.customers} customer profiles${result.source ? ` into source "${result.source}"` : ''}.`);
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    } finally { db.close(); }
  }
}
