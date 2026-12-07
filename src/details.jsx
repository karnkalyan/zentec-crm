import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, ArrowUpRight, Boxes, CalendarDays, ChevronRight, ClipboardList, ContactRound, FileSpreadsheet, FileText, Hash, Mail, MapPin, MapPinned, Package, Pencil, Phone, Plus, Printer, ReceiptText, Truck, Wallet, X } from 'lucide-react';
import { Button, Input } from './components/ui';
import { CardReference, FormCard, PaymentFields } from './payments';
import { Avatar, customerLabel, dateLabel, displayMoney, Empty, Field, formatted, OrderTable, query, Results, SearchField, SourceBadge, Status, statuses, today, useData, useDebounced } from './shared';

const rise = { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } };
const stagger = i => ({ ...rise, transition: { duration: .24, delay: i * .05, ease: [.22, 1, .36, 1] } });

function printAs(title) {
  const previous = document.title;
  document.title = title;
  const restore = () => { document.title = previous; window.removeEventListener('afterprint', restore); };
  window.addEventListener('afterprint', restore);
  window.print();
}

/** In-page header used by every detail, statement and editor page. */
export function PageShell({ eyebrow, title, subtitle, back, backLabel = 'Back', actions, children }) {
  return <motion.article className="detail-page" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .22 }}>
    <header className="detail-toolbar no-print">
      <div className="detail-title">
        <motion.button type="button" className="back-btn" onClick={back} whileHover={{ x: -2 }} whileTap={{ scale: .95 }} aria-label={backLabel}>
          <ArrowLeft size={18} />
        </motion.button>
        <div>{eyebrow && <span className="detail-eyebrow">{eyebrow}</span>}<h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>
      </div>
      {actions && <div className="detail-actions">{actions}</div>}
    </header>
    {children}
  </motion.article>;
}

function SheetBrand() {
  return <div className="sheet-brand"><span className="sheet-logo"><Boxes size={20} /></span><div><strong>Zentech</strong><small>CRM Workspace</small></div></div>;
}

const addressLines = c => [c.address, [c.city, c.state].filter(Boolean).join(', ') + (c.postal_code ? ' ' + c.postal_code : '')].map(v => v?.trim()).filter(Boolean);

function contact(field, value) {
  if (!value) return null;
  const text = String(value);
  if (field.startsWith('email') && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return <a href={'mailto:' + text}>{text}</a>;
  if (field.startsWith('phone') && /^[+()\d .-]{6,}$/.test(text)) return <a href={'tel:' + text.replace(/[^\d+]/g, '')}>{text}</a>;
  return text;
}

function DetailsGrid({ entries }) {
  return <dl className="details-grid">{entries.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value || '—'}</dd></div>)}</dl>;
}

/* ---------------------------------- Orders --------------------------------- */

