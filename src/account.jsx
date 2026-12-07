import { useState } from 'react';
import { motion } from 'framer-motion';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import { toast } from 'sonner';
import { Check, Eye, EyeOff, KeyRound, Plus, Shield, Trash2, UserPlus, Users, X } from 'lucide-react';
import { Button, Input } from './components/ui';
import { FormCard } from './payments';
import { api, Avatar, Field, Results, useData, write } from './shared';

export function AccountSettings({ user, version, refresh }) {
  const isAdmin = user?.role === 'admin';
  return <div className="account-layout">
    <ChangePasswordCard />
    {isAdmin && <TeamUsersCard currentUser={user} version={version} refresh={refresh} />}
  </div>;
}

function ChangePasswordCard() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await write('/auth/password', { currentPassword, newPassword }, 'PUT');
      toast.success('Password updated');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  return <FormCard title="Change your password" description="Update your sign-in password at any time." icon={KeyRound}>
    <form className="account-pw-form" onSubmit={submit}>
      <div className="form-grid">
        <Field label="Current password" wide>
          <Input type={show ? 'text' : 'password'} required autoComplete="current-password"
            value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} disabled={busy} />
        </Field>
        <Field label="New password">
          <Input type={show ? 'text' : 'password'} required minLength={6} maxLength={128} autoComplete="new-password"
            placeholder="At least 6 characters" value={newPassword} onChange={e => setNewPassword(e.target.value)} disabled={busy} />
        </Field>
        <Field label="Confirm new password">
          <Input type={show ? 'text' : 'password'} required minLength={6} maxLength={128} autoComplete="new-password"
            placeholder="Re-enter new password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} disabled={busy} />
        </Field>
      </div>
      <div className="account-pw-actions">
        <button type="button" className="btn plain small" onClick={() => setShow(v => !v)}>
          {show ? <><EyeOff size={15} /> Hide passwords</> : <><Eye size={15} /> Show passwords</>}
        </button>
        <Button disabled={busy}>{busy ? 'Updating…' : 'Update password'}</Button>
      </div>
      {error && <div className="error-box" role="alert">{error}</div>}
    </form>
  </FormCard>;
}

function TeamUsersCard({ currentUser, version, refresh }) {
  const response = useData('/users', version);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('member');
  const [busy, setBusy] = useState(false);

  async function createUser(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const created = await write('/users', { name, email, password, role });
      toast.success(`Created account for ${created.name}`);
      setName('');
      setEmail('');
      setPassword('');
      setRole('member');
      refresh();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  return <FormCard title="Admin user & password management" description="Create accounts and reset forgotten passwords (public registration is disabled)." icon={Users}>
    <form className="account-add-user" onSubmit={createUser}>
      <div className="form-grid">
        <Field label="Full name"><Input required maxLength={80} placeholder="Team member" value={name} onChange={e => setName(e.target.value)} disabled={busy} /></Field>
        <Field label="Email"><Input type="email" required maxLength={160} placeholder="user@company.com" value={email} onChange={e => setEmail(e.target.value)} disabled={busy} /></Field>
        <Field label="Initial password"><Input type="password" required minLength={6} maxLength={128} placeholder="Min 6 characters" value={password} onChange={e => setPassword(e.target.value)} disabled={busy} /></Field>
        <Field label="Role"><select aria-label="User role" value={role} onChange={e => setRole(e.target.value)} disabled={busy}>
          <option value="member">Member</option>
          <option value="admin">Admin</option>
        </select></Field>
      </div>
      <div className="account-pw-actions">
        <Button disabled={busy}><UserPlus size={16} />{busy ? 'Creating…' : 'Create user'}</Button>
      </div>
    </form>

    <div className="team-users-list">
      <Results response={response}>{users => users.map(u => <UserRow key={u.id} u={u} isSelf={u.id === currentUser.id} refresh={refresh} />)}</Results>
    </div>
  </FormCard>;
}

function UserRow({ u, isSelf, refresh }) {
  const [resetting, setResetting] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function resetPassword(event) {
    event.preventDefault();
    if (busy || newPassword.length < 6) return;
    setBusy(true);
    try {
      await write(`/users/${u.id}/password`, { newPassword }, 'PUT');
      toast.success(`Password reset for ${u.email}`);
      setNewPassword('');
      setResetting(false);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeUser() {
    setBusy(true);
    try {
      await api(`/users/${u.id}`, { method: 'DELETE' });
      toast.success(`Removed ${u.email}`);
      refresh();
    } catch (err) {
      toast.error(err.message);
      setBusy(false);
    }
  }

  return <motion.div layout className="team-user-row">
    <Avatar name={u.name} id={u.id} />
    <div className="team-user-info">
      <div className="team-user-top">
        <strong>{u.name}</strong>
        <span className="role-badge">{u.role}</span>
        {isSelf && <span className="self-badge">You</span>}
      </div>
      <small>{u.email}</small>
      {resetting && <form className="team-reset-form" onSubmit={resetPassword}>
        <Input type="password" required minLength={6} maxLength={128} autoFocus placeholder="New password (min 6 chars)"
          value={newPassword} onChange={e => setNewPassword(e.target.value)} disabled={busy} />
        <button className="icon-btn bordered" aria-label="Save reset password" disabled={busy || newPassword.length < 6}><Check size={15} /></button>
        <button type="button" className="icon-btn" aria-label="Cancel password reset" onClick={() => { setResetting(false); setNewPassword(''); }}><X size={15} /></button>
      </form>}
    </div>
    {!resetting && <div className="team-user-actions">
      <Button type="button" variant="outline" size="sm" onClick={() => setResetting(true)}><Shield size={14} /> Reset password</Button>
      {!isSelf && <AlertDialog.Root>
        <AlertDialog.Trigger asChild>
          <button type="button" className="icon-btn danger" aria-label={'Delete ' + u.email} disabled={busy}><Trash2 size={15} /></button>
        </AlertDialog.Trigger>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="dialog-overlay" />
          <AlertDialog.Content className="dialog-content">
            <span className="dialog-icon"><Trash2 size={20} /></span>
            <AlertDialog.Title>Delete {u.name}?</AlertDialog.Title>
            <AlertDialog.Description>This removes login access for {u.email}. CRM orders and customers are not affected.</AlertDialog.Description>
            <div className="dialog-actions">
              <AlertDialog.Cancel asChild><Button variant="outline">Cancel</Button></AlertDialog.Cancel>
              <AlertDialog.Action asChild><Button className="btn-danger" onClick={removeUser}>Delete user</Button></AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>}
    </div>}
  </motion.div>;
}
