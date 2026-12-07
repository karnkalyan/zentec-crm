import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Toaster, toast } from 'sonner';
import { Button } from './components/ui';
import { PaymentMethods } from './payment-methods';
import { AuthScreen } from './auth';
import { AccountSettings } from './account';
import { ArrowLeft, Boxes, ChevronRight, ClipboardList, FileUp, KeyRound, LayoutDashboard, LogOut, Moon, Plus, Search, Sun, Users, WalletCards, X } from 'lucide-react';
import { Overview, Orders, Customers, Imports } from './views';
import { CustomerEditor, CustomerPage, OrderEditor, OrderPage, PageShell, StatementPage } from './details';
import { api, Avatar, clearToken, getToken, write } from './shared';
import './styles.css';
import './glass.css';
import './record-pages.css';
import './mobile-app.css';

const pages = {
  overview: { label: 'Overview', shortLabel: 'Home', title: 'Dashboard', description: 'Track orders, customer records, and fulfillment activity.', icon: LayoutDashboard },
  orders: { label: 'Orders', shortLabel: 'Orders', title: 'Orders', description: 'Browse orders by date and manage products, quantities, and tracking.', icon: ClipboardList },
  customers: { label: 'Customers', shortLabel: 'Clients', title: 'Customers', description: 'Manage contact information and see every customer’s order history.', icon: Users },
  payments: { label: 'Payment methods', shortLabel: 'Payments', title: 'Payment methods', description: 'Add, rename, and remove the payment options used on orders.', icon: WalletCards },
  imports: { label: 'Excel imports', shortLabel: 'Imports', title: 'Excel imports', description: 'Bring existing order records into Zentech CRM.', icon: FileUp },
  account: { label: 'Account & security', shortLabel: 'Account', title: 'Account & security', description: 'Change your password, reset forgotten passwords, and manage team access.', icon: KeyRound },
};
const defaultFilters = { q: '', from: '', to: '', status: '', source: '', sort: 'newest', page: 1 };

/** Routes: #orders, #orders/new, #orders/12, #orders/12/edit, #customers/4, #customers/4/edit,
 *  #customers/4/statement, #customers/4/new-order, #customers/new */
function readRoute() {
  const [key = '', id = null, action = null] = location.hash.slice(1).split('/');
  const page = Object.hasOwn(pages, key) ? key : 'overview';
  return { page, id: page === 'orders' || page === 'customers' ? id : null, action, path: location.hash.slice(1) || 'overview' };
}

function AccountMenu({ user, onOpenAccount, onLogout }) {
  return <DropdownMenu.Root>
    <DropdownMenu.Trigger asChild>
      <button type="button" className="mobile-avatar-btn" aria-label="Account menu">
        <Avatar name={user.name} id={user.id} />
      </button>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content className="account-menu" align="end" sideOffset={8}>
        <div className="account-menu-head">
          <Avatar name={user.name} id={user.id} />
          <div>
            <strong>{user.name}</strong>
            <small>{user.email}</small>
            <span className="role-badge">{user.role}</span>
          </div>
        </div>
        <DropdownMenu.Separator className="account-menu-sep" />
        <DropdownMenu.Item className="account-menu-item" onSelect={onOpenAccount}>
          <KeyRound size={15} /> {user.role === 'admin' ? 'Password & users' : 'Change password'}
        </DropdownMenu.Item>
        <DropdownMenu.Item className="account-menu-item danger" onSelect={onLogout}>
          <LogOut size={15} /> Sign out
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>;
}

