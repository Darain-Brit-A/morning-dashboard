# Morning Dashboard

A personal command center for your day: priorities, goals, calendar, briefing, notes, weather and productivity trends.

**Live:** <https://darain-brit-a.github.io/morning-dashboard/>

## Features

- **Today**: your day as a timetable of events and timed tasks with a live "now" line, beside priorities, daily goals (with carry-over of unfinished ones), weather and what is done so far.
- **Tasks**: add, edit, delete and complete (with undo); High, Medium and Low priority; deadlines, reminders, search, filters and completion percentage.
- **Calendar**: your own events plus subscribed iCal calendars (Google, Outlook, iCloud) or imported `.ics` files, with recurring events and time-conflict detection.
- **Briefing**: a one-line summary, overdue tasks, upcoming deadlines, conflicts, due reminders and pinned information.
- **Notes**: notes, ideas, reminders and reference info. Press `C` anywhere to capture.
- **Analytics**: daily productivity score, completed against planned, 7 and 30 day trends.
- Type a task the way you say it: `Call mom tomorrow 5pm !high`, `Standup 9:15am every weekday`.
- Repeating tasks, a four-day forecast with a rain warning, a streak counter and one-click rescheduling of overdue tasks.
- Password reset by email, and the app still opens without a connection (data needs one).
- Light, dark and system themes, desktop and mobile layouts, data export and account deletion.

## How it is hosted

| Part | Where |
| --- | --- |
| Web app (static files) | GitHub Pages |
| Sign-in and database | Supabase (Postgres with row level security) |
| Calendar downloads and account deletion | Supabase Edge Function `app` |
| Weather | [Open-Meteo](https://open-meteo.com/), called from the browser |

## Run it locally

Needs Node.js 24 or newer.

```sh
npm install
npm run dev
```

Open <http://localhost:5173>. It uses the same Supabase project as the live site, so your data is the same.

## Deploy

```sh
npm run deploy
```

This builds the app and replaces the `gh-pages` branch, which GitHub Pages serves.

## Using your own Supabase project

1. Create a project and run the files in `supabase/migrations/` in order in its SQL editor.
2. Deploy `supabase/functions/app` with JWT verification off (the function checks the sign-in itself), and change the `ORIGINS` list in it to your site.
3. Copy `.env.example` to `.env.local` and fill in your project URL and publishable key.
4. Under **Authentication → URL Configuration**, set the Site URL to your site's address.

## Accounts

Supabase's built-in email service only delivers to members of your Supabase organization, and only a few messages an hour. Register with such an address, or set up your own SMTP server under **Authentication → Emails**.

Sign-up is closed by a database trigger: only the first account can register. To let someone else in, add their address (lower case) to the `allowed_emails` table in the Supabase dashboard.

## Connecting a calendar

Under **Calendar → Connected calendars**, paste the private iCal address:

- **Google Calendar**: Settings → your calendar → *Secret address in iCal format*
- **Outlook**: Settings → Calendar → Shared calendars → *Publish a calendar* → ICS link
- **iCloud**: share the calendar as a public calendar and copy the link

Subscriptions are read-only and refresh when they are more than 15 minutes old. An imported `.ics` file is a one-time snapshot.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Web app with reload |
| `npm run build` | Type-check and build into `dist/` |
| `npm run deploy` | Build and publish to GitHub Pages |
| `npm run lint` | ESLint |
| `npm test` | Unit tests |
| `npm run test:e2e` | Browser tests with installed Chrome, against an in-memory stand-in for Supabase (`LIVE=1` adds a real weather check) |

## Productivity score

The priority-weighted share of a day's plan that got done (High 3, Medium 2, Low 1, goal 2). A task is in a day's plan if you completed it that day, or if it was due by then and still open. Days with nothing planned have no score. Deleting a task also removes it from past days.

## Security and privacy

- The publishable key in the app is public by design. Row level security limits every signed-in user to their own rows, and anonymous visitors can read nothing.
- Calendar addresses must be HTTPS and resolve to public hosts. The browser can never read them back.
- The sign-in session is kept in the browser's local storage, which other sites under the same `github.io` account could read. Do not host untrusted pages there.
- Your tasks, notes and events are stored on Supabase's servers. Weather requests send rounded coordinates (or your city search) to Open-Meteo.

## Limitations

- Reminders appear only while the dashboard is open in a browser tab.
- A password reset link must be opened in the same browser that asked for it.
- A repeating task creates its next occurrence when you complete the current one. A monthly task on the 29th to 31st moves earlier after a shorter month.
- Supabase pauses free projects after a period without use; restore it from the Supabase dashboard.
