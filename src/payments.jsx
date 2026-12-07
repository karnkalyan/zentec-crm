import { useState } from 'react';
import { motion } from 'framer-motion';
import { CreditCard, Plus, ReceiptText, WalletCards } from 'lucide-react';
import { Card, CardContent, CardHeader, Button, Input } from './components/ui';
import { displayMoney, Field, useData, write } from './shared';

const currencies = ['USD', 'NPR', 'EUR', 'GBP', 'CAD', 'AUD'];
const cardBrands = ['Visa', 'Mastercard', 'American Express', 'Discover', 'UnionPay', 'JCB', 'Other'];

export function FormCard({ title, description, icon: Icon, children }) {
  return <Card className="form-card"><CardHeader>
    <span className="glass-section-icon"><Icon size={17} /></span><div><h3>{title}</h3>{description && <p>{description}</p>}</div>
  </CardHeader><CardContent>{children}</CardContent></Card>;
}

export function CardReference({ customer, change }) {
  const hasCard = customer.card_brand || customer.card_last4;
  return <FormCard title="Card reference" description={change ? 'Card brand and last four digits only.' : undefined} icon={CreditCard}>
    {change ? <div className="form-grid">
      <Field label="Card brand" optional><select aria-label="Card brand" value={customer.card_brand || ''} onChange={e => change('card_brand', e.target.value)}>
        <option value="">Select a brand</option>{cardBrands.map(brand => <option key={brand}>{brand}</option>)}
      </select></Field>
      <Field label="Last four digits" optional><Input value={customer.card_last4 || ''} onChange={e => { if (/^\d{0,4}$/.test(e.target.value)) change('card_last4', e.target.value); }}
        inputMode="numeric" autoComplete="off" pattern="[0-9]{4}" placeholder="0000" /></Field>
    </div> : hasCard ? <div className="card-reference"><CreditCard size={21} /><div><strong>{customer.card_brand || 'Card'}</strong>
      <span>{customer.card_last4 ? '•••• ' + customer.card_last4 : 'Last four digits unavailable'}</span></div></div> : <p className="muted-copy">No card reference saved.</p>}
  </FormCard>;
}

export function PaymentSummary({ order }) {
  return <FormCard title="Payment" icon={ReceiptText}>
    <div className="payment-summary"><div><small>Order total</small><strong>{displayMoney(order.amount_cents, order.currency)}</strong></div>
      <div><small>Payment option</small><strong>{order.payment_method || '—'}</strong></div></div>
  </FormCard>;
}

export function PaymentFields({ form, change, disabled, onPending }) {
  const [version, setVersion] = useState(0);
  const [created, setCreated] = useState(null);
  const methods = useData('/payment-methods', version);
  const [adding, setAdding] = useState(false);
  const [method, setMethod] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const list = methods.data || [];
  const needsFallback = form.payment_method_id && !list.some(method => String(method.id) === String(form.payment_method_id));
  async function addMethod() {
    if (!method.trim() || pending) return;
    setError('');
    setPending(true);
    onPending(true);
    try {
      const added = await write('/payment-methods', { name: method });
      setCreated(added);
      change('payment_method_id', String(added.id));
      setMethod('');
      setAdding(false);
      setVersion(value => value + 1);
    } catch (error) { setError(error.message); }
    finally { setPending(false); onPending(false); }
  }
  return <FormCard title="Payment details" icon={WalletCards}>
    <div className="form-grid payment-fields">
      <Field label="Total amount" optional><Input inputMode="decimal" aria-label="Total amount" placeholder="0.00"
        pattern="[0-9]{1,9}([.][0-9]{1,2})?" value={form.total_amount} onChange={e => change('total_amount', e.target.value)} /></Field>
      <Field label="Currency"><select aria-label="Currency" value={form.currency} onChange={e => change('currency', e.target.value)}>
        {currencies.map(currency => <option key={currency}>{currency}</option>)}</select></Field>
      <Field label="Payment option" optional wide><select aria-label="Payment option" value={form.payment_method_id} onChange={e => change('payment_method_id', e.target.value)}>
        <option value="">Choose an option</option>{list.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        {needsFallback && <option value={form.payment_method_id}>{created?.name || form.payment_method || 'Saved payment option'}</option>}
      </select></Field>
    </div>
    {methods.error && <p className="field-error" role="alert">{methods.error}</p>}
    {adding ? <motion.div className="payment-add" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}>
      <label><span className="sr-only">New payment option</span><Input value={method} placeholder="e.g. Bank transfer" maxLength={40} autoFocus onChange={e => setMethod(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addMethod(); } }} /></label>
      <Button type="button" size="sm" disabled={pending || disabled || !method.trim()} onClick={addMethod}>{pending ? 'Adding…' : 'Add option'}</Button>
      <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => { setAdding(false); setError(''); }}>Cancel</Button>
    </motion.div> : <Button type="button" variant="ghost" size="sm" className="add-payment" disabled={disabled}
      onClick={() => setAdding(true)}><Plus size={15} /> Add payment option</Button>}
    {error && <p className="field-error" role="alert">{error}</p>}
  </FormCard>;
}
