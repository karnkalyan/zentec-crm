import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpRight, ChevronLeft, ChevronRight, Inbox, Search, X } from 'lucide-react';

export const statuses = ['Unspecified', 'Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];
export const formatted = value => Number(value).toLocaleString('en-US');
export const displayMoney = (cents, currency = 'USD') => cents == null ? '—' : new Intl.NumberFormat('en-US', {
  style: 'currency', currency, currencyDisplay: 'code',
}).format(cents / 100);
export const dateLabel = value => value ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(value + 'T00:00:00Z')) : '—';
export const monthLabel = value => new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' }).format(new Date(value + '-01T00:00:00Z'));
export const customerLabel = c => [c.city, c.state].filter(Boolean).join(', ');
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const query = fields => new URLSearchParams(Object.entries(fields).filter(([, value]) => value !== '' && value != null)).toString();

const TOKEN_KEY = 'zentech-token';
export const getToken = () => localStorage.getItem(TOKEN_KEY) || '';
export const setToken = token => localStorage.setItem(TOKEN_KEY, token);
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

export async function api(url, options = {}) {
  const token = getToken();
  const headers = { ...options.headers };
  if (token && !headers.Authorization) headers.Authorization = 'Bearer ' + token;
  const res = await fetch('/api' + url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.startsWith('/auth/login') && !url.startsWith('/auth/register')) {
    clearToken();
    window.dispatchEvent(new Event('zentech:unauthorized'));
  }
  if (!res.ok) throw new Error(data.error || 'Request failed.');
  return data;
}

export function write(url, body, method = 'POST') {
  return api(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

export function useData(url, version) {
  const [result, setResult] = useState({ data: null, error: '', loading: Boolean(url) });
  useEffect(() => {
    if (!url) {
      setResult({ data: null, error: '', loading: false });
      return;
    }
    const controller = new AbortController();
    setResult({ data: null, error: '', loading: true });
    api(url, { signal: controller.signal })
      .then(data => setResult({ data, error: '', loading: false }))
      .catch(error => {
        if (error.name !== 'AbortError') setResult({ data: null, error: error.message, loading: false });
      });
    return () => controller.abort();
  }, [url, version]);
  return result;
}

export function useDebounced(value) {
  const [current, setCurrent] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setCurrent(value), 180);
    return () => clearTimeout(timer);
  }, [value]);
  return current;
}

export function SearchField({ value, onChange, placeholder = 'Search…', className = '' }) {
  return <div className={'search-field ' + className}>
    <Search size={17} />
    <input type="search" aria-label={placeholder} placeholder={placeholder} value={value} onChange={e => onChange(e.target.value)} />
    {value && <button type="button" className="icon-btn clear-search" aria-label="Clear search" onClick={() => onChange('')}><X size={15} /></button>}
  </div>;
}

export function Avatar({ name, id = 0 }) {
  const initials = name?.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase() || '—';
  return <span aria-hidden="true" className={'avatar avatar-' + (Number(id) % 5)}>{initials}</span>;
}

export function Status({ value }) {
  return <span className={'status status-' + value.toLowerCase()}><span />{value}</span>;
}

export function SourceBadge({ value }) {
  if (!value) return null;
  return <span className="source-badge" title={`Data source: ${value}`}>{value}</span>;
}

export function SourceSelect({ value, onChange, sources = [], ariaLabel = 'Filter by data source' }) {
  return <select aria-label={ariaLabel} className="source-select" value={value} onChange={e => onChange(e.target.value)}>
    <option value="">All sources</option>
    {sources.map(src => {
      const val = src.name === '' ? '__none__' : src.name;
      const label = src.name === '' ? 'No source (Default)' : src.name;
      return <option key={val} value={val}>{label} ({formatted(src.orders)})</option>;
    })}
  </select>;
}

export function Empty({ title = 'No records found', detail = 'Try a different search or change the filters.', loading = false }) {
  return <div className="empty">{loading ? <span className="spinner" /> : <span className="empty-icon"><Inbox size={23} /></span>}
    <strong>{loading ? 'Loading records…' : title}</strong>{!loading && detail && <p>{detail}</p>}
  </div>;
}