function App() {
  const [route, setRoute] = useState(readRoute);
  const [theme, setTheme] = useState(() => {
    const stored = localStorage.getItem('zentech-theme');
    return stored === 'light' || stored === 'dark' ? stored : 'light';
  });
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(() => !getToken());
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(defaultFilters);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { page, id, action } = route;

  const toggleTheme = () => setTheme(value => value === 'dark' ? 'light' : 'dark');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('zentech-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (!getToken()) { setAuthReady(true); return; }
    api('/auth/me')
      .then(data => setUser(data.user))
      .catch(() => { clearToken(); setUser(null); })
      .finally(() => setAuthReady(true));
  }, []);

  useEffect(() => {
    const onUnauthorized = () => {
      setUser(null);
      setAuthReady(true);
    };
    window.addEventListener('zentech:unauthorized', onUnauthorized);
    return () => window.removeEventListener('zentech:unauthorized', onUnauthorized);
  }, []);

  useEffect(() => {
    const onHash = () => { setRoute(readRoute()); setError(''); setMobileSearchOpen(false); window.scrollTo({ top: 0 }); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = path => { if (location.hash.slice(1) !== path) location.hash = path; else window.scrollTo({ top: 0 }); };
  const seeOrders = next => { setFilters({ ...defaultFilters, ...next }); go('orders'); };
  const refresh = () => setVersion(value => value + 1);

  function logout() {
    clearToken();
    setUser(null);
    setMobileSearchOpen(false);
    toast.success('Signed out');
  }

  async function save(kind, recordId, body) {
    setError('');
    setBusy(true);
    try {
      const record = await write('/' + kind + (recordId ? '/' + recordId : ''), body, recordId ? 'PUT' : 'POST');
      refresh();
      toast.success(kind === 'orders' ? `Order ${record.code} saved` : `${record.name} saved`);
      go(kind + '/' + record.id);
    } catch (err) { setError(err.message); toast.error(err.message); }
    finally { setBusy(false); }
  }

  if (!authReady) {
    return <div className="auth-splash">
      <span className="auth-logo"><Boxes size={28} strokeWidth={1.8} /></span>
      <span className="spinner" />
      <Toaster theme={theme} position="bottom-right" richColors closeButton />
    </div>;
  }

  if (!user) {
    return <>
      <AuthScreen theme={theme} toggleTheme={toggleTheme} onAuthenticated={authenticatedUser => { setUser(authenticatedUser); setVersion(v => v + 1); }} />
      <Toaster theme={theme} position="bottom-right" richColors closeButton />
    </>;
  }

  const view = pages[page];
  let content = null;
  let mobileHeaderTitle = view.title;
  let mobileBackTarget = null;

  if (page === 'orders' && id) {
    if (id === 'new') {
      mobileHeaderTitle = 'New order';
      mobileBackTarget = 'orders';
      content = <PageShell eyebrow="Orders" title="New order" back={() => go('orders')}>
        <OrderEditor save={body => save('orders', null, body)} cancel={() => go('orders')} busy={busy} error={error} />
      </PageShell>;
    } else if (action === 'edit') {
      mobileHeaderTitle = 'Edit ZT-' + String(id).padStart(5, '0');
      mobileBackTarget = 'orders/' + id;
      content = <PageShell eyebrow="Edit order" title={'Order ZT-' + String(id).padStart(5, '0')} back={() => go('orders/' + id)}>
        <OrderEditor key={id} id={id} save={body => save('orders', id, body)} cancel={() => go('orders/' + id)} busy={busy} error={error} />
      </PageShell>;
    } else {
      mobileHeaderTitle = 'Order ZT-' + String(id).padStart(5, '0');
      mobileBackTarget = 'orders';
      content = <OrderPage id={id} version={version} go={go} back={() => go('orders')} />;
    }
  } else if (page === 'customers' && id) {
    if (id === 'new') {
      mobileHeaderTitle = 'New customer';
      mobileBackTarget = 'customers';
      content = <PageShell eyebrow="Customers" title="New customer" back={() => go('customers')}>
        <CustomerEditor save={body => save('customers', null, body)} cancel={() => go('customers')} busy={busy} error={error} />
      </PageShell>;
    } else if (action === 'edit') {
      mobileHeaderTitle = 'Edit customer';
      mobileBackTarget = 'customers/' + id;
      content = <PageShell eyebrow="Edit customer" title="Customer details" back={() => go('customers/' + id)}>
        <CustomerEditor key={id} id={id} save={body => save('customers', id, body)} cancel={() => go('customers/' + id)} busy={busy} error={error} />
      </PageShell>;
    } else if (action === 'new-order') {
      mobileHeaderTitle = 'New order';
      mobileBackTarget = 'customers/' + id;
      content = <PageShell eyebrow="New order" title="Create order for customer" back={() => go('customers/' + id)}>
        <OrderEditor key={'c' + id} customerId={id} save={body => save('orders', null, body)} cancel={() => go('customers/' + id)} busy={busy} error={error} />
      </PageShell>;
    } else if (action === 'statement') {
      mobileHeaderTitle = 'Statement';
      mobileBackTarget = 'customers/' + id;
      content = <StatementPage id={id} version={version} back={() => go('customers/' + id)} />;
    } else {
      mobileHeaderTitle = 'Customer';
      mobileBackTarget = 'customers';
      content = <CustomerPage id={id} version={version} go={go} back={() => go('customers')} />;
    }
  }

  const fabAction = !id && (page === 'customers'
    ? { label: 'New customer', onClick: () => go('customers/new') }
    : (page === 'overview' || page === 'orders')
      ? { label: 'New order', onClick: () => go('orders/new') }
      : null);

  return <div className="app-shell">
    {/* Desktop Sidebar (hidden on mobile; mobile uses native bottom tab bar) */}
    <aside id="workspace-navigation" className="sidebar">
      <button className="brand" aria-label="Zentech CRM dashboard" onClick={() => go('overview')}><span className="brand-mark"><Boxes size={23} strokeWidth={1.8} /></span><span>Zentech<small>CRM WORKSPACE</small></span></button>
      <nav aria-label="Workspace navigation">
        <div className="nav-group">Workspace</div>
        {Object.entries(pages).map(([key, { icon: Icon, label }]) => <a key={key} href={'#' + key} aria-current={page === key ? 'page' : undefined} className={'nav-link' + (page === key ? ' active' : '')}>
          {page === key && <motion.span layoutId="nav-active" className="nav-active-bg" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
          <Icon size={19} /><span>{label}</span>{page === key && <ChevronRight size={15} className="nav-arrow" />}</a>)}
      </nav>
      <div className="sidebar-bottom">
        <button type="button" className="sidebar-user-btn" onClick={() => go('account')} title="Account & security">
          <Avatar name={user.name} id={user.id} />
          <span className="sidebar-user"><strong>{user.name}</strong><small>{user.email}</small></span>
        </button>
        <button type="button" className="sidebar-logout" aria-label="Sign out" title="Sign out" onClick={logout}><LogOut size={16} /></button>
      </div>
    </aside>

    <div className="workspace">
      {/* Desktop Header */}
      <header className="topbar desktop-topbar">
        <div className="breadcrumbs"><span>Workspace</span><ChevronRight size={14} />
          {id ? <><a href={'#' + page}>{view.label}</a><ChevronRight size={14} /><strong>{id === 'new' ? 'New' : action === 'statement' ? 'Statement' : action === 'edit' ? 'Edit' : action === 'new-order' ? 'New order' : 'Details'}</strong></> : <strong>{view.label}</strong>}
        </div>
        <form className="global-search" role="search" onSubmit={e => { e.preventDefault(); if (search.trim()) { seeOrders({ q: search.trim() }); setSearch(''); } }}>
          <Search size={17} /><input aria-label="Search all orders" placeholder="Search orders…" value={search} onChange={e => setSearch(e.target.value)} /><button type="submit" aria-label="Submit order search"><ChevronRight size={15} /></button>
        </form>
        <Button type="button" variant="outline" className="theme-toggle" aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} onClick={toggleTheme}>
          <AnimatePresence mode="wait" initial={false}><motion.span key={theme} initial={{ rotate: -90, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: 90, opacity: 0 }} transition={{ duration: .18 }} style={{ display: 'grid' }}>
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}</motion.span></AnimatePresence>
        </Button>
      </header>

      {/* Dedicated Mobile App Header (no hamburger menu) */}
      <header className="mobile-header no-print">
        <div className="mobile-header-row">
          <div className="mobile-header-left">
            {mobileBackTarget ? (
              <motion.button type="button" className="mobile-icon-btn" aria-label="Go back" whileTap={{ scale: .92 }} onClick={() => go(mobileBackTarget)}>
                <ArrowLeft size={20} />
              </motion.button>
            ) : (
              <button type="button" className="mobile-brand-mark" aria-label="Zentech Home" onClick={() => go('overview')}>
                <Boxes size={18} strokeWidth={2} />
              </button>
            )}
            <div className="mobile-header-titles">
              <span className="mobile-header-title">{mobileHeaderTitle}</span>
              {!mobileBackTarget && <span className="mobile-header-sub">Zentech CRM</span>}
            </div>
          </div>
          <div className="mobile-header-right">
            <motion.button type="button" className={'mobile-icon-btn' + (mobileSearchOpen ? ' active' : '')} aria-label="Search orders" whileTap={{ scale: .92 }} onClick={() => setMobileSearchOpen(v => !v)}>
              {mobileSearchOpen ? <X size={19} /> : <Search size={19} />}
            </motion.button>
            <motion.button type="button" className="mobile-icon-btn" aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} whileTap={{ scale: .92 }} onClick={toggleTheme}>
              {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
            </motion.button>
            <AccountMenu user={user} onOpenAccount={() => go('account')} onLogout={logout} />
          </div>
        </div>
        <AnimatePresence initial={false}>
          {mobileSearchOpen && <motion.form className="mobile-search-bar" role="search"
            initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: .18 }}
            onSubmit={e => { e.preventDefault(); if (search.trim()) { seeOrders({ q: search.trim() }); setSearch(''); setMobileSearchOpen(false); } }}>
            <div className="mobile-search-inner">
              <Search size={16} />
              <input type="search" autoFocus aria-label="Search all orders" placeholder="Search orders, customers, tracking…" value={search} onChange={e => setSearch(e.target.value)} />
              {search && <button type="button" className="mobile-search-clear" aria-label="Clear" onClick={() => setSearch('')}><X size={14} /></button>}
              <button type="submit" className="mobile-search-go">Go</button>
            </div>
          </motion.form>}
        </AnimatePresence>
      </header>

      <main className="main">
        <AnimatePresence mode="wait">
          <motion.div key={route.path} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: .18, ease: 'easeOut' }}>
            {content || <>
              <div className="page-heading"><div><h1>{view.title}</h1><p>{view.description}</p></div>
                {page === 'customers' ? <Button onClick={() => go('customers/new')}><Plus size={19} /> New customer</Button> :
                  (page === 'overview' || page === 'orders') && <Button onClick={() => go('orders/new')}><Plus size={19} /> New order</Button>}</div>
              {page === 'overview' && <Overview version={version} openOrder={orderId => go('orders/' + orderId)} seeOrders={seeOrders} />}
              {page === 'orders' && <Orders version={version} filters={filters} setFilters={setFilters} openOrder={orderId => go('orders/' + orderId)} />}
              {page === 'customers' && <Customers version={version} openCustomer={customerId => go('customers/' + customerId)} openEditor={() => go('customers/new')} />}
              {page === 'payments' && <PaymentMethods version={version} refresh={refresh} />}
              {page === 'imports' && <Imports version={version} onSaved={refresh} seeOrders={seeOrders} />}
              {page === 'account' && <AccountSettings user={user} version={version} refresh={refresh} />}
            </>}
          </motion.div>
        </AnimatePresence>
      </main>
    </div>

    {/* Mobile Floating Action Button for primary creation action */}
    <AnimatePresence>
      {fabAction && <motion.button type="button" key={fabAction.label} className="mobile-fab no-print"
        aria-label={fabAction.label} onClick={fabAction.onClick}
        initial={{ scale: .7, opacity: 0, y: 16 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ scale: .7, opacity: 0, y: 16 }}
        whileTap={{ scale: .92 }} transition={{ type: 'spring', stiffness: 440, damping: 28 }}>
        <Plus size={22} strokeWidth={2.4} />
        <span>{fabAction.label}</span>
      </motion.button>}
    </AnimatePresence>

    {/* Native Mobile App Bottom Navigation Bar */}
    <nav className="mobile-footer-nav no-print" aria-label="Primary mobile navigation">
      {Object.entries(pages).filter(([key]) => key !== 'account').map(([key, { icon: Icon, shortLabel }]) => {
        const active = page === key;
        return <motion.a key={key} href={'#' + key} aria-current={active ? 'page' : undefined}
          className={'mobile-tab' + (active ? ' active' : '')} whileTap={{ scale: .9 }}>
          <span className="mobile-tab-icon">
            {active && <motion.span layoutId="mobile-tab-pill" className="mobile-tab-pill" transition={{ type: 'spring', stiffness: 460, damping: 34 }} />}
            <Icon size={20} strokeWidth={active ? 2.2 : 1.8} />
          </span>
          <span className="mobile-tab-label">{shortLabel}</span>
        </motion.a>;
      })}
    </nav>

    <Toaster theme={theme} position="bottom-right" richColors closeButton />
  </div>;
}

createRoot(document.getElementById('root')).render(<MotionConfig reducedMotion="user"><App /></MotionConfig>);
