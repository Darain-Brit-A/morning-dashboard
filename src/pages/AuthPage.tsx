import { useEffect, useState, type FormEvent } from 'react';
import type { User } from '../../shared/types.ts';
import { api } from '../api.ts';
import { Field } from '../components/ui.tsx';

export function AuthPage({ onSignedIn }: { onSignedIn: (u: User) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [canRegister, setCanRegister] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    api<{ allowRegistration: boolean }>('/auth/config').then((c) => setCanRegister(c.allowRegistration)).catch(() => {});
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (mode === 'register' && !name.trim()) return setError('Enter your name.');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter a valid email address.');
    if (mode === 'register' && password.length < 10) return setError('Use a password of at least 10 characters.');
    if (!password) return setError('Enter your password.');
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const user = await api<User | null>(`/auth/${mode}`, 'POST', mode === 'register' ? { name, email, password } : { email, password });
      if (user) return onSignedIn(user);
      setNotice(`Check ${email.trim()} for a confirmation link, then sign in here.`);
      setMode('login');
      setBusy(false);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <div className="auth-sky" aria-hidden><div className="auth-sun" /></div>
      <form className="stack auth-form" onSubmit={submit} noValidate>
        <h1>{mode === 'login' ? 'Welcome back' : 'Start your mornings here'}</h1>
        <p className="muted">Your tasks, calendar, notes and weather on one page.</p>
        {mode === 'register' && <Field label="Name"><input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></Field>}
        <Field label="Email"><input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} /></Field>
        <Field label="Password">
          <input type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} maxLength={200} />
        </Field>
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        <button className="btn primary" disabled={busy}>{mode === 'login' ? 'Sign in' : 'Create account'}</button>
        {canRegister && (
          <button type="button" className="link" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}>
            {mode === 'login' ? 'New here? Create an account' : 'Have an account? Sign in'}
          </button>
        )}
      </form>
    </main>
  );
}