export function OrderPage({ id, version, go, back }) {
  const response = useData('/orders/' + id, version);
  const order = response.data;
  return <PageShell eyebrow="Order details" title={order?.code || 'Order'} back={back} backLabel="Back to orders"
    subtitle={order ? `${dateLabel(order.order_date)} · ${order.customer.name}` : undefined}
    actions={order && <>
      <Button variant="outline" onClick={() => go('customers/' + order.customer_id)}><ContactRound size={16} /> Customer</Button>
      <Button variant="outline" onClick={() => printAs(order.code + ' – ' + order.customer.name)}><Printer size={16} /> Print</Button>
      <Button onClick={() => go(`orders/${id}/edit`)}><Pencil size={16} /> Edit order</Button>
    </>}>
    <Results response={response}>{order => <div className="document-layout">
      <OrderSheet order={order} />
      <aside className="document-aside no-print">
        <motion.section className="panel aside-card" {...stagger(1)}>
          <h3>Status</h3><Status value={order.status} />
          <dl className="aside-list">
            <div><dt><CalendarDays size={14} /> Order date</dt><dd>{dateLabel(order.order_date)}</dd></div>
            <div><dt><Truck size={14} /> Tracking</dt><dd>{order.tracking || '—'}</dd></div>
            <div><dt><Wallet size={14} /> Payment</dt><dd>{order.payment_method || '—'}</dd></div>
            <div><dt><ReceiptText size={14} /> Total</dt><dd>{displayMoney(order.amount_cents, order.currency)}</dd></div>
            {order.data_source && <div><dt><FileSpreadsheet size={14} /> Source</dt><dd><SourceBadge value={order.data_source} /></dd></div>}
          </dl>
        </motion.section>
        <motion.section className="panel aside-card" {...stagger(2)}>
          <h3>Customer</h3>
          <button type="button" className="aside-person" onClick={() => go('customers/' + order.customer_id)}>
            <Avatar name={order.customer.name} id={order.customer.id} />
            <span><strong>{order.customer.name}</strong><small>{customerLabel(order.customer) || 'Address unavailable'}</small></span>
            <ArrowUpRight size={15} />
          </button>
          <Button variant="outline" size="sm" className="full" onClick={() => go(`customers/${order.customer_id}/statement`)}><FileText size={15} /> Customer statement</Button>
        </motion.section>
        {order.source && <motion.details className="panel aside-card source" {...stagger(3)}>
          <summary><FileSpreadsheet size={16} /> Original workbook row <ChevronRight size={15} /></summary>
          <div className="source-body"><p>{order.source_file} · {order.source.sheet} · Row {order.source_row}</p>
            <DetailsGrid entries={Object.entries(order.source.fields).map(([key, value]) => [key, String(value)])} /></div>
        </motion.details>}
      </aside>
    </div>}</Results>
  </PageShell>;
}

function OrderSheet({ order }) {
  const c = order.customer;
  const units = order.items.reduce((sum, item) => sum + (item.quantity || 0), 0);
  return <motion.article className="print-sheet" {...stagger(0)}>
    <header className="sheet-head">
      <SheetBrand />
      <div className="sheet-title"><h2>Order</h2><span>{order.code}</span></div>
    </header>
    <div className="sheet-meta">
      <div><small>Order date</small><strong>{dateLabel(order.order_date)}</strong></div>
      <div><small>Status</small><strong><Status value={order.status} /></strong></div>
      <div><small>Payment option</small><strong>{order.payment_method || '—'}</strong></div>
      <div><small>Tracking reference</small><strong>{order.tracking || '—'}</strong></div>
    </div>
    <div className="sheet-parties">
      <section><h4>Customer</h4><strong>{c.name}</strong>
        {addressLines(c).map(line => <p key={line}>{line}</p>)}
        {c.phone && <p><Phone size={12} /> {c.phone}{c.phone_alt ? ' · ' + c.phone_alt : ''}</p>}
        {c.email && <p><Mail size={12} /> {c.email}</p>}
      </section>
      <section className="sheet-total-box"><h4>Order total</h4>
        <strong className="sheet-amount">{displayMoney(order.amount_cents, order.currency)}</strong>
        <p>{formatted(order.items.length)} product line{order.items.length === 1 ? '' : 's'} · {formatted(units)} unit{units === 1 ? '' : 's'}</p>
      </section>
    </div>
    <table className="sheet-table">
      <thead><tr><th className="col-n">#</th><th>Product</th><th className="numeric">Quantity</th></tr></thead>
      <tbody>{order.items.length ? order.items.map((item, i) => <tr key={item.id}>
        <td className="col-n">{i + 1}</td><td>{item.product || '—'}</td><td className="numeric">{item.quantity == null ? '—' : formatted(item.quantity)}</td>
      </tr>) : <tr><td colSpan={3} className="sheet-empty"><Package size={15} /> No product or quantity recorded.</td></tr>}</tbody>
      <tfoot>
        <tr><td colSpan={2}>Total units</td><td className="numeric">{formatted(units)}</td></tr>
        <tr className="grand"><td colSpan={2}>Order total {order.amount_cents != null && <small>({order.currency})</small>}</td><td className="numeric">{displayMoney(order.amount_cents, order.currency)}</td></tr>
      </tfoot>
    </table>
    {order.notes && <section className="sheet-notes"><h4>Notes</h4><p>{order.notes}</p></section>}
    <footer className="sheet-foot"><span>Zentech CRM · {order.code}</span><span>Printed {dateLabel(today())}</span></footer>
  </motion.article>;
}

