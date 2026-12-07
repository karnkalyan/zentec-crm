import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import { toast } from 'sonner';
import { Card, Button, Input } from './components/ui';
import { ArrowRight, ArrowUpRight, CalendarDays, Check, ChevronDown, ChevronRight, ChevronUp, ClipboardList, CloudUpload, Columns3, Database, FileSpreadsheet, FolderKanban, ListFilter, Mail, Pencil, Phone, Plus, Radio, Trash2, Users, Wallet, X } from 'lucide-react';
import { api, Avatar, customerLabel, dateLabel, displayMoney, Empty, Field, formatted, monthLabel, OrderTable, PageNav, query, Results, SearchField, SourceBadge, SourceSelect, statuses, useData, useDebounced, write } from './shared';

const metrics = [
  { key: 'orders', label: 'Total orders', note: 'Across all order dates', icon: ClipboardList, color: 'blue' },
  { key: 'customers', label: 'Customers', note: 'Unique customer profiles', icon: Users, color: 'orange' },
  { key: 'tracked', label: 'With tracking', note: 'Orders with a tracking reference', icon: Radio, color: 'teal' },
  { key: 'amounts', label: 'Recorded order value', note: 'Orders with a recorded amount', icon: Wallet, color: 'purple' },
];

function monthSeries(latest, rows) {
  if (!latest) return [];
  const map = new Map(rows.map(row => [row.month, row]));
  const [year, month] = latest.split('-').map(Number);
  return Array.from({ length: 12 }, (_, i) => {
    const key = new Date(Date.UTC(year, month - 12 + i, 1)).toISOString().slice(0, 7);
    return { key, label: monthLabel(key), count: map.get(key)?.count || 0, tracked: map.get(key)?.tracked || 0 };
  });
}

function Activity({ data }) {
  const [range, setRange] = useState(6);
  const [active, setActive] = useState(null);
  const months = monthSeries(data.latest, data.monthly).slice(-range);
  const max = Math.max(1, ...months.map(month => month.count));
  const step = Math.max(1, Math.ceil(max / 40) * 10);
  const chartHeight = 155;
  const x = i => i * 600 / Math.max(1, months.length - 1);
  const y = value => chartHeight - value / (step * 4) * chartHeight;
  const pathFor = key => months.map((m, i) => `${i ? 'L' : 'M'} ${x(i)} ${y(m[key])}`).join(' ');
  const activeMonth = months[active];
  return <Card className="activity-panel">
    <div className="panel-head"><div><h2>Order activity</h2><p>Monthly order volume and tracking coverage</p></div>
      <div className="chart-controls" role="group" aria-label="Order activity period">{[3,6,12].map(value =>
        <button key={value} aria-pressed={range === value} onClick={() => { setActive(null); setRange(value); }}>{value} mo</button>)}</div>
    </div>
    {!months.length ? <Empty title="No order activity yet" detail="Your order history will appear here." /> : <>
      <div className="chart-key"><span><i className="key-blue" /> Orders</span><span><i className="key-orange" /> With tracking</span>
        {activeMonth && <strong>{activeMonth.label} · {formatted(activeMonth.count)} orders · {formatted(activeMonth.tracked)} tracked</strong>}
      </div>
      <div className="area-chart">
        <div className="area-scale">{[4,3,2,1,0].map(i => <span key={i}>{formatted(i * step)}</span>)}</div>
        <div className="area-inner">
          <svg viewBox="0 0 600 155" preserveAspectRatio="none" aria-hidden="true">
            <defs><linearGradient id="order-area" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#5590ff" stopOpacity=".44" /><stop offset="1" stopColor="#5590ff" stopOpacity=".03" /></linearGradient>
              <linearGradient id="tracked-area" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#ff974e" stopOpacity=".36" /><stop offset="1" stopColor="#ff974e" stopOpacity=".03" /></linearGradient></defs>
            {[0,1,2,3,4].map(i => <line key={i} x2="600" y1={i * chartHeight / 4} y2={i * chartHeight / 4} className="area-grid" />)}
            {['count','tracked'].map((key, i) => <g key={key}>
              <path d={pathFor(key) + ' L 600 155 L 0 155 Z'} fill={i ? 'url(#tracked-area)' : 'url(#order-area)'} />
              <path d={pathFor(key)} stroke={i ? '#ef8948' : '#5389f5'} fill="none" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
            </g>)}
            {activeMonth && <line className="area-crosshair" x1={x(active)} x2={x(active)} y2="155" />}
          </svg>
          <div className="chart-months">{months.map((month, index) => <button key={month.key}
            aria-label={`${month.key}, ${month.count} orders, ${month.tracked} tracked`} aria-pressed={active === index}
            title={`${month.count} orders · ${month.tracked} tracked`} onPointerEnter={() => setActive(index)} onFocus={() => setActive(index)}
            onClick={() => setActive(index)}>{month.label}</button>)}</div>
        </div>
      </div>
    </>}
  </Card>;
}

