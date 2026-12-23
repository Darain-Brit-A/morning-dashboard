# Morning Dashboard

A self-hosted command center for your day: priorities, goals, calendar, briefing, notes, weather and productivity trends.

## Features

- **Today**: greeting, date, time, weather, a day timeline with a live "now" marker, top priorities, daily goals (with carry-over of unfinished ones), briefing and quick capture.
- **Tasks**: add, edit, delete and complete; High, Medium and Low priority; deadlines, reminders, search, filters and completion percentage.
- **Calendar**: your own events plus subscribed iCal calendars (Google, Outlook, iCloud) or imported `.ics` files, with recurring events and time-conflict detection.
- **Briefing**: overdue tasks, upcoming deadlines, conflicts, due reminders and pinned information.
- **Notes**: notes, ideas, reminders and reference info. Press `C` anywhere to capture.
- **Analytics**: daily productivity score, completed against planned, 7 and 30 day trends.
- Light, dark and system themes, desktop and mobile layouts, accounts with data export and deletion.

## Requirements

Node.js 24 or newer. No database server and no API keys: data is stored in SQLite (built into Node) and weather comes from [Open-Meteo](https://open-meteo.com/).

## Setup

```sh
npm install
npm run build
npm start
```

Open <http://127.0.0.1:3001> and create an account. Then set your city under **Settings** to see the weather.

Configuration is optional. To change it, copy `.env.example` to `.env`; each variable is described there.

### Development

```sh
npm run dev
```

The app runs at <http://localhost:5173> with hot reload; the API runs on port 3001.

## Connecting a calendar

Under **Calendar → Connected calendars**, paste the private iCal address:

- **Google Calendar**: Settings → your calendar → *Secret address in iCal format*
- **Outlook**: Settings → Calendar → Shared calendars → *Publish a calendar* → ICS link
- **iCloud**: share the calendar as a public calendar and copy the link

Subscriptions are read-only and refresh when they are more than 15 minutes old. An imported `.ics` file is a one-time snapshot.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | API and web app with reload |
| `npm run build` | Type-check and build into `dist/` |
| `npm start` | Serve the built app and API |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript |
| `npm test` | Unit and API tests (temporary database) |
| `npm run test:e2e` | Browser tests with Playwright, using installed Chrome (`PW_CHANNEL=msedge` for Edge) |

Set `LIVE=1` when running the browser tests to include the check against the real weather and calendar services.

## How it works

```
shared/   types and pure logic: scoring, briefing, conflicts, reminders
server/   Express API, authentication, SQLite, iCal parsing, weather proxy
src/      React app
tests/    unit and API tests
e2e/      browser tests
```

The **productivity score** is the priority-weighted share of a day's plan that got done (High 3, Medium 2, Low 1, goal 2). A task is in a day's plan if you completed it that day, or if it was due by then and still open. Days with nothing planned have no score. Because scores come from your current tasks, deleting a task also removes it from past days.

## Security and privacy

- Passwords are hashed with scrypt. Sessions are random tokens, stored hashed, in `HttpOnly`, `SameSite=Lax` cookies.
- Every record is scoped to its owner. Input is validated with Zod and all SQL is parameterized.
- Sign-in attempts are rate limited, cross-site writes are refused, and a strict Content Security Policy is set.
- Calendar addresses must be HTTPS and resolve to public hosts. They are never sent back to the browser.
- The database file is not encrypted, and it holds your calendar addresses. Protect `data/` accordingly.
- Weather requests send rounded coordinates (or your city search) to Open-Meteo.

The server listens on `127.0.0.1` by default. To reach it from your phone or elsewhere, put it behind an HTTPS reverse proxy, set `TRUST_PROXY=1`, and set `ALLOW_REGISTRATION=false` once your account exists.

## Limitations

- Reminders appear only while the dashboard is open in a browser tab.
- There is no password reset, as the app sends no email. You can change your password under **Settings** while signed in.
- To back up, stop the server and copy the `data/` folder.