/* -------------------------------- Customers -------------------------------- */

const customerDetails = [
  ['phone', 'Primary phone'], ['phone_alt', 'Additional phone'], ['email', 'Primary email'], ['email_alt', 'Additional email'],
  ['address', 'Street address'], ['city', 'City'], ['state', 'State'], ['postal_code', 'Postal code'], ['age', 'Age information'], ['data_source', 'Data source'], ['notes', 'Notes'],
];

function totalsByCurrency(orders) {
  const totals = new Map();
  for (const order of orders) if (order.amount_cents != null) totals.set(order.currency, (totals.get(order.currency) ?? 0) + order.amount_cents);
  return [...totals];
}

export function CustomerPage({ id, version, go, back }) {
  const response = useData('/customers/' + id, version);
  const customer = response.data;
  return <PageShell eyebrow="Customer profile" title={customer?.name || 'Customer'} back={back} backLabel="Back to customers"
    subtitle={customer ? customerLabel(customer) || 'Address unavailable' : undefined}
    actions={customer && <>
      <Button variant="outline" onClick={() => go(`customers/${id}/edit`)}><Pencil size={16} /> Edit</Button>
      <Button variant="outline" onClick={() => go(`customers/${id}/statement`)}><FileText size={16} /> Statement</Button>
      <Button onClick={() => go(`customers/${id}/new-order`)}><Plus size={16} /> New order</Button>
    </>}>
    <Results response={response}>{customer => {
      const totals = totalsByCurrency(customer.orders);
      const latest = customer.orders[0]?.order_date;
      return <>
        <div className="customer-stats">
          {[
            ['Orders', formatted(customer.orders.length), ClipboardList],
            ['Recorded value', totals.length ? totals.map(([cur, cents]) => displayMoney(cents, cur)).join(' · ') : '—', Wallet],
            ['Latest order', dateLabel(latest), CalendarDays],
            ['Units ordered', formatted(customer.orders.reduce((s, o) => s + (o.quantity || 0), 0)), Package],
          ].map(([label, value, Icon], i) => <motion.div key={label} className="panel stat-card" {...stagger(i)}>
            <span className="glass-section-icon"><Icon size={16} /></span><div><small>{label}</small><strong>{value}</strong></div>
          </motion.div>)}
        </div>
        <div className="customer-grid">
          <motion.div {...stagger(2)}><FormCard title="Contact information" icon={ContactRound}>
            <DetailsGrid entries={customerDetails.slice(0, 4).map(([field, label]) => [label, contact(field, customer[field])])} />
          </FormCard></motion.div>
          <motion.div {...stagger(3)}><FormCard title="Address and notes" icon={MapPinned}>
            <DetailsGrid entries={customerDetails.slice(4).map(([field, label]) => [label, customer[field]])} />
          </FormCard></motion.div>
          <motion.div {...stagger(4)}><CardReference customer={customer} /></motion.div>
        </div>
        <motion.section className="panel" {...stagger(5)}>
          <div className="panel-head"><div><h2>Order history</h2><p>{formatted(customer.orders.length)} orders · click a row to open the printable order</p></div>
            <Button variant="outline" size="sm" onClick={() => go(`customers/${id}/statement`)}><Printer size={15} /> Print statement</Button></div>
          <OrderTable rows={customer.orders} onOpen={orderId => go('orders/' + orderId)} />
        </motion.section>
      </>;
    }}</Results>
  </PageShell>;
}