function StatusSummary({ data, seeOrders, source }) {
  const counts = new Map(data.status.map(row => [row.status, row.count]));
  const overview = [...statuses.filter(status => status !== 'Unspecified'), 'Unspecified'];
  return <section className="panel status-panel"><div className="panel-head"><div><h2>Order status</h2><p>Current fulfillment breakdown</p></div><span className="panel-icon"><ListFilter size={19} /></span></div>
    <div className="status-list">{overview.map(value => {
      const count = counts.get(value) || 0;
      return <button key={value} className="status-line" onClick={() => seeOrders({ status: value, source })}>
        <i className={'status-dot dot-' + value.toLowerCase()} /><span>{value}</span><strong>{formatted(count)}</strong>
      </button>;
    })}</div>
  </section>;
}

export function Overview({ version, openOrder, seeOrders }) {
  const [source, setSource] = useState('');
  const sourcesRes = useData('/sources', version);
  const response = useData('/dashboard?' + query({ source }), version);
  const sources = sourcesRes.data || [];
  return <Results response={response}>{data => <>
    <div className="dataset-line">
      <div className="dataset-controls">
        <span className="dataset-chip"><i /> CRM database</span>
        {sources.length > 0 && <SourceSelect value={source} onChange={setSource} sources={sources} ariaLabel="Filter dashboard by data source" />}
      </div>
      {data.latest && <button className="latest-link" onClick={() => seeOrders({ from: data.latest, to: data.latest, source })}><CalendarDays size={15} /> Latest order date <b>{dateLabel(data.latest)}</b><ArrowUpRight size={13} /></button>}
    </div>
    <div className="metric-grid">{metrics.map(({ key, label, note, icon: Icon, color }) => <motion.article className="metric panel glass-card" key={key} whileHover={{ y: -3 }} transition={{ duration: .18 }}>
      <div className="metric-top"><span>{label}</span><i className={'metric-icon metric-' + color}><Icon size={20} /></i></div>
      <div className={'metric-value' + (key === 'amounts' ? ' metric-money' : '')}>{key === 'amounts'
        ? data.amounts.length > 1 ? formatted(data.amounts.length) + ' currencies' : displayMoney(data.amounts[0]?.cents, data.amounts[0]?.currency)
        : formatted(data[key])}</div><p>{key === 'amounts' ? data.amounts.length > 1 ? data.amounts.map(amount => displayMoney(amount.cents, amount.currency)).join(' · ')
        : data.amounts.length ? note : 'No amounts recorded' : note}</p>
    </motion.article>)}</div>
    <div className="dashboard-grid"><Activity data={data} /><StatusSummary data={data} seeOrders={seeOrders} source={source} /></div>
    <section className="panel"><div className="panel-head"><div><h2>Recent orders</h2><p>Latest records by order date</p></div><button className="btn secondary small" onClick={() => seeOrders({ source })}>All orders <ArrowRight size={15} /></button></div>
      <OrderTable rows={data.recent} onOpen={openOrder} compact />
    </section>
  </>}</Results>;
}

