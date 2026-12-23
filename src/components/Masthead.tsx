import { greeting } from '../../shared/insights.ts';
import { buildBriefing } from '../../shared/insights.ts';
import type { Weather } from '../../shared/types.ts';
import { time } from '../format.ts';
import { useStore } from '../store.tsx';
import { describe } from '../weather.ts';

function WeatherSummary() {
  const { weather, user } = useStore();
  if (weather.loading) return <p className="weather muted">Loading weather…</p>;
  if (weather.error && !weather.data) return <p className="weather muted">{weather.error}</p>;
  if (!weather.data || !user.location) {
    return <p className="weather muted"><a href="#/settings">Set your location</a> to see the weather.</p>;
  }
  const w: Weather = weather.data;
  return (
    <div className="weather">
      <div className="temp">{Math.round(w.temperature)}°{w.units === 'celsius' ? 'C' : 'F'}</div>
      <p>{describe(w).text}, feels {Math.round(w.feelsLike)}°.{w.rainAt && <strong> Rain likely from {time(w.rainAt)}.</strong>}</p>
      <p className="muted">{w.location.split(',')[0]}, {Math.round(w.high)}° / {Math.round(w.low)}°, sun {time(w.sunrise)} to {time(w.sunset)}</p>
    </div>
  );
}

/** The top of every page. On Today it is the date; elsewhere it is the page's name. */
export function Masthead({ title }: { title?: string }) {
  const { user, now, tasks, events, notes } = useStore();
  if (title) return <header className="masthead"><h1>{title}</h1></header>;
  return (
    <header className="masthead">
      <div>
        <h1>{now.toLocaleDateString([], { weekday: 'long' })} {now.getDate()}</h1>
        <p className="muted">{now.toLocaleDateString([], { month: 'long' })}. {greeting(now)}, {user.name.split(' ')[0]}.</p>
        <p className="summary" data-testid="summary">{buildBriefing(now, tasks, events, notes).summary}</p>
      </div>
      <WeatherSummary />
    </header>
  );
}