export function StatementPage({ id, version, back }) {
  const response = useData('/customers/' + id, version);
  const [range, setRange] = useState({ from: '', to: '' });
  const customer = response.data;
  return <PageShell eyebrow="Customer statement" title={customer?.name || 'Statement'} back={back} backLabel="Back to customer"
    subtitle="Printable summary of every order for this customer"
    actions={customer && <Button onClick={() => printAs('Statement – ' + customer.name)}><Printer size={16} /> Print statement</Button>}>
    <div className="statement-filters panel no-print">
      <label className="filter-field"><span>From</span><input type="date" value={range.from} onChange={e => setRange(r => ({ ...r, from: e.target.value }))} /></label>
      <label className="filter-field"><span>To</span><input type="date" value={range.to} onChange={e => setRange(r => ({ ...r, to: e.target.value }))} /></label>
      {(range.from || range.to) && <Button variant="ghost" size="sm" onClick={() => setRange({ from: '', to: '' })}><X size={14} /> Clear period</Button>}
      <span className="statement-hint">Set a period to limit the statement, or leave empty for full history.</span>
    </div>
    <Results response={response}>{customer => <StatementSheet customer={customer} range={range} />}</Results>
  </PageShell>;
}

function StatementSheet({ customer, range }) {
  const orders = useMemo(() => customer.orders
    .filter(o => (!range.from || o.order_date >= range.from) && (!range.to || o.order_date <= range.to))
    .slice().sort((a, b) => a.order_date.localeCompare(b.order_date) || a.id - b.id), [customer, range]);
  const totals = totalsByCurrency(orders);
  const units = orders.reduce((s, o) => s + (o.quantity || 0), 0);
  const period = range.from || range.to ? `${range.from ? dateLabel(range.from) : 'Start'} – ${range.to ? dateLabel(range.to) : 'Today'}`
    : orders.length ? `${dateLabel(orders[0].order_date)} – ${dateLabel(orders.at(-1).order_date)}` : 'No orders';
  return <motion.article className="print-sheet" {...stagger(0)}>
    <header className="sheet-head">
      <SheetBrand />
      <div className="sheet-title"><h2>Statement</h2><span>Issued {dateLabel(today())}</span></div>
    </header>
    <div className="sheet-parties">
      <section><h4>Statement for</h4><strong>{customer.name}</strong>
        {addressLines(customer).map(line => <p key={line}>{line}</p>)}
        {customer.phone && <p><Phone size={12} /> {customer.phone}</p>}
        {customer.email && <p><Mail size={12} /> {customer.email}</p>}
      </section>
      <section className="sheet-total-box"><h4>Statement period</h4><strong className="sheet-period">{period}</strong>
        <p>Customer #{customer.id}</p></section>
    </div>
    <div className="sheet-meta">
      <div><small>Orders</small><strong>{formatted(orders.length)}</strong></div>
      <div><small>Units</small><strong>{formatted(units)}</strong></div>
      <div className="wide"><small>Recorded total</small><strong>{totals.length ? totals.map(([cur, cents]) => displayMoney(cents, cur)).join(' · ') : 'No amounts recorded'}</strong></div>
    </div>
    <table className="sheet-table statement-table">
      <thead><tr><th>Date</th><th>Order</th><th>Products</th><th className="numeric">Qty</th><th>Payment</th><th>Status</th><th className="numeric">Amount</th></tr></thead>
      <tbody>{orders.length ? orders.map(order => <tr key={order.id}>
        <td className="nowrap">{dateLabel(order.order_date)}</td><td className="nowrap strong">{order.code}</td>
        <td>{order.products || '—'}</td><td className="numeric">{order.quantity ?? '—'}</td>
        <td>{order.payment_method || '—'}</td><td>{order.status}</td>
        <td className="numeric nowrap">{displayMoney(order.amount_cents, order.currency)}</td>
      </tr>) : <tr><td colSpan={7} className="sheet-empty">No orders in this period.</td></tr>}</tbody>
      <tfoot>
        <tr><td colSpan={3}>Total units</td><td className="numeric">{formatted(units)}</td><td colSpan={3} /></tr>
        {(totals.length ? totals : [['', null]]).map(([cur, cents]) => <tr key={cur || 'none'} className="grand">
          <td colSpan={6}>Total {cur && <small>({cur})</small>}</td><td className="numeric nowrap">{cents == null ? '—' : displayMoney(cents, cur)}</td>
        </tr>)}
      </tfoot>
    </table>
    <footer className="sheet-foot"><span>Zentech CRM · Customer statement</span><span>Page generated {dateLabel(today())}</span></footer>
  </motion.article>;
}