export function Results({ response, children }) {
  if (response.loading) return <Empty loading />;
  if (response.error) return <Empty title="Couldn’t load records" detail={response.error} />;
  if (!response.data) return null;
  return children(response.data);
}

export function PageNav({ data, noun, setPage }) {
  const { total, page, limit } = data;
  const count = Math.max(1, Math.ceil(total / limit));
  return <div className="pagination">
    <span>{total ? `${formatted((page - 1) * limit + 1)}–${formatted(Math.min(page * limit, total))} of ${formatted(total)} ${noun}` : `0 ${noun}`}</span>
    <div><button className="icon-btn bordered" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft size={17} /></button>
    <span>Page {page} of {count}</span>
    <button className="icon-btn bordered" aria-label="Next page" disabled={page >= count} onClick={() => setPage(page + 1)}><ChevronRight size={17} /></button></div>
  </div>;
}

export function OrderTable({ rows, onOpen, compact = false, ascending = false }) {
  if (!rows.length) return <Empty title={compact ? 'No orders yet' : 'No matching orders'} detail={compact ? 'Imported and newly created orders will appear here.' : undefined} />;
  return <>
    <div className="table-scroll desktop-table"><table className="data-table orders-table">
      <thead><tr><th>Order ID</th><th>Customer</th><th aria-sort={ascending ? 'ascending' : 'descending'}>Order date {ascending ? <ArrowUp size={12} /> : <ArrowDown size={12} />}</th>{!compact && <><th>Products</th><th className="numeric">Qty</th><th className="numeric">Total amount</th><th>Payment option</th></>}<th>Status</th><th><span className="sr-only">Details</span></th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id} onClick={() => onOpen(row.id)}>
        <td><button className="table-link order-code" onClick={e => { e.stopPropagation(); onOpen(row.id); }}>{row.code}</button>{row.data_source && <div className="cell-source"><SourceBadge value={row.data_source} /></div>}</td>
        <td><div className="table-person"><Avatar name={row.name} id={row.customer_id} /><span><strong>{row.name}</strong><small>{customerLabel(row) || '—'}</small></span></div></td>
        <td className="date-cell">{dateLabel(row.order_date)}</td>
        {!compact && <><td className="product-cell" title={row.products || ''}>{row.products || '—'}</td><td className="numeric">{row.quantity ?? '—'}</td><td className="numeric amount-cell">{displayMoney(row.amount_cents, row.currency)}</td><td>{row.payment_method || '—'}</td></>}
        <td><Status value={row.status} /></td><td className="open-cell"><ArrowUpRight size={16} /></td>
      </tr>)}</tbody>
    </table></div>
    <div className="mobile-record-list" role="list">
      {rows.map(row => <button type="button" key={row.id} className="mobile-record-card" role="listitem" onClick={() => onOpen(row.id)}>
        <Avatar name={row.name} id={row.customer_id} />
        <div className="mobile-record-main">
          <div className="mobile-record-top">
            <strong className="mobile-record-title">{row.name}</strong>
            <span className="mobile-record-amount">{row.amount_cents != null ? displayMoney(row.amount_cents, row.currency) : row.code}</span>
          </div>
          <div className="mobile-record-sub">
            <span className="order-code">{row.code}</span>
            <span>·</span>
            <span>{dateLabel(row.order_date)}</span>
            {row.payment_method && <><span>·</span><span>{row.payment_method}</span></>}
          </div>
          {row.products && <p className="mobile-record-products">{row.products}{row.quantity != null ? ` (${formatted(row.quantity)})` : ''}</p>}
          <div className="mobile-record-bottom">
            <div className="mobile-record-badges">
              <Status value={row.status} />
              <SourceBadge value={row.data_source} />
            </div>
            <ChevronRight size={16} className="mobile-record-chevron" />
          </div>
        </div>
      </button>)}
    </div>
  </>;
}

export function Field({ label, optional, wide, children }) {
  return <label className={'field' + (wide ? ' wide' : '')}><span>{label}{optional && <small>Optional</small>}</span>{children}</label>;
}
