import { BarChart3, CalendarDays, CheckSquare, NotebookPen, Plus, Settings, Sunrise, X } from 'lucide-react';
import { Component, useCallback, useEffect, useState, type ReactNode } from 'react';
import type { User } from '../shared/types.ts';
import { api, ApiError } from './api.ts';
import { Capture } from './components/Capture.tsx';
import { Modal } from './components/ui.tsx';
import { AnalyticsPage } from './pages/AnalyticsPage.tsx';
import { AuthPage } from './pages/AuthPage.tsx';
import { CalendarPage } from './pages/CalendarPage.tsx';
import { NotesPage } from './pages/NotesPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { TasksPage } from './pages/TasksPage.tsx';
import { TodayPage } from './pages/Today.tsx';
import { DataProvider, useStore } from './store.tsx';
import { supabase } from './supabase.ts';
import { applyTheme } from './theme.ts';

const ROUTES = [
  { path: '', label: 'Today', Icon: Sunrise, Page: TodayPage },
  { path: 'tasks', label: 'Tasks', Icon: CheckSquare, Page: TasksPage },
  { path: 'calendar', label: 'Calendar', Icon: CalendarDays, Page: CalendarPage },
  { path: 'notes', label: 'Notes', Icon: NotebookPen, Page: NotesPage },
  { path: 'analytics', label: 'Analytics', Icon: BarChart3, Page: AnalyticsPage },
  { path: 'settings', label: 'Settings', Icon: Settings, Page: SettingsPage },
];

const reload = () => location.reload();
const currentPath = () => location.hash.replace(/^#\/?/, '');

function Shell() {
  const { toasts, dismiss, status, reload } = useStore();
  const [path, setPath] = useState(currentPath);
  const [capturing, setCapturing] = useState(false);
  const route = ROUTES.find((r) => r.path === path) ?? ROUTES[0]!;

  useEffect(() => {
    const onHash = () => { setPath(currentPath()); window.scrollTo(0, 0); };
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.key !== 'c' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (target.closest('input, textarea, select, dialog')) return;
      e.preventDefault();
      setCapturing(true);
    };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('hashchange', onHash); window.removeEventListener('keydown', onKey); };
  }, []);

  useEffect(() => { document.title = `${route.label} · Morning Dashboard`; }, [route]);

  return (
    <div className="shell">
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')!.focus(); }}>Skip to content</a>
      <aside className="sidebar">
        <div className="brand"><img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={28} height={28} /> <span>Morning</span></div>
        <button type="button" className="btn primary capture-btn" onClick={() => setCapturing(true)} aria-keyshortcuts="c">
          <Plus size={18} /> <span>Capture</span> <kbd aria-hidden="true">C</kbd>
        </button>
        <nav aria-label="Main">
          {ROUTES.map(({ path: p, label, Icon }) => (
            <a key={p} href={`#/${p}`} aria-current={route.path === p ? 'page' : undefined}>
              <Icon size={19} strokeWidth={1.8} /> <span>{label}</span>
            </a>
          ))}
        </nav>
      </aside>
      <main id="main" tabIndex={-1}>
        {status === 'loading' && <p className="empty" role="status">Loading your day…</p>}
        {status === 'error' && (
          <div className="empty" role="alert">
            <p>Your data could not be loaded.</p>
            <button type="button" className="btn" onClick={() => void reload()}>Try again</button>
          </div>
        )}
        {status === 'ready' && <div className="page" key={route.path}><route.Page /></div>}
      </main>
      {capturing && <Modal title="Quick capture" onClose={() => setCapturing(false)}><Capture onSaved={() => setCapturing(false)} /></Modal>}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.tone}`}>
            <span>{t.text}</span>
            {t.action && <button type="button" className="btn small" onClick={() => { dismiss(t.id); t.action!.run(); }}>{t.action.label}</button>}
            <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => dismiss(t.id)}><X size={15} /></button>
          </div>
        ))}
      </div>
    </div>
  );
}

class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="empty" role="alert">
        <p>Something broke while drawing this page.</p>
        <button type="button" className="btn" onClick={() => location.reload()}>Reload</button>
      </div>
    );
  }
}

export function App() {
  const [user, setUserState] = useState<User | null | undefined>(undefined);
  const [error, setError] = useState('');
  // Set when the page was opened from a password reset email.
  const [recovering, setRecovering] = useState(false);
  const setUser = useCallback((u: User | null) => {
    if (u) applyTheme(u.theme);
    setUserState(u);
  }, []);

  useEffect(() => {
    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') setUser(null);
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
    });
    api<User>('/account').then(setUser).catch((err: ApiError) => {
      if (err.status === 401) setUser(null);
      else setError(err.message);
    });
    return () => listener.subscription.unsubscribe();
  }, [setUser]);

  // A failed start tries again by itself as soon as the connection is back.
  useEffect(() => {
    if (!error) return;
    window.addEventListener('online', reload);
    return () => window.removeEventListener('online', reload);
  }, [error]);

  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const change = () => { if (user?.theme === 'system') applyTheme('system'); };
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, [user?.theme]);

  if (error) {
    return (
      <div className="empty" role="alert">
        <p>{error}</p>
        {/* A full reload: the sign-in library remembers a failed renewal for a while. */}
        <button type="button" className="btn" onClick={reload}>Try again</button>
      </div>
    );
  }
  if (user === undefined) return <p className="empty" role="status">Loading…</p>;
  if (recovering) return <AuthPage recovering onSignedIn={(u) => { setRecovering(false); setUser(u); }} />;
  if (!user) return <AuthPage onSignedIn={setUser} />;
  return (
    <ErrorBoundary>
      <DataProvider key={user.id} user={user} setUser={setUser}>
        <Shell />
      </DataProvider>
    </ErrorBoundary>
  );
}