/* ---------------------------------- Forms ---------------------------------- */

const fields = [
  ['name','Full name',false,true], ['phone','Primary phone',true], ['phone_alt','Additional phone',true],
  ['email','Primary email',true], ['email_alt','Additional email',true], ['address','Street address',true,true],
  ['city','City',true], ['state','State',true], ['postal_code','Postal code',true], ['age','Age information',true], ['data_source','Data source',true,true],
];

export function CustomerForm({ customer, save, cancel, busy, error }) {
  const [form, setForm] = useState(() => ({ ...customer }));
  const change = (key, value) => setForm(prev => ({ ...prev, [key]: value }));
  const renderField = ([key, label, optional, wide]) => <Field key={key} label={label} optional={optional} wide={wide}>
    <Input required={!optional} maxLength={300} autoFocus={key === 'name'} value={form[key] || ''} onChange={e => change(key, e.target.value)}
      inputMode={key.startsWith('phone') ? 'tel' : key.startsWith('email') ? 'email' : undefined} />
  </Field>;
  return <form className="panel editor-panel" onSubmit={e => { e.preventDefault(); save(form); }}>
    <div className="modal-body customer-editor">
      <FormCard title="Contact information" icon={ContactRound}><div className="form-grid">{fields.slice(0, 5).map(renderField)}</div></FormCard>
      <FormCard title="Address and notes" icon={MapPinned}><div className="form-grid">
        {fields.slice(5).map(renderField)}
        <Field label="Notes" wide optional><textarea rows={3} value={form.notes || ''} onChange={e => change('notes', e.target.value)} /></Field>
      </div></FormCard>
      <CardReference customer={form} change={change} />
      {error && <div className="error-box" role="alert">{error}</div>}
    </div>
    <div className="modal-footer"><Button type="button" variant="outline" disabled={busy} onClick={cancel}>Cancel</Button>
      <Button disabled={busy}>{busy ? 'Saving…' : 'Save customer'}</Button></div>
  </form>;
}

function CustomerPicker({ selected, onSelect, issue }) {
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const result = useData(selected ? null : '/customers?' + query({ q, limit: 8 }), 0);
  return <div className="picker"><div className="form-label">Customer</div>
    {selected ? <div className="selected-customer"><Avatar name={selected.name} id={selected.id} /><div><strong>{selected.name}</strong><small>{customerLabel(selected)}</small></div><button type="button" className="btn plain small" onClick={() => onSelect(null)}>Change</button></div>
      : <><SearchField value={search} onChange={setSearch} placeholder="Find an existing customer…" />
        <div className="picker-results" aria-label="Matching customers">
          {result.loading ? <p>Searching customers…</p> : result.error ? <p>{result.error}</p> : result.data?.rows.length ? result.data.rows.map(customer => <button type="button" key={customer.id} onClick={() => onSelect(customer)}>
            <Avatar name={customer.name} id={customer.id} /><span><strong>{customer.name}</strong><small>{customerLabel(customer) || customer.phone || '—'}</small></span><ChevronRight size={15} /></button>) : <p>No customers found. Add a profile from Customers first.</p>}
        </div></>}
    {issue && <p className="field-error" role="alert">Choose a customer to continue.</p>}
  </div>;
}

