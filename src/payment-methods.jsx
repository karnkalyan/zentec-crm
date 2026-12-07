import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import { toast } from 'sonner';
import { Banknote, Check, CreditCard, Landmark, Pencil, Plus, Smartphone, Sparkles, Trash2, WalletCards, X } from 'lucide-react';
import { Button, Input } from './components/ui';
import { api, Empty, formatted, Results, useData, write } from './shared';

const suggestions = ['Bank transfer', 'Cash', 'Cash App', 'Apple Pay', 'Google Pay', 'Wire transfer', 'Check', 'Crypto'];

function methodIcon(name) {
  const value = name.toLowerCase();
  if (/card|visa|master|amex/.test(value)) return CreditCard;
  if (/bank|wire|transfer|check|ach/.test(value)) return Landmark;
  if (/cash/.test(value) && !/app/.test(value)) return Banknote;
  if (/pay|venmo|zelle|app/.test(value)) return Smartphone;
  return WalletCards;
}

export function PaymentMethods({ version, refresh }) {
  const response = useData('/payment-methods', version);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const methods = response.data || [];
  const existing = useMemo(() => new Set(methods.map(method => method.name.toLowerCase())), [methods]);
  const ideas = suggestions.filter(item => !existing.has(item.toLowerCase())).slice(0, 6);
  const used = methods.filter(method => method.orders > 0).length;

  async function add(value = name) {
    const next = value.trim();
    if (busy || !next) return;
    setBusy(true);
    try {
      const method = await write('/payment-methods', { name: next });
      if (existing.has(method.name.toLowerCase())) toast.info(`${method.name} already exists`);
      else toast.success(`${method.name} added`, { description: 'It is now available in the order editor.' });
      setName('');
      refresh();
    } catch (error) { toast.error(error.message); }
    finally { setBusy(false); }
  }

  return <div className="pm-layout">
    <section className="panel pm-create">
      <div className="pm-create-head">
        <span className="pm-hero-icon"><WalletCards size={22} /></span>
        <div><h2>Add a payment method</h2><p>Saved methods appear in the payment option list when you create or edit an order.</p></div>
      </div>
      <form className="pm-form" onSubmit={event => { event.preventDefault(); add(); }}>
        <label className="pm-input"><span className="sr-only">Payment method name</span>
          <Input required maxLength={40} placeholder="e.g. Bank transfer" value={name} onChange={event => setName(event.target.value)} />
          <small>{name.length}/40</small>
        </label>
        <Button disabled={busy || !name.trim()}><Plus size={16} />{busy ? 'Adding…' : 'Add method'}</Button>
      </form>
      {ideas.length > 0 && <div className="pm-ideas"><span><Sparkles size={13} /> Quick add</span>
        {ideas.map(idea => <motion.button type="button" key={idea} className="pm-chip" disabled={busy}
          whileHover={{ y: -1 }} whileTap={{ scale: .96 }} onClick={() => add(idea)}><Plus size={12} />{idea}</motion.button>)}
      </div>}
    </section>

    <section className="panel pm-list-panel">
      <div className="panel-head"><div><h2>Saved methods</h2><p>{formatted(methods.length)} methods · {formatted(used)} in use on orders</p></div></div>
      <Results response={response}>{rows => rows.length ? <motion.ul className="pm-grid" layout>
        <AnimatePresence initial={false}>
          {rows.map((method, index) => <MethodCard key={method.id} method={method} index={index} refresh={refresh} />)}
        </AnimatePresence>
      </motion.ul> : <Empty title="No payment methods yet" detail="Add one above to start using it on orders." />}</Results>
    </section>
  </div>;
}

function MethodCard({ method, index, refresh }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(method.name);
  const [busy, setBusy] = useState(false);
  const input = useRef(null);
  const Icon = methodIcon(method.name);
  useEffect(() => { if (editing) input.current?.select(); }, [editing]);

  async function rename(event) {
    event.preventDefault();
    const next = value.trim();
    if (!next || next === method.name) { setEditing(false); setValue(method.name); return; }
    setBusy(true);
    try {
      const saved = await write('/payment-methods/' + method.id, { name: next }, 'PUT');
      toast.success(`Renamed to ${saved.name}`);
      setEditing(false);
      refresh();
    } catch (error) { toast.error(error.message); }
    finally { setBusy(false); }
  }
  async function remove() {
    setBusy(true);
    try {
      await api('/payment-methods/' + method.id, { method: 'DELETE' });
      toast.success(`${method.name} deleted`);
      refresh();
    } catch (error) { toast.error(error.message); setBusy(false); }
  }

  return <motion.li layout className="pm-card"
    initial={{ opacity: 0, y: 10, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
    exit={{ opacity: 0, scale: .95, transition: { duration: .15 } }}
    transition={{ duration: .22, delay: Math.min(index, 12) * .025 }}>
    <span className="pm-card-icon"><Icon size={19} /></span>
    {editing ? <form className="pm-rename" onSubmit={rename}>
      <Input ref={input} aria-label="Payment method name" maxLength={40} value={value} disabled={busy}
        onChange={event => setValue(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') { setEditing(false); setValue(method.name); } }} />
      <button className="icon-btn bordered" aria-label="Save name" disabled={busy || !value.trim()}><Check size={16} /></button>
      <button type="button" className="icon-btn" aria-label="Cancel rename" onClick={() => { setEditing(false); setValue(method.name); }}><X size={16} /></button>
    </form> : <div className="pm-card-body">
      <strong>{method.name}</strong>
      <small className={method.orders ? 'pm-used' : ''}>{method.orders ? `Used on ${formatted(method.orders)} order${method.orders === 1 ? '' : 's'}` : 'Not used yet'}</small>
    </div>}
    {!editing && <div className="pm-card-actions">
      <button type="button" className="icon-btn" aria-label={'Rename ' + method.name} title="Rename" onClick={() => setEditing(true)}><Pencil size={15} /></button>
      <AlertDialog.Root>
        <AlertDialog.Trigger asChild>
          <button type="button" className="icon-btn danger" aria-label={'Delete ' + method.name} disabled={busy || method.orders > 0}
            title={method.orders ? 'In use on orders — change those orders first' : 'Delete'}><Trash2 size={15} /></button>
        </AlertDialog.Trigger>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="dialog-overlay" />
          <AlertDialog.Content className="dialog-content">
            <span className="dialog-icon"><Trash2 size={20} /></span>
            <AlertDialog.Title>Delete “{method.name}”?</AlertDialog.Title>
            <AlertDialog.Description>This removes it from the payment option list. Orders are not affected because none use it.</AlertDialog.Description>
            <div className="dialog-actions">
              <AlertDialog.Cancel asChild><Button variant="outline">Cancel</Button></AlertDialog.Cancel>
              <AlertDialog.Action asChild><Button className="btn-danger" onClick={remove}>Delete method</Button></AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </div>}
  </motion.li>;
}
