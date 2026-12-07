import { useState } from 'react';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { ArrowRight, Boxes, Eye, EyeOff, Lock, Mail, Moon, ShieldCheck, Sun } from 'lucide-react';
import { Button, Input } from './components/ui';
import { setToken, write } from './shared';

export function AuthScreen({ theme, toggleTheme, onAuthenticated }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const data = await write('/auth/login', { email, password });
      setToken(data.token);
      toast.success(`Signed in as ${data.user.name}`);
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
        <h1>Sign in to Zentech</h1>
        <p>Authorized workspace access for orders, customers, and statements.</p>
      </div>

      <form className="auth-form" onSubmit={submit}>
        <label className="auth-field">
          <span>Email address</span>
          <div className="auth-input-wrap">
            <Mail size={16} />
            <Input type="email" required maxLength={160} autoComplete="email" autoFocus placeholder="you@company.com" value={email} onChange={e => setEmail(e.target.value)} />
          </div>
        </label>

        <label className="auth-field">
          <span>Password</span>
          <div className="auth-input-wrap">
            <Lock size={16} />
            <Input type={showPassword ? 'text' : 'password'} required minLength={1} maxLength={128}
              autoComplete="current-password" placeholder="Enter your password"
              value={password} onChange={e => setPassword(e.target.value)} />
            <button type="button" className="auth-eye" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(v => !v)}>
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </label>

        {error && <motion.div className="error-box" role="alert" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}>{error}</motion.div>}

        <Button className="auth-submit full" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
          {!busy && <ArrowRight size={17} />}
        </Button>
      </form>

      <div className="auth-foot">
        <ShieldCheck size={15} />
        <span>Private CRM · Password reset &amp; user management inside Admin</span>
      </div>
    </motion.div>
  </div>;
}