export function OrderForm({ order, customer, save, cancel, busy, error }) {
  const [selected, setSelected] = useState(order?.customer || customer || null);
  const [issue, setIssue] = useState(false);
  const [addingPayment, setAddingPayment] = useState(false);
  const [form, setForm] = useState(() => ({ order_date: order?.order_date || today(), status: order?.status || 'Pending', tracking: order?.tracking || '', notes: order?.notes || '', data_source: order?.data_source || '', total_amount: order?.amount_cents == null ? '' : (order.amount_cents / 100).toFixed(2), currency: order?.currency || 'USD', payment_method_id: order?.payment_method_id ? String(order.payment_method_id) : '', payment_method: order?.payment_method || '' }));
  const [items, setItems] = useState(() => order?.items?.length ? order.items : [{ product: '', quantity: '' }]);
  useEffect(() => { if (customer && !selected) setSelected(customer); }, [customer]);
  const change = (key, value) => setForm(prev => ({ ...prev, [key]: value }));
  const changeItem = (index, key, value) => setItems(prev => prev.map((item, i) => i === index ? { ...item, [key]: value } : item));
  function submit(event) {
    event.preventDefault();
    if (addingPayment || busy) return;
    if (!selected) { setIssue(true); return; }
    save({ ...form, items, customer_id: selected.id });
  }
  return <form className="panel editor-panel" onSubmit={submit}>
    <div className="modal-body"><CustomerPicker selected={selected} issue={issue} onSelect={value => { setSelected(value); setIssue(false); }} />
      <div className="form-grid order-fields">
        <Field label="Order date"><input type="date" required value={form.order_date} onChange={e => change('order_date', e.target.value)} /></Field>
        <Field label="Status"><select aria-label="Status" value={form.status} onChange={e => change('status', e.target.value)}>{statuses.map(value => <option key={value}>{value}</option>)}</select></Field>
        <Field label="Tracking reference" optional><input value={form.tracking} onChange={e => change('tracking', e.target.value)} /></Field>
        <Field label="Data source" optional><input maxLength={60} placeholder="e.g. Shopify, Manual" value={form.data_source} onChange={e => change('data_source', e.target.value)} /></Field>
      </div>
      <section className="record-section"><div className="record-heading"><h3>Product lines</h3><button type="button" className="btn secondary small" disabled={items.length >= 100} onClick={() => setItems(prev => [...prev, { product: '', quantity: '' }])}><Plus size={15} /> Add line</button></div>
        <div className="product-fields">{items.map((item, index) => <motion.div className="product-line" key={index} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}>
          <input aria-label={`Product ${index + 1}`} placeholder="Product name" value={item.product} onChange={e => changeItem(index, 'product', e.target.value)} />
          <input aria-label={`Quantity ${index + 1}`} placeholder="Qty" type="number" min="1" step="1" value={item.quantity ?? ''} onChange={e => changeItem(index, 'quantity', e.target.value)} />
          <button type="button" className="icon-btn bordered" aria-label={`Remove product line ${index + 1}`} onClick={() => setItems(prev => prev.filter((_, i) => i !== index))}><X size={17} /></button>
        </motion.div>)}</div>
      </section>
      <PaymentFields form={form} change={change} disabled={busy} onPending={setAddingPayment} />
      <Field label="Order notes" optional><textarea rows={3} value={form.notes} onChange={e => change('notes', e.target.value)} /></Field>
      {error && <div className="error-box" role="alert">{error}</div>}
    </div><div className="modal-footer"><Button type="button" variant="outline" disabled={busy} onClick={cancel}>Cancel</Button><Button disabled={busy || addingPayment}>{busy ? 'Saving…' : 'Save order'}</Button></div>
  </form>;
}

/** Loads the record (when editing) before showing the form. */
export function OrderEditor({ id, customerId, ...props }) {
  const order = useData(id ? '/orders/' + id : null, 0);
  const customer = useData(customerId ? '/customers/' + customerId : null, 0);
  if (order.loading || customer.loading) return <Empty loading />;
  if (order.error || customer.error) return <Empty title="Couldn’t load record" detail={order.error || customer.error} />;
  return <OrderForm order={order.data} customer={customer.data} {...props} />;
}

export function CustomerEditor({ id, ...props }) {
  const customer = useData(id ? '/customers/' + id : null, 0);
  if (customer.loading) return <Empty loading />;
  if (customer.error) return <Empty title="Couldn’t load record" detail={customer.error} />;
  return <CustomerForm customer={customer.data || {}} {...props} />;
}
