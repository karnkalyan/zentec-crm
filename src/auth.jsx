import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { toast } from 'sonner';
import { ArrowRight, Boxes, Eye, EyeOff, Lock, Mail, Moon, ShieldCheck, Sun, User } from 'lucide-react';
import { Button, Input } from './components/ui';
import { setToken, write } from './shared';

export function AuthScreen({ theme, toggleTheme, onAuthenticated }) {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const isRegister = mode === 'register';

  function switchMode(next) {
    if (busy || next === mode) return;
    setMode(next);
    setError('');
    setConfirm('');
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (isRegister && password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const endpoint = isRegister ? '/auth/register' : '/auth/login';
      const payload = isRegister ? { name, email, password } : { email, password };
      const data = await write(endpoint, payload);
      setToken(data.token);
      toast.success(isRegister ? `Welcome to Zentech, ${data.user.name}!` : `Signed in as ${data.user.name}`);
      onAuthenticated(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="auth-shell">
    <div className="auth-topbar">
      <div className="auth-brand-inline">
        <span className="brand-mark"><Boxes size={21} strokeWidth={1.8} /></span>
        <div><strong>Zentech</strong><small>CRM WORKSPACE</small></div>
      </div>
      <Button type="button" variant="outline" className="theme-toggle" aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} onClick={toggleTheme}>
        {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
      </Button>
    </div>

    <motion.div className="auth-card panel" initial={{ opacity: 0, y: 14, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: .26, ease: [.22, 1, .36, 1] }}>
      <div className="auth-hero">
        <span className="auth-logo"><Boxes size={26} strokeWidth={1.8} /></span>
        <h1>{isRegister ? 'Create your account' : 'Welcome back'}</h1>
        <p>{isRegister ? 'Set up secure access to your Zentech CRM workspace.' : 'Sign in to manage orders, customers, and statements.'}</p>
      </div>

      <div className="auth-tabs" role="tablist" aria-label="Authentication mode">
        {[['login', 'Sign in'], ['register', 'Register']].map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={mode === key}
          className={'auth-tab' + (mode === key ? ' active' : '')} onClick={() => switchMode(key)}>
          {mode === key && <motion.span layoutId="auth-tab-pill" className="auth-tab-pill" transition={{ type: 'spring', stiffness: 460, damping: 36 }} />}
          <span>{label}</span>
        </button>)}
      </div>

      <form className="auth-form" onSubmit={submit} noValidate={false}>
        <AnimatePresence initial={false} mode="popLayout">
          {isRegister && <motion.label key="name-field" className="auth-field"
            initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: .18 }}>
            <span>Full name</span>
            <div className="auth-input-wrap">
              <User size={16} />
              <Input required maxLength={80} autoComplete="name" placeholder="Alex Morgan" value={name} onChange={e => setName(e.target.value)} />
            </div>
          </motion.label>}
        </AnimatePresence>

        <label className="auth-field">
          <span>Email address</span>
          <div className="auth-input-wrap">
            <Mail size={16} />
            <Input type="email" required maxLength={160} autoComplete="email" placeholder="you@company.com" value={email} onChange={e => setEmail(e.target.value)} />
          </div>
        </label>

        <label className="auth-field">
          <span>Password</span>
          <div className="auth-input-wrap">
            <Lock size={16} />
            <Input type={showPassword ? 'text' : 'password'} required minLength={6} maxLength={128}
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              placeholder={isRegister ? 'At least 6 characters' : 'Enter your password'}
              value={password} onChange={e => setPassword(e.target.value)} />
            <button type="button" className="auth-eye" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(v => !v)}>
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </label>

        <AnimatePresence initial={false} mode="popLayout">
          {isRegister && <motion.label key="confirm-field" className="auth-field"
            initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: .18 }}>
            <span>Confirm password</span>
            <div className="auth-input-wrap">
              <Lock size={16} />
              <Input type={showPassword ? 'text' : 'password'} required minLength={6} maxLength={128}
                autoComplete="new-password" placeholder="Re-enter your password"
                value={confirm} onChange={e => setConfirm(e.target.value)} />
            </div>
          </motion.label>}
        </AnimatePresence>

        {error && <motion.div className="error-box" role="alert" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}>{error}</motion.div>}

        <Button className="auth-submit full" disabled={busy}>
          {busy ? (isRegister ? 'Creating account…' : 'Signing in…') : (isRegister ? 'Create account' : 'Sign in')}
          {!busy && <ArrowRight size={17} />}
        </Button>
      </form>

      <div className="auth-foot">
        <ShieldCheck size={15} />
        <span>Protected with bcrypt password hashing &amp; JWT sessions</span>
      </div>
    </motion.div>
  </div>;
}
