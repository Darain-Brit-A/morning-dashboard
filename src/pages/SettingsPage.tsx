import { LocateFixed, LogOut } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { Location, User } from '../../shared/types.ts';
import { api } from '../api.ts';
import { Field, Panel, Segmented } from '../components/ui.tsx';
import { useStore } from '../store.tsx';
import { applyTheme } from '../theme.ts';

async function exportData() {
  const data = await api<object>('/account/export');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  link.download = 'morning-dashboard-export.json';
  link.click();
  URL.revokeObjectURL(link.href);
}

function PasswordForm() {
  const { attempt, notify } = useStore();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    if (await attempt(() => api('/auth/password', 'POST', { current, next }))) {
      setCurrent('');
      setNext('');
      notify('Password changed. Other devices were signed out.');
    }
    setBusy(false);
  }
  return (
    <form className="stack" onSubmit={submit}>
      <Field label="Current password"><input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
      <Field label="New password, at least 10 characters"><input type="password" autoComplete="new-password" value={next} maxLength={200} onChange={(e) => setNext(e.target.value)} /></Field>
      <button className="btn" disabled={busy || !current || next.length < 10}>Change password</button>
    </form>
  );
}

export function SettingsPage() {
  const { user, setUser, attempt, notify } = useStore();
  const [name, setName] = useState(user.name);
  const [query, setQuery] = useState('');
  const [places, setPlaces] = useState<Location[] | null>(null);
  const [password, setPassword] = useState('');
  const [permission, setPermission] = useState(() => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission));

  const save = (patch: Partial<User>) => attempt(async () => setUser(await api<User>('/account', 'PATCH', patch)));
  const choose = async (location: Location) => {
    if (await save({ location })) { setPlaces(null); setQuery(''); notify('Location saved'); }
  };

  function locate() {
    if (!navigator.geolocation) return notify('This browser cannot share a location', 'error');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => void choose({ name: 'My location', latitude: coords.latitude, longitude: coords.longitude }),
      () => notify('Location was not shared. Search for your city instead.', 'error'),
    );
  }

  async function search(e: FormEvent) {
    e.preventDefault();
    await attempt(async () => setPlaces(await api<Location[]>(`/weather/places?q=${encodeURIComponent(query.trim())}`)));
  }

  return (
    <>
      <header className="page-head"><h1>Settings</h1></header>
      <div className="columns even">
        <div className="stack">
          <Panel title="Profile">
            <form className="stack" onSubmit={(e) => { e.preventDefault(); void save({ name }).then((ok) => { if (ok) notify('Name saved'); }); }}>
              <Field label="Name"><input value={name} required maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
              <p className="muted">Signed in as {user.email}</p>
              <button className="btn" disabled={!name.trim() || name === user.name}>Save name</button>
            </form>
          </Panel>
          <Panel title="Appearance">
            <Segmented label="Theme" value={user.theme} options={[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']] as const}
              onChange={(theme) => { applyTheme(theme); void save({ theme }); }} />
          </Panel>
          <Panel title="Reminders">
            <p className="muted">Reminders appear while the dashboard is open in a tab.</p>
            {permission === 'default' && <button type="button" className="btn" onClick={() => void Notification.requestPermission().then(setPermission)}>Allow desktop notifications</button>}
            {permission === 'granted' && <p>Desktop notifications are on.</p>}
            {permission === 'denied' && <p>Desktop notifications are blocked in your browser. Reminders still show inside the app.</p>}
            {permission === 'unsupported' && <p>This browser shows reminders inside the app only.</p>}
          </Panel>
        </div>
        <div className="stack">
          <Panel title="Weather">
            <p>{user.location ? <>Showing weather for <strong>{user.location.name}</strong>.</> : 'No location set.'}</p>
            <form className="row inline-add" onSubmit={search}>
              <input aria-label="City" placeholder="Search for your city" value={query} maxLength={80} onChange={(e) => setQuery(e.target.value)} />
              <button className="btn" disabled={query.trim().length < 2}>Search</button>
            </form>
            {places && !places.length && <p className="muted">No places found. Try a different spelling.</p>}
            <ul className="list">
              {places?.map((p) => (
                <li key={`${p.latitude},${p.longitude}`}><button type="button" className="place" onClick={() => void choose(p)}>{p.name}</button></li>
              ))}
            </ul>
            <div className="row wrap">
              <button type="button" className="btn" onClick={locate}><LocateFixed size={16} /> Use my location</button>
              {user.location && <button type="button" className="btn" onClick={() => void save({ location: null })}>Remove location</button>}
            </div>
            <Segmented label="Temperature unit" value={user.units} options={[['celsius', '°C'], ['fahrenheit', '°F']] as const}
              onChange={(units) => void save({ units })} />
            <p className="hint">Weather data by <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>. Coordinates are rounded before they are sent.</p>
          </Panel>
          <Panel title="Password">
            <PasswordForm />
          </Panel>
          <Panel title="Your data">
            <div className="row wrap">
              <button type="button" className="btn" onClick={() => void attempt(exportData)}>Export as JSON</button>
              <button type="button" className="btn" onClick={() => void attempt(async () => { await api('/auth/logout', 'POST'); setUser(null); })}><LogOut size={16} /> Sign out</button>
            </div>
            <form className="stack" onSubmit={(e) => { e.preventDefault(); void attempt(async () => { await api('/account', 'DELETE', { password }); setUser(null); }); }}>
              <Field label="Password, to delete your account and all its data">
                <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </Field>
              <button className="btn danger" disabled={!password}>Delete account permanently</button>
            </form>
          </Panel>
        </div>
      </div>
    </>
  );
}
