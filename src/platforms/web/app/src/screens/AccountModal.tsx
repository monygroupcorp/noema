import { useState, type FormEvent } from 'react';
import { Ic } from '../lib/icons';
import { useSession } from '../state/session';
import { AuthApiError } from '../lib/api';
import { markOnboarded } from '../lib/entry';
import { PasswordField } from './Onboard';
import './onboard.css';

// AccountModal — the in-place account gate an anonymous Muse session hits at execution
// (rth's ruling, 2026-09-02: browse and configure freely with no account; the account, then a
// top-up, are asked for only at the point something would actually spend). A lighter-weight
// sibling of Onboard.tsx's `IdentityDoor`, reusing the same `useSession()` register/login calls
// — deliberately NOT a navigation to /onboard, because leaving the screen would lose the very
// session state this modal exists to keep in view while the caller signs up.
//
// Username/password only (no email, matches Onboard.tsx) — wallet/Telegram are the recovery
// rails, not first-run options here; a caller who wants those already knows to use /onboard.

const MIN_PASSWORD = 8;
const MIN_USERNAME = 3;

export function AccountModal({ open, onClose, onSuccess }: { open: boolean; onClose: () => void; onSuccess: () => void }) {
  const { login, register } = useSession();
  const [mode, setMode] = useState<'register' | 'signin'>('register');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const reset = () => setErr(null);
  const done = () => { markOnboarded(); onSuccess(); };

  async function onRegister(e: FormEvent) {
    e.preventDefault();
    reset();
    if (username.trim().length < MIN_USERNAME) { setErr(`Username must be at least ${MIN_USERNAME} characters.`); return; }
    if (password.length < MIN_PASSWORD) { setErr(`Password must be at least ${MIN_PASSWORD} characters.`); return; }
    setBusy(true);
    try { await register(username.trim(), password); done(); }
    catch (e) {
      if (e instanceof AuthApiError && e.code === 'conflict.registration') await signInInstead();
      else setErr(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  }

  // The username already has an account: a returning caller on the wrong tab. Same rule as the
  // door (Onboard.tsx) — sign them in on this submit, else open sign-in with what they typed.
  async function signInInstead() {
    try { await login(username.trim(), password); done(); }
    catch (e) {
      setMode('signin');
      if (e instanceof AuthApiError && e.code === 'auth.invalid') setErr('That username already has an account. If it’s yours, the password didn’t match — try again. If not, create an account with another name.');
      else setErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function onSignin(e: FormEvent) {
    e.preventDefault();
    reset();
    setBusy(true);
    try { await login(username.trim(), password); done(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  return (
    <div className="modal-scrim" onClick={busy ? undefined : onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'var(--panel)', border: '1px solid var(--hair)', borderRadius: 14,
          padding: 20, width: 'min(420px, 100%)', maxHeight: '86vh', overflowY: 'auto',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4 }}>
          <h2 style={{ margin: 0 }}>{mode === 'register' ? 'Save your spot' : 'Sign in'}</h2>
          <button className="btn ghost sm" type="button" onClick={onClose} disabled={busy} aria-label="Close"><Ic name="x" /></button>
        </div>
        <p className="sub" style={{ marginTop: 4, marginBottom: 14 }}>
          {mode === 'register'
            ? 'One more step to fire this — a free account, just a username, no email. Everything you\'ve set up here carries over.'
            : 'Sign in to continue.'}
        </p>

        {mode === 'register' ? (
          <form onSubmit={onRegister} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {err && <div className="sub" style={{ color: 'var(--danger, #d66f6f)' }}>{err}</div>}
            <input className="byo-input" type="text" required placeholder={`username (min ${MIN_USERNAME} chars)`} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" aria-label="username" disabled={busy} />
            <PasswordField value={password} onChange={setPassword} placeholder={`password (min ${MIN_PASSWORD} chars)`} autoComplete="new-password" disabled={busy} />
            <button className="btn accent" type="submit" disabled={busy}>{busy ? 'creating…' : 'Create account & continue'}</button>
            <button type="button" className="linkish" style={{ alignSelf: 'center' }} disabled={busy} onClick={() => { reset(); setMode('signin'); }}>I already have an account</button>
          </form>
        ) : (
          <form onSubmit={onSignin} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {err && <div className="sub" style={{ color: 'var(--danger, #d66f6f)' }}>{err}</div>}
            <input className="byo-input" type="text" required placeholder="username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" aria-label="username" disabled={busy} />
            <PasswordField value={password} onChange={setPassword} placeholder="password" autoComplete="current-password" disabled={busy} />
            <button className="btn accent" type="submit" disabled={busy}>{busy ? 'signing in…' : 'Sign in & continue'}</button>
            <button type="button" className="linkish" style={{ alignSelf: 'center' }} disabled={busy} onClick={() => { reset(); setMode('register'); }}>Create an account instead</button>
          </form>
        )}
      </div>
    </div>
  );
}