export function Orders({ filters, setFilters, version, openOrder }) {
  const q = useDebounced(filters.q);
  const sourcesRes = useData('/sources', version);
  const response = useData('/orders?' + query({ ...filters, q }), version);
  const change = (key, value) => setFilters(prev => ({ ...prev, [key]: value, page: 1 }));
  const active = filters.q || filters.status || filters.source || filters.from || filters.to || filters.sort === 'oldest';
  return <section className="panel list-panel">
    <div className="panel-head"><div><h2>Order records</h2><p>Search customers, products, order IDs, tracking, or filter by data source.</p></div></div>
    <div className="filters">
      <SearchField value={filters.q} onChange={value => change('q', value)} placeholder="Search orders…" />
      <label className="filter-field"><span>From</span><input aria-label="From order date" type="date" value={filters.from} onChange={e => change('from', e.target.value)} /></label>
      <label className="filter-field"><span>To</span><input aria-label="To order date" type="date" value={filters.to} onChange={e => change('to', e.target.value)} /></label>
      <select aria-label="Filter by status" value={filters.status} onChange={e => change('status', e.target.value)}><option value="">All statuses</option>{statuses.map(status => <option key={status}>{status}</option>)}</select>
      <SourceSelect value={filters.source || ''} onChange={value => change('source', value)} sources={sourcesRes.data || []} />
      <select aria-label="Sort orders by date" value={filters.sort} onChange={e => change('sort', e.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select>
      {active && <button className="btn plain small" onClick={() => setFilters({ q: '', from: '', to: '', status: '', source: '', sort: 'newest', page: 1 })}>Clear</button>}
    </div>
    <Results response={response}>{data => <><OrderTable rows={data.rows} onOpen={openOrder} ascending={filters.sort === "oldest"} /><PageNav data={data} noun="orders" setPage={page => setFilters(prev => ({ ...prev, page }))} /></>}</Results>
  </section>;
}

export function Customers({ version, openCustomer, openEditor }) {
  const [search, setSearch] = useState('');
  const [source, setSource] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebounced(search);
  const sourcesRes = useData('/sources', version);
  const response = useData('/customers?' + query({ q, source, page }), version);
  return <section className="panel list-panel">
    <div className="panel-head"><div><h2>Customer directory</h2><p>Contact details, addresses, sources, and order history.</p></div><button className="btn secondary small" onClick={openEditor}><Plus size={15} /> Add customer</button></div>
    <div className="filters">
      <SearchField value={search} onChange={value => { setSearch(value); setPage(1); }} placeholder="Search name, email, phone…" />
      <SourceSelect value={source} onChange={value => { setSource(value); setPage(1); }} sources={sourcesRes.data || []} ariaLabel="Filter customers by data source" />
    </div>
    <Results response={response}>{data => <>
      {data.rows.length ? <>
        <div className="table-scroll desktop-table"><table className="data-table customers-table">
          <thead><tr><th>Customer</th><th>Phone</th><th>Email</th><th>Source</th><th className="numeric">Orders</th><th>Latest order</th><th><span className="sr-only">Details</span></th></tr></thead>
          <tbody>{data.rows.map(row => <tr key={row.id} onClick={() => openCustomer(row.id)}>
            <td><div className="table-person"><Avatar name={row.name} id={row.customer_id || row.id} /><span><button className="table-link" onClick={e => { e.stopPropagation(); openCustomer(row.id); }}>{row.name}</button><small>{customerLabel(row) || '—'}</small></span></div></td>
            <td>{row.phone || '—'}</td><td>{row.email || '—'}</td>
            <td>{row.data_source ? <SourceBadge value={row.data_source} /> : '—'}</td>
            <td className="numeric">{formatted(row.orders)}</td><td className="date-cell">{dateLabel(row.latest)}</td><td className="open-cell"><ArrowUpRight size={16} /></td>
          </tr>)}</tbody>
        </table></div>
        <div className="mobile-record-list" role="list">
          {data.rows.map(row => <button type="button" key={row.id} className="mobile-record-card" role="listitem" onClick={() => openCustomer(row.id)}>
            <Avatar name={row.name} id={row.id} />
            <div className="mobile-record-main">
              <div className="mobile-record-top">
                <strong className="mobile-record-title">{row.name}</strong>
                <span className="mobile-count-pill">{formatted(row.orders)} order{row.orders === 1 ? '' : 's'}</span>
              </div>
              <div className="mobile-record-sub">
                <span>{customerLabel(row) || 'No location'}</span>
                {row.latest && <><span>·</span><span>Last {dateLabel(row.latest)}</span></>}
                {row.data_source && <SourceBadge value={row.data_source} />}
              </div>
              <div className="mobile-record-contacts">
                {row.phone && <span><Phone size={12} /> {row.phone}</span>}
                {row.email && <span><Mail size={12} /> {row.email}</span>}
              </div>
            </div>
            <ChevronRight size={16} className="mobile-record-chevron" />
          </button>)}
        </div>
      </> : <Empty title="No matching customers" />}
      <PageNav data={data} noun="customers" setPage={setPage} />
    </>}</Results>
  </section>;
}

const primaryFieldKeys = new Set(['date', 'name', 'product', 'quantity', 'amount', 'payment_method', 'status', 'tracking']);

export function Imports({ version, onSaved, seeOrders }) {
  const [file, setFile] = useState(null);
  const [sourceName, setSourceName] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [mapping, setMapping] = useState({});
  const [showAllFields, setShowAllFields] = useState(false);
  const [key, setKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const importsRes = useData('/imports', version);
  const sourcesRes = useData('/sources', version);
  const sources = sourcesRes.data || [];
  const namedSources = useMemo(() => sources.filter(s => s.name !== ''), [sources]);

  async function handleFileSelect(selected) {
    setFile(selected || null);
    setResult(null);
    setPreview(null);
    setMapping({});
    if (!selected) return;
    setPreviewing(true);
    try {
      const data = await api('/imports/preview?' + query({ filename: selected.name }), {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: selected,
      });
      setPreview(data);
      setMapping(data.suggestedMapping || {});
      const missingRequired = !data.suggestedMapping?.date || !data.suggestedMapping?.name;
      if (missingRequired) setShowAllFields(false);
    } catch (error) {
      setResult({ error: true, text: error.message });
    } finally {
      setPreviewing(false);
    }
  }

  const canImport = Boolean(file && preview && mapping.date && mapping.name && !busy && !previewing);

  async function submit(event) {
    event.preventDefault();
    if (!canImport) return;
    setBusy(true);
    setResult(null);
    try {
      const data = await api('/imports?' + query({ filename: file.name, source: sourceName.trim() }), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-Import-Mapping': JSON.stringify(mapping),
        },
        body: file,
      });
      const srcLabel = data.source ? ` into "${data.source}"` : '';
      const msg = data.duplicate
        ? `This workbook is already imported${srcLabel} (${formatted(data.orders)} records).`
        : `Imported ${formatted(data.orders)} orders and ${formatted(data.customers)} new customers${srcLabel}.`;
      setResult({ text: msg });
      toast.success(data.duplicate ? 'Already imported' : 'Import complete', { description: msg });
      setFile(null);
      setPreview(null);
      setMapping({});
      setKey(value => value + 1);
      onSaved();
    } catch (error) {
      setResult({ error: true, text: error.message });
      toast.error(error.message);
    } finally {
      setBusy(false);
    }
  }

  const visibleFields = useMemo(() => {
    if (!preview?.fields) return [];
    if (showAllFields) return preview.fields;
    return preview.fields.filter(f => primaryFieldKeys.has(f.key) || mapping[f.key]);
  }, [preview, showAllFields, mapping]);

  return <div className="imports-grid">
    <section className="panel">
      <div className="panel-head">
        <div><h2>Import an Excel workbook</h2><p>Tag records with a data source and map any Excel column names.</p></div>
      </div>
      <form className="upload-form" onSubmit={submit}>
        <div className="import-source-box">
          <Field label="Data source name" optional wide>
            <Input list="source-suggestions" maxLength={60} placeholder="e.g. Shopify, Amazon, Wholesale, Clinic A…"
              value={sourceName} onChange={e => setSourceName(e.target.value)} disabled={busy} />
          </Field>
          <datalist id="source-suggestions">
            {namedSources.map(s => <option key={s.name} value={s.name} />)}
          </datalist>
          {namedSources.length > 0 && <div className="source-quick-picks">
            <span>Existing:</span>
            {namedSources.slice(0, 6).map(s => <button type="button" key={s.name}
              className={'pm-chip' + (sourceName.trim().toLowerCase() === s.name.toLowerCase() ? ' active' : '')}
              onClick={() => setSourceName(s.name)}>{s.name}</button>)}
          </div>}
        </div>

        <label className="upload-zone">
          <CloudUpload size={25} />
          <strong>{file ? file.name : 'Choose an Excel (.xlsx) file'}</strong>
          <span>{previewing ? 'Reading columns…' : preview ? `${preview.sheetName} · ${formatted(preview.rowCount)} rows · ${preview.headers.length} columns` : '.xlsx · Up to 10 MB · Any column names supported'}</span>
          <input key={key} type="file" aria-label="Choose an Excel file" accept=".xlsx" onChange={e => handleFileSelect(e.target.files[0] || null)} disabled={busy} />
        </label>

        <AnimatePresence initial={false}>
          {preview && <motion.div className="mapper-box" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }}>
            <div className="mapper-head">
              <div>
                <strong><Columns3 size={16} /> Map Excel columns</strong>
                <small>Auto-matched where recognized. Adjust any column dropdown to match your sheet.</small>
              </div>
              <button type="button" className="btn plain small" onClick={() => setShowAllFields(v => !v)}>
                {showAllFields ? <><ChevronUp size={14} /> Fewer fields</> : <><ChevronDown size={14} /> All {preview.fields.length} fields</>}
              </button>
            </div>

            {(!mapping.date || !mapping.name) && <div className="mapper-alert">
              Map both <strong>Order date</strong> and <strong>Customer name</strong> to enable import.
            </div>}

            <div className="mapper-grid">
              {visibleFields.map(field => <label key={field.key} className={'mapper-row' + (field.required && !mapping[field.key] ? ' missing' : '')}>
                <span>{field.label}{field.required && <em>*</em>}</span>
                <select value={mapping[field.key] || ''} onChange={e => setMapping(prev => ({ ...prev, [field.key]: e.target.value }))}>
                  <option value="">— Skip / Not in file —</option>
                  {preview.headers.map(h => <option key={h} value={h}>{h}</option>)}
                </select>
              </label>)}
            </div>

            {preview.sampleRows.length > 0 && mapping.date && mapping.name && <div className="mapper-preview">
              <small>Sample preview ({Math.min(3, preview.sampleRows.length)} of {formatted(preview.rowCount)} rows)</small>
              <div className="table-scroll">
                <table className="mini-preview-table">
                  <thead><tr><th>Date</th><th>Customer</th><th>Product</th><th>Qty</th><th>Amount</th></tr></thead>
                  <tbody>{preview.sampleRows.slice(0, 3).map((row, idx) => <tr key={idx}>
                    <td>{row[mapping.date] || '—'}</td>
                    <td>{row[mapping.name] || '—'}</td>
                    <td>{mapping.product ? (row[mapping.product] || '—') : '—'}</td>
                    <td>{mapping.quantity ? (row[mapping.quantity] || '—') : '—'}</td>
                    <td>{mapping.amount ? (row[mapping.amount] || '—') : '—'}</td>
                  </tr>)}</tbody>
                </table>
              </div>
            </div>}
          </motion.div>}
        </AnimatePresence>

        {result && <div role={result.error ? 'alert' : 'status'} className={result.error ? 'error-box' : 'success-box'}>{result.text}</div>}
        <button className="btn primary" disabled={!canImport}>
          <FileSpreadsheet size={17} />{busy ? 'Importing…' : previewing ? 'Analyzing file…' : 'Import workbook'}
        </button>
      </form>
    </section>

    <div className="imports-side">
      <section className="panel">
        <div className="panel-head">
          <div><h2>Data sources</h2><p>Manage, rename, filter, or delete separated datasets.</p></div>
          <span className="panel-icon"><FolderKanban size={18} /></span>
        </div>
        <Results response={sourcesRes}>{rows => rows.length ? <div className="source-mgr-list">
          {rows.map(src => <SourceRow key={src.name || '__none__'} src={src} onSaved={onSaved} seeOrders={seeOrders} />)}
        </div> : <Empty title="No data sources yet" detail="Import a workbook with a source name to separate your datasets." />}</Results>
      </section>

      <section className="panel">
        <div className="panel-head"><div><h2>Import history</h2><p>Workbooks processed by this workspace.</p></div></div>
        <Results response={importsRes}>{rows => rows.length ? <div className="import-list">
          {rows.map((row, i) => <div className="import-row" key={(row.id || row.filename) + '-' + i}>
            <i><FileSpreadsheet size={19} /></i>
            <div className="import-meta">
              <strong>{row.filename}</strong>
              <small>{dateLabel(row.imported_at.slice(0, 10))}{row.data_source ? <> · <SourceBadge value={row.data_source} /></> : null}</small>
            </div>
            <span>{formatted(row.row_count)} orders</span>
          </div>)}
        </div> : <Empty title="No imports yet" detail="Imported workbooks will appear here." />}</Results>
      </section>
    </div>
  </div>;
}

