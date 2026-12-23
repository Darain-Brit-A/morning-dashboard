import { Router } from 'express';
import { z } from 'zod';
import type { Location, Weather } from '../../shared/types.ts';
import { loadUser } from '../auth.ts';
import type { Database } from '../db.ts';
import { HttpError, parse, text } from '../lib/http.ts';

const TTL_MS = 10 * 60_000;

export type JsonFetcher = (url: URL) => Promise<unknown>;

const fetchJson: JsonFetcher = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`status ${res.status}`);
  return res.json();
};

const forecast = z.object({
  current: z.object({ temperature_2m: z.number(), apparent_temperature: z.number(), weather_code: z.number(), is_day: z.number() }),
  daily: z.object({
    temperature_2m_max: z.array(z.number()).min(1),
    temperature_2m_min: z.array(z.number()).min(1),
    precipitation_probability_max: z.array(z.number().nullable()).min(1),
    sunrise: z.array(z.string()).min(1),
    sunset: z.array(z.string()).min(1),
  }),
});
const places = z.object({
  results: z
    .array(z.object({ name: z.string(), latitude: z.number(), longitude: z.number(), admin1: z.string().optional(), country: z.string().optional() }))
    .optional(),
});

export function weatherRouter(db: Database, getJson: JsonFetcher = fetchJson) {
  const router = Router();
  const cache = new Map<string, { at: number; value: unknown }>();

  async function cached(url: URL) {
    const hit = cache.get(url.href);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
    try {
      const value = await getJson(url);
      if (cache.size > 500) cache.clear();
      cache.set(url.href, { at: Date.now(), value });
      return value;
    } catch {
      throw new HttpError(502, 'The weather service is not reachable right now');
    }
  }

  router.get('/', async (req, res) => {
    const user = loadUser(db, req.userId);
    if (!user.location) return void res.json(null);
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.search = new URLSearchParams({
      latitude: user.location.latitude.toFixed(2),
      longitude: user.location.longitude.toFixed(2),
      current: 'temperature_2m,apparent_temperature,weather_code,is_day',
      daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset',
      temperature_unit: user.units,
      timezone: 'auto',
      forecast_days: '1',
    }).toString();
    const parsed = forecast.safeParse(await cached(url));
    if (!parsed.success) throw new HttpError(502, 'The weather service sent an unexpected answer');
    const { current: c, daily: d } = parsed.data;
    res.json({
      location: user.location.name,
      units: user.units,
      temperature: c.temperature_2m,
      feelsLike: c.apparent_temperature,
      code: c.weather_code,
      isDay: c.is_day === 1,
      high: d.temperature_2m_max[0]!,
      low: d.temperature_2m_min[0]!,
      rainChance: d.precipitation_probability_max[0] ?? 0,
      sunrise: d.sunrise[0]!,
      sunset: d.sunset[0]!,
    } satisfies Weather);
  });

  router.get('/places', async (req, res) => {
    const { q } = parse(z.object({ q: text(80).min(2, 'Type at least 2 characters') }), req.query);
    const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
    url.search = new URLSearchParams({ name: q, count: '6', language: 'en' }).toString();
    const parsed = places.safeParse(await cached(url));
    if (!parsed.success) throw new HttpError(502, 'The weather service sent an unexpected answer');
    res.json(
      (parsed.data.results ?? []).map((p): Location => ({
        name: [p.name, p.admin1, p.country].filter(Boolean).join(', ').slice(0, 120),
        latitude: p.latitude,
        longitude: p.longitude,
      })),
    );
  });

  return router;
}
