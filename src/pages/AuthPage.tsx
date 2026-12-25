import { useEffect, useState, type FormEvent } from 'react';
import type { User } from '../../shared/types.ts';
import { api } from '../api.ts';
import { Field } from '../components/ui.tsx';

type Mode = 'login' | 'register' | 'forgot' | 'recover';

const TEXT: Record<Mode, { title: string; button: string }> = {
  login: { title: 'Welcome back', button: 'Sign in' },
  register: { title: 'Start your mornings here', button: 'Create account' },
  forgot: { title: 'Reset your password', button: 'Email me a link' },
  recover: { title: 'Choose a new password', button: 'Save password' },
};

// An expired or already used email link comes back with the reason in the address. Anyone can write
// an address, so only the fact is taken from it, never the words.
const linkError = () => (new URLSearchParams(location.search).has('error_description')
  ? 'That email link has expired or was already used. Ask for a new one.'
  : '');

export function AuthPage({ onSignedIn, recovering = false }: { onSignedIn: (u: User) => void; recovering?: boolean }) {
  const [mode, setMode] = useState<Mode>(recovering ? 'recover' : 'login');
  const [canRegister, setCanRegister] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(linkError);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const newPassword = mode === 'register' || mode === 'recover';

  useEffect(() => {
    api<{ allowRegistration: boolean }>('/auth/config').then((c) => setCanRegister(c.allowRegistration)).catch(() => {});
  }, []);

  function go(next: Mode) {
    setMode(next);
    setError('');
    setNotice('');
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (mode === 'register' && !name.trim()) return setError('Enter your name.');
    if (mode !== 'recover' && !/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter a valid email address.');
    if (newPassword && password.length < 10) return setError('Use a password of at least 10 characters.');
    if (mode === 'login' && !password) return setError('Enter your password.');
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const user = await api<User | null | undefined>(`/auth/${mode === 'forgot' ? 'reset' : mode}`, 'POST', { name, email, password });
      if (user) return onSignedIn(user);
      // Worded so it does not reveal whether an account exists for the address.
      setNotice(mode === 'forgot'
        ? `If ${email.trim()} has an account, a reset link is on its way. Open it in this browser.`
        : `Check ${email.trim()} for a confirmation link, then sign in here.`);
      setMode('login');
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <main className="auth">
      <div className="auth-sky" aria-hidden><strong>Morning</strong><span>Your day, hour by hour</span></div>
      <form className="stack auth-form" onSubmit={submit} noValidate>
        <h1>{TEXT[mode].title}</h1>
        <p className="muted">Your tasks, calendar, notes and weather on one page.</p>
        {mode === 'register' && <Field label="Name"><input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></Field>}
        {mode !== 'recover' && <Field label="Email"><input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} /></Field>}
        {mode !== 'forgot' && (
          <Field label={mode === 'recover' ? 'New password' : 'Password'}>
            <input type="password" autoComplete={newPassword ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} maxLength={200} />
          </Field>
        )}
        {newPassword && <p className="hint">At least 10 characters</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        <button className="btn primary" disabled={busy}>{TEXT[mode].button}</button>
        {mode === 'login' && <button type="button" className="link" onClick={() => go('forgot')}>Forgot your password?</button>}
        {mode === 'forgot' && <button type="button" className="link" onClick={() => go('login')}>Back to sign in</button>}
        {canRegister && (mode === 'login' || mode === 'register') && (
          <button type="button" className="link" onClick={() => go(mode === 'login' ? 'register' : 'login')}>
            {mode === 'login' ? 'New here? Create an account' : 'Have an account? Sign in'}
          </button>
        )}
      </form>
    </main>
  );
}