function SourceRow({ src, onSaved, seeOrders }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(src.name);
  const [busy, setBusy] = useState(false);
  const isDefault = src.name === '';
  const filterVal = isDefault ? '__none__' : src.name;
  const displayName = isDefault ? 'Default (No source)' : src.name;

  async function rename(e) {
    e.preventDefault();
    const next = name.trim();
    if (!next || next === src.name) { setEditing(false); setName(src.name); return; }
    setBusy(true);
    try {
      await write('/sources', { from: isDefault ? '__none__' : src.name, to: next }, 'PUT');
      toast.success(`Source renamed to "${next}"`);
      setEditing(false);
      onSaved();
    } catch (err) { toast.error(err.message); }
    finally { setBusy(false); }
  }

  async function remove() {
    setBusy(true);
    try {
      const res = await api('/sources?' + query({ name: filterVal }), { method: 'DELETE' });
      toast.success(`Deleted ${formatted(res.orders)} orders from ${displayName}`);
      onSaved();
    } catch (err) { toast.error(err.message); setBusy(false); }
  }

  return <div className="source-mgr-row">
    <span className="source-mgr-icon"><Database size={16} /></span>
    {editing ? <form className="pm-rename" onSubmit={rename}>
      <Input maxLength={60} autoFocus value={name} disabled={busy} placeholder="Source name"
        onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') { setEditing(false); setName(src.name); } }} />
      <button className="icon-btn bordered" aria-label="Save source name" disabled={busy || !name.trim()}><Check size={15} /></button>
      <button type="button" className="icon-btn" aria-label="Cancel rename" onClick={() => { setEditing(false); setName(src.name); }}><X size={15} /></button>
    </form> : <>
      <button type="button" className="source-mgr-info" onClick={() => seeOrders({ source: filterVal })} title="View orders in this source">
        <strong>{displayName}</strong>
        <small>{formatted(src.orders)} orders · {formatted(src.customers)} customers</small>
      </button>
      <div className="source-mgr-actions">
        <button type="button" className="icon-btn" title="Rename source" aria-label={'Rename ' + displayName} onClick={() => { setName(src.name); setEditing(true); }}><Pencil size={15} /></button>
        <AlertDialog.Root>
          <AlertDialog.Trigger asChild>
            <button type="button" className="icon-btn danger" title="Delete source records" aria-label={'Delete ' + displayName} disabled={busy}><Trash2 size={15} /></button>
          </AlertDialog.Trigger>
          <AlertDialog.Portal>
            <AlertDialog.Overlay className="dialog-overlay" />
            <AlertDialog.Content className="dialog-content">
              <span className="dialog-icon"><Trash2 size={20} /></span>
              <AlertDialog.Title>Delete “{displayName}”?</AlertDialog.Title>
              <AlertDialog.Description>
                This will permanently remove {formatted(src.orders)} order{src.orders === 1 ? '' : 's'} and {formatted(src.customers)} customer profile{src.customers === 1 ? '' : 's'} from this source. Other data sources are not affected.
              </AlertDialog.Description>
              <div className="dialog-actions">
                <AlertDialog.Cancel asChild><Button variant="outline">Cancel</Button></AlertDialog.Cancel>
                <AlertDialog.Action asChild><Button className="btn-danger" onClick={remove}>Delete source</Button></AlertDialog.Action>
              </div>
            </AlertDialog.Content>
          </AlertDialog.Portal>
        </AlertDialog.Root>
      </div>
    </>}
  </div>;
}
